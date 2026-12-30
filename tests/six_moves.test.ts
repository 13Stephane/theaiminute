// The Six Moves game server in supabase/functions/six-moves/handler.ts, run
// with in-memory stores and a fake model: the Worker's contract, then the
// live room's spend control in front of the game master.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { BUILD, handle, type ModelCall, resetRoomCache, TASKS, TRIES } from "../supabase/functions/six-moves/handler.ts";
import { deriveCode } from "../supabase/functions/_shared/classcode.ts";
import { costUsd, MODEL } from "../supabase/functions/ai/templates.ts";
import { MemDb, MemDocs } from "./memstore.ts";
import { teamCode } from "../supabase/functions/six-moves/rules.ts";

const ORIGIN = "https://theaiminute.blog";
const PEPPER = "test-pepper";
const F = "facilitator-code", T = await deriveCode(PEPPER, "test-salt"); // the class code MemDb's salt gives
const N = await teamCode(PEPPER, "test-salt", "north"), S = await teamCode(PEPPER, "test-salt", "south"); // the teams' codes
const SETTINGS = { teams: [{ id: "north", name: "North", case: "ptx" }, { id: "south", name: "South", case: "mistral" }] };

// Unless `empty`, the game is set up (two teams) so that team codes exist.
function setup(o: { reply?: string; fail?: number; perTeamPerHour?: number; empty?: boolean } = {}) {
  resetRoomCache();
  const docs = new MemDocs(), db = new MemDb();
  if (!o.empty) docs.rows.set("settings", { id: "settings", data: structuredClone(SETTINGS), version: 1 });
  const asked: { model: string; maxTokens: number; system: string; user: string }[] = [];
  const callModel: ModelCall = (a) => {
    asked.push(a);
    if (o.fail) return Promise.resolve({ ok: false, status: o.fail, detail: "overloaded" });
    return Promise.resolve({ ok: true, text: o.reply ?? '{"story":"s","lens":"l","question":"q?"}', inputTokens: 300, outputTokens: 200 });
  };
  const send = async (method: string, path: string, body?: unknown, h: { code?: string; origin?: string | null } = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json", "x-code": h.code ?? F };
    if (h.origin !== null) headers.Origin = h.origin ?? ORIGIN;
    const res = await handle(
      new Request("https://x.supabase.co/functions/v1/six-moves" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
      { docs, spend: db, callModel, hasKey: true, facilitatorCode: F, pepper: PEPPER, allowedOrigins: ORIGIN + ",https://www.theaiminute.blog", perTeamPerHour: o.perTeamPerHour },
    );
    return { status: res.status, headers: res.headers, json: res.status === 204 ? null : await res.json() };
  };
  return { docs, db, asked, send };
}

Deno.test("health, CORS and the prefix: the Worker's answers under /functions/v1/six-moves", async () => {
  const { send } = setup();
  const h = await send("GET", "/api/health", undefined, { code: "" });
  assertEquals(h.status, 200);
  assertEquals(h.json, { ok: true, build: BUILD, model: MODEL, key: true, database: true, codes: true, originAllowed: true, aiLive: true });
  assertEquals(h.headers.get("access-control-allow-origin"), ORIGIN);
  assertEquals(h.headers.get("access-control-allow-headers"), "content-type, x-code, x-pass");
  const pre = await send("OPTIONS", "/api/state", undefined, { origin: "https://www.theaiminute.blog" });
  assertEquals(pre.status, 204);
  assertEquals(pre.headers.get("access-control-allow-origin"), "https://www.theaiminute.blog");
  const other = await send("GET", "/api/health", undefined, { origin: "https://evil.example" });
  assertEquals(other.json.originAllowed, false);
  assertEquals(other.headers.get("access-control-allow-origin"), ORIGIN);
});

Deno.test("origin 403, wrong code 401, unknown route 404", async () => {
  const { send } = setup();
  assertEquals((await send("GET", "/api/state", undefined, { origin: "https://evil.example" })).status, 403);
  assertEquals((await send("GET", "/api/state", undefined, { origin: null })).status, 403);
  assertEquals((await send("GET", "/api/state", undefined, { code: "nope" })).status, 401);
  assertEquals((await send("GET", "/api/nothing")).status, 404);
});

Deno.test("writes: base 0 inserts once, then version must match; a conflict returns the current doc", async () => {
  const { send } = setup({ empty: true });
  assertEquals((await send("PUT", "/api/doc/settings", { data: SETTINGS, base: 0 })).json, { ok: true, version: 1 });
  const again = await send("PUT", "/api/doc/settings", { data: { teams: [] }, base: 0 });
  assertEquals(again.status, 409);
  assertEquals(again.json, { error: "Someone else saved this just now.", current: { data: SETTINGS, version: 1 } });
  assertEquals((await send("PUT", "/api/doc/settings", { data: SETTINGS, base: 1 })).json, { ok: true, version: 2 });
  assertEquals((await send("PUT", "/api/doc/settings", { data: SETTINGS, base: 1 })).status, 409);
  assertEquals((await send("PUT", "/api/doc/debrief", { data: { text: "x" }, base: 5 })).json.current, null);
  assertEquals((await send("PUT", "/api/doc/settings", { base: 0 })).status, 400);
  assertEquals((await send("PUT", "/api/doc/settings", { data: { big: "x".repeat(200001) }, base: 2 })).status, 413);
});

Deno.test("roles: a team reads and writes only its own team, never settings, notes, deletes or resets", async () => {
  const { send, docs } = setup({ empty: true });
  await send("PUT", "/api/doc/settings", { data: SETTINGS, base: 0 });
  (docs.rows.get("settings")!.data as { codeSalt?: string }).codeSalt = "test-salt"; // so N and S are this game's codes
  await send("PUT", "/api/doc/debrief", { data: { text: "notes" }, base: 0 });
  const team = { code: N };
  assertEquals((await send("PUT", "/api/doc/settings", { data: {}, base: 1 }, team)).status, 403);
  assertEquals((await send("PUT", "/api/doc/debrief", { data: {}, base: 1 }, team)).status, 403);
  assertEquals((await send("PUT", "/api/doc/team/west", { data: {}, base: 0 }, team)).status, 403);
  assertEquals((await send("PUT", "/api/doc/team/south", { data: {}, base: 0 }, team)).status, 403);
  const w = await send("PUT", "/api/doc/team/north", { data: { players: ["A", "B", "C"] }, base: 0 }, team);
  assertEquals([w.status, w.json.ok, w.json.version, w.json.replay.rounds], [200, true, 1, []]);
  await send("PUT", "/api/doc/team/south", { data: { players: ["D"] }, base: 0 }, { code: S });
  assertEquals((await send("DELETE", "/api/doc/team/north", undefined, team)).status, 403);
  assertEquals((await send("POST", "/api/reset", undefined, team)).status, 403);
  assertEquals((await send("POST", "/api/draw", { case: "ptx" }, team)).status, 403);
  const st = await send("GET", "/api/state", undefined, team);
  assertEquals(Object.keys(st.json.teams), ["north"]); // never another team's game
  assertEquals(st.json.settings, { ...SETTINGS, drawn: { ptx: true, mistral: true, quantum: true } });
  assertEquals(st.json.versions, { settings: 1, "team:north": 1 });
  assertEquals([st.json.role, st.json.team, st.json.debrief], ["team", "north", null]);
  const fst = await send("GET", "/api/state");
  assertEquals(fst.json.debrief, { text: "notes" });
  assertEquals(fst.json.versions.debrief, 1);
  assertEquals(fst.json.codes, { north: N, south: S });
  assertEquals(Object.keys(fst.json.settings.draws), ["ptx", "mistral", "quantum"]); // drawn when the game was set up
  assertEquals((await send("DELETE", "/api/doc/team/north")).json, { ok: true });
  assertEquals((await send("POST", "/api/reset", { stamp: (await send("GET", "/api/download")).json.stamp })).json, { ok: true });
  const { pass, ...empty } = (await send("GET", "/api/state")).json;
  assert(/^[0-9a-f]{64}$/.test(pass));
  assertEquals(empty, { role: "facilitator", ai: true, settings: null, debrief: null, teams: {}, versions: {}, codes: {}, room: "", taken: [] });
});

Deno.test("AI: the server's prompt and model, the reply's JSON, the call logged with its cost", async () => {
  const { send, asked, db } = setup();
  const r = await send("POST", "/api/ai", { task: "feedback", data: { round: 1 }, team: "north" }, { code: N });
  assertEquals(r.status, 200);
  assertEquals(r.json, { json: { story: "s", lens: "l", question: "q?" } });
  assertEquals(asked[0].model, "claude-sonnet-5-5");
  assertEquals(asked[0].maxTokens, 4000);
  assert(asked[0].system.startsWith("You are the game master of Six Moves"));
  assert(asked[0].system.includes("Keep sentences short") && asked[0].system.includes("The pedestal:"));
  assert(asked[0].system.includes("Tokens:") && !TASKS.redteam.system().includes("Tokens:")); // the red team reads a real opportunity
  assert(asked[0].user.startsWith('Round data (JSON):\n{"round":1}'));
  const row = db.rows[0];
  assertEquals([row.artifact, row.kind, row.bucket, row.device, row.status], ["six-moves", "six-moves.feedback", "six-moves", "north", 200]);
  assertEquals(row.cost_usd, costUsd(300, 200));
});

Deno.test("AI: console is facilitators only and returns text; unknown task 400; unreadable answer and upstream error 502", async () => {
  assertEquals((await setup().send("POST", "/api/ai", { task: "console", data: {} }, { code: N })).status, 403);
  const c = await setup({ reply: "Notes for the room." }).send("POST", "/api/ai", { task: "console", data: {} });
  assertEquals(c.json, { text: "Notes for the room." });
  assertEquals((await setup().send("POST", "/api/ai", { task: "toString", data: {} })).status, 400);
  const bad = setup({ reply: "no json here" });
  assertEquals((await bad.send("POST", "/api/ai", { task: "debrief", data: {}, team: "north" }, { code: N })).status, 502);
  assertEquals(bad.db.rows[0].reason, "bad output");
  const up = await setup({ fail: 529 }).send("POST", "/api/ai", { task: "feedback", data: {} }, { code: N });
  assertEquals(up.json, { error: "The model service returned an error (529)." });
  assertEquals(up.status, 502);
});

Deno.test("spend control: switch off hides the game master and refuses calls; budget and the team's hour give 429", async () => {
  const off = setup();
  off.db.ctl.enabled = false;
  assertEquals((await off.send("GET", "/api/state")).json.ai, false);
  const r = await off.send("POST", "/api/ai", { task: "feedback", data: {}, team: "north" }, { code: N });
  assertEquals(r.status, 503);
  assertEquals(off.asked.length, 0);
  assertEquals(off.db.rows[0].reason, "off");

  const broke = setup();
  broke.db.ctl.budget_usd = 0;
  assertEquals((await broke.send("POST", "/api/ai", { task: "feedback", data: {} }, { code: N })).status, 429);
  assertEquals(broke.asked.length, 0);

  const busy = setup({ perTeamPerHour: 2 });
  const ask = (code: string, team: string) => busy.send("POST", "/api/ai", { task: "feedback", data: {}, team }, { code });
  assertEquals((await ask(N, "north")).status, 200);
  assertEquals((await ask(N, "south")).status, 200); // the team is the one the code names, whatever the body says
  assertEquals((await ask(N, "north")).json, { error: "Limit reached. Try again later." });
  assertEquals((await ask(S, "south")).status, 200);
  assertEquals(busy.db.rows.map((x) => x.device).sort(), ["north", "north", "north", "south"]);
});

Deno.test("team codes: one per team, typed loosely; the class code alone is refused; a game set up before codes had their own salt follows the class code; a failed read is 500", async () => {
  const { send, db } = setup();
  const loose = N.toLowerCase().slice(0, 3) + "-" + N.toLowerCase().slice(3);
  assertEquals((await send("GET", "/api/state", undefined, { code: loose })).json.team, "north");
  assertEquals((await send("GET", "/api/state", undefined, { code: S })).json.team, "south");
  assert(N !== S && N !== T);
  assertEquals((await send("GET", "/api/state", undefined, { code: N.slice(0, 5) })).status, 401);
  const cls = await send("GET", "/api/state", undefined, { code: T });
  assertEquals(cls.status, 401);
  assertEquals(cls.json.error, "This game has its own code. Ask the facilitators for it.");

  db.ctl.class_code_salt = "rotated-salt";
  resetRoomCache(); // the fifteen seconds have passed
  assertEquals((await send("GET", "/api/state", undefined, { code: N })).status, 401);
  const fresh = await teamCode(PEPPER, "rotated-salt", "north");
  assertEquals((await send("GET", "/api/state", undefined, { code: fresh })).json.role, "team");
  assertEquals((await send("GET", "/api/state")).json.codes.north, fresh); // the console shows the current codes
  assertEquals((await send("GET", "/api/state")).json.role, "facilitator"); // the console code does not rotate

  resetRoomCache();
  db.control = () => Promise.reject(new Error("db down"));
  assertEquals((await send("GET", "/api/state", undefined, { code: fresh })).status, 500);
  assertEquals((await send("GET", "/api/health")).json.aiLive, false);
});

Deno.test("bridge v7: coach suggests or critiques one step, on the server's criteria; afterwards offers one hypothesis", async () => {
  const s = setup({ reply: '{"fields":{"mechanism":"m"},"note":"n"}' });
  const work = { step: "margin", charter: "Opportunity: heat for dairies", this_step: { escape: "scarce" }, not_known_yet: { what: "w", tell: "t", by: "2027" } };
  const r = await s.send("POST", "/api/ai", { task: "coach", data: { mode: "suggest", step: "margin", data: work }, team: "north" }, { code: N });
  assertEquals(r.status, 200);
  assertEquals(r.json, { json: { fields: { mechanism: "m" }, note: "n" } });
  assert(s.asked[0].system.startsWith("You are the game master of Six Moves, coaching") && !s.asked[0].system.includes("Tokens:"));
  assert(s.asked[0].user.startsWith("This step: What the margin rests on. What a good answer has: One escape"));
  assert(s.asked[0].user.includes('"not_known_yet"') && s.asked[0].user.includes("Field keys and what each needs: escape (one of: diff, fence, scarce)") && s.asked[0].user.includes("rivalMonths ("));
  assertEquals(s.db.rows[0].kind, "six-moves.coach");
  const c = setup({ reply: '{"points":[{"field":"mechanism","issue":"i","question":"q?"}],"verdict":"v"}' });
  const cr = await c.send("POST", "/api/ai", { task: "coach", data: { mode: "critique", step: "toString", data: {} }, team: "north" }, { code: N });
  assertEquals(cr.status, 200);
  assert(c.asked[0].user.startsWith("This step: The opportunity.") && c.asked[0].user.includes("Critique what the team wrote")); // an unknown step falls back to step 1
  assert(c.asked[0].user.includes("short sentences of at most 15 words each"));
  assertEquals((await setup({ reply: '{"verdict":"v"}' }).send("POST", "/api/ai", { task: "coach", data: { mode: "critique", step: "opp" }, team: "north" }, { code: N })).status, 502);
  const a = setup({ reply: '{"hypothesis":"The team chose fast. Does that fit?","question":"q?"}' });
  const ar = await a.send("POST", "/api/ai", { task: "afterwards", data: { record: [["Who chose", "Bram's opportunity."], ["Who argued against", "No one."]], reflections: { r2: "The price." } }, team: "north" }, { code: N });
  assertEquals(ar.status, 200);
  assertEquals(ar.json.json.question, "q?");
  assert(a.asked[0].user.includes("Who argued against: No one.") && a.asked[0].user.includes("Where we filled a gap with confidence instead of a test: The price.") && a.asked[0].user.includes("What we changed because someone disagreed: (not written)"));
  assert(a.asked[0].system.includes("Never use a person's name"));
  assertEquals(a.db.rows[0].kind, "six-moves.afterwards");
});

Deno.test("the page and the server carry the same build, so the console and /api/health can be compared", () => {
  const page = Deno.readTextFileSync(new URL("../artifacts/six-moves.html", import.meta.url));
  assertEquals(page.match(/const BUILD = "([^"]+)"/)?.[1], BUILD);
});

Deno.test("every button that calls the game master is gold", () => {
  const page = Deno.readTextFileSync(new URL("../artifacts/six-moves.html", import.meta.url));
  const buttons = page.match(/<button [^>]*data-action="(gen-feedback|gen-debrief|gen-console|b-coach|b-redteam|b-after)"/g) ?? [];
  assertEquals(buttons.length, 7);
  for (const b of buttons) assert(b.startsWith('<button class="ai" '), b);
});

Deno.test("21 teams: the console's debrief notes take every table; a team's own call stays capped", async () => {
  // A pessimistic table: every charter line at its 400-character limit, long results each round.
  const table = (i: number) => ({
    team: "Team " + i, case: "Power-to-X", route: "Pipeline",
    charter: { l1: "a".repeat(400), l2: "b".repeat(400), l3: "c".repeat(400), route: "pipeline", locked: true },
    rounds: [1, 2, 3].map((r) => ({ years: "20" + (25 + 2 * r), moves: ["x".repeat(40), "y".repeat(40)], decided: "all", people_moment: "p".repeat(400), results: Array(6).fill("r".repeat(200)) })),
    position_path: [2, 3, 3, 4], final: { Position: 4, Trust: 3, Tokens: 1 }, verdict: "strong", flags: { blind: false, broken: 0, noPromise: 0, capped: false },
  });
  const all = Array.from({ length: 21 }, (_, i) => table(i + 1));
  assert(JSON.stringify(all).length > 40000, "the test must exceed the old limit");
  const ok = await setup({ reply: "Notes." }).send("POST", "/api/ai", { task: "console", data: { tables: all } });
  assertEquals(ok.status, 200);
  const team = await setup().send("POST", "/api/ai", { task: "feedback", data: { tables: all }, team: "north" }, { code: N });
  assertEquals(team.status, 413);
  const huge = await setup().send("POST", "/api/ai", { task: "console", data: { x: "z".repeat(160001) } });
  assertEquals(huge.status, 413);
});

Deno.test("21 teams: setup and the console allow up to 24, and new teams spread evenly over the cases", () => {
  const page = Deno.readTextFileSync(new URL("../artifacts/six-moves.html", import.meta.url));
  assertEquals(page.match(/const MAX_TEAMS = (\d+);/)?.[1], "24");
  assert(!/length>=6\b|length<6\b/.test(page), "no six-team limit left");
  const src = page.slice(page.indexOf("function leastUsedCase("), page.indexOf("function setupView("));
  const CASES = { ptx: {}, mistral: {}, quantum: {} };
  const leastUsedCase = new Function("CASES", src + "; return leastUsedCase;")(CASES);
  const teams: { case: string }[] = [{ case: "ptx" }, { case: "mistral" }, { case: "quantum" }];
  while (teams.length < 21) teams.push({ case: leastUsedCase(teams) });
  const n = (k: string) => teams.filter((t) => t.case === k).length;
  assertEquals([n("ptx"), n("mistral"), n("quantum")], [7, 7, 7]);
});

Deno.test("the console compares any number of teams on a case: one row and one small chart each, no shared colours", () => {
  const page = Deno.readTextFileSync(new URL("../artifacts/six-moves.html", import.meta.url));
  const at = page.indexOf("function pathSVG(");
  const pathSVG = new Function(page.slice(at, page.indexOf("function debriefView(")) + "; return pathSVG;")() as (v: number[], label: string) => string;
  const full = pathSVG([2, 2, 5, 5], "North, position by round: 2, 2, 5, 5");
  assertEquals(full.match(/points="([^"]+)"/)?.[1].split(" ").length, 4);
  assert(full.includes('aria-label="North, position by round: 2, 2, 5, 5"'));
  assert(!/NaN|undefined/.test(full + pathSVG([2], "not started")), "a team that has not played still draws");
  const section = page.slice(page.indexOf("// compare\n"), page.indexOf("// debrief notes\n"));
  assert(section.includes("for(const t of ts)") && section.includes("pathSVG("), "one row per team");
  assert(!/palette|legend/.test(section), "no colour list to run out of");
});

Deno.test("five players: HR joins and the CEO stays CEO; three players and the cards are as before", () => {
  const page = Deno.readTextFileSync(new URL("../artifacts/six-moves.html", import.meta.url));
  const src = page.slice(page.indexOf("const SEATS="), page.indexOf("function teamDoc(")) ;
  const names = page.slice(page.indexOf("function playerName("), page.indexOf("function statusOf("));
  const seatFns = src.slice(0, src.indexOf("function seatsOf(")) + src.slice(src.indexOf("function seatsOf(")).split("\n")[0];
  const make = new Function("settings", seatFns + "\n" + names + "; return { seatsOf, ceoOf, fiveSeats };");
  const three = { players: ["Ann", "Bram", "Clara"], charter: { locked: true } };
  const five = { players: ["Ann", "Bram", "Clara", "Dina", "Emil"], charter: { locked: true } };
  const fresh = { players: ["", "", ""], charter: null };
  for (const settings of [{}, { seats: 3 }, { seats: 5 }]) {
    const f = make(settings);
    assertEquals([1, 2, 3].map((r) => f.ceoOf(three, r)), ["Ann", "Bram", "Clara"], "a started team keeps the rotating CEO");
    assertEquals([1, 2, 3].map((r) => f.ceoOf(five, r)), ["Emil", "Emil", "Emil"]);
    assertEquals(f.seatsOf(fresh).length, (settings as { seats?: number }).seats === 5 ? 5 : 3, "three unless the console says five");
  }
  assertEquals(make({ seats: 5 }).seatsOf(fresh), ["CTO", "CFO", "CCO", "HR", "CEO"]);
  assert(page.includes("players[players.length===5?4:(r-1)%3]"), "the engine names the same CEO");
  // No card belongs to HR: the hands are the same for three and for five.
  const role = page.slice(page.indexOf("const ROLE="), page.indexOf("const SEATS="));
  assert(role.includes('Lead:{label:"CEO"') && !role.includes("HR"));
});

Deno.test("five roles: HR answers the people moment, the CEO settles disagreement, and three-player wording stays", () => {
  const page = Deno.readTextFileSync(new URL("../artifacts/six-moves.html", import.meta.url));
  const at = page.indexOf("const GLOSS=");
  const src = page.slice(at, page.indexOf("// ---------- team view"));
  const words = new Function("esc", src + "; return glossaryView;")((x: string) => x) as (five: boolean) => string;
  const three = words(false), five = words(true);
  assert(three.includes("<dt>CEO of the round</dt>") && three.includes("the CEO of the round chooses a response") && !three.includes("<dt>HR</dt>"));
  assert(five.includes("<dt>CEO</dt>") && five.includes("<dt>HR</dt>") && five.includes("HR chooses a response after hearing the others"));
  assert(!five.includes("CEO of the round"), "nothing left of the rotating CEO");
  assertEquals(page.split("fiveSeats(doc)?{roles:AI_ROLES5}:{}").length - 1, 2, "feedback, debrief and facilitator notes know HR decided");
  assert(page.includes('five?"We disagreed, the CEO decided":"The CEO decided"'));
});

Deno.test("a card with options shows what each option costs and gives", () => {
  const page = Deno.readTextFileSync(new URL("../artifacts/six-moves.html", import.meta.url));
  const line = page.match(/function optsHtml\(c\)\{.*\}/)![0];
  const optsHtml = new Function("esc", line + "; return optsHtml;")((x: string) => x) as (c: unknown) => string;
  const data = JSON.parse(page.match(/^const GAME_DATA = (\{.*\});?$/m)![1]);
  const withOptions = data.common.filter((c: { options?: unknown }) => c.options);
  assertEquals(withOptions.map((c: { id: string }) => c.id).sort(), ["pivot", "secure"]);
  for (const c of withOptions) for (const o of c.options) assert(optsHtml(c).includes(o.text), c.name + ": " + o.label);
  assertEquals(optsHtml({ id: "monkey" }), "", "a card without options is as before");
  assert(page.includes("+optsHtml(c)+"), "the card uses it");
});

// One request as a device on a network would send it.
function device(o: ReturnType<typeof setup>, net: string, clock = () => new Date("2027-01-06T09:00:00Z")) {
  return async (code: string, pass?: string) => {
    const r = await handle(new Request("https://x/functions/v1/six-moves/api/state", { headers: { "x-code": code, Origin: ORIGIN, "x-forwarded-for": net, ...(pass ? { "x-pass": pass } : {}) } }),
      { docs: o.docs, spend: o.db, callModel: () => Promise.reject(new Error("no")), hasKey: true, facilitatorCode: F, pepper: PEPPER, allowedOrigins: ORIGIN, now: clock });
    return { status: r.status, json: await r.json() };
  };
}

Deno.test("wrong codes: a network that sends too many learns nothing more, not even from a right code", async () => {
  const o = setup(); let now = new Date("2027-01-06T09:00:00Z"); o.db.clock = () => now;
  const bad = device(o, "203.0.113.7", () => now), other = device(o, "203.0.113.8", () => now);
  const signedIn = (await bad(N)).json.pass, boss = (await bad(F)).json.pass;
  assert(signedIn && boss && signedIn !== boss);
  for (let i = 0; i < TRIES; i++) assertEquals((await bad("guess" + i)).status, 401);
  assertEquals((await bad("one more")).status, 429);
  assertEquals((await bad(S)).status, 429); // a right code gets the same answer as a wrong one
  assertEquals((await bad(F)).status, 429);
  assertEquals((await bad(S, signedIn)).status, 429); // a pass goes with one code
  assertEquals((await bad(N, signedIn)).status, 200); // a team that signed in before plays on
  assertEquals((await bad(F, boss)).status, 200);
  assertEquals((await other(S)).status, 200); // another network is not held up
  resetRoomCache(); // another copy of the server: the count is shared
  assertEquals((await bad("again")).status, 429);
  now = new Date(now.getTime() + 11 * 60_000);
  assertEquals((await bad(S)).status, 200);
  const rows = JSON.stringify(o.db.rows);
  assert(!rows.includes("203.0.113") && !rows.includes("guess"), "neither the address nor the code tried is stored");
  assertEquals(o.db.rows.reduce((a, r) => a + r.cost_usd, 0), 0);
});

Deno.test("wrong codes: right codes and empty ones are never counted, and a class making mistakes is not held up", async () => {
  const o = setup(), room = device(o, "198.51.100.1");
  for (let i = 0; i < 100; i++) { assertEquals((await room("typo" + i)).status, 401); assertEquals((await room(i % 2 ? N : S)).status, 200); }
  assertEquals((await room("")).status, 401);
  assertEquals(o.db.rows.length, 100);
  (o.db as { reserve: unknown }).reserve = () => Promise.reject(new Error("the count is down"));
  assertEquals((await room("nope")).status, 401); // a wrong code is refused even when it can't be counted
});

// ---------- one code for the room ----------
const ROOM = await teamCode(PEPPER, "test-salt", "room!");
const D1 = "a".repeat(32), D2 = "b".repeat(32);

Deno.test("room code: lists the teams and who is taken, and opens nothing else", async () => {
  const { send, docs } = setup();
  docs.rows.set("team:north", { id: "team:north", data: { id: "north", players: ["secret"] }, version: 1 });
  const st = await send("GET", "/api/state", undefined, { code: ROOM.toLowerCase() });
  const { pass, ...seen } = st.json;
  assert(/^[0-9a-f]{64}$/.test(pass));
  assertEquals(seen, { role: "room", ai: false, debrief: null, teams: {}, versions: {}, settings: { teams: SETTINGS.teams }, taken: [] });
  assert(!JSON.stringify(st.json).includes("secret"));
  const room = { code: ROOM };
  for (const [m, p, b] of [["PUT", "/api/doc/settings", { data: {}, base: 1 }], ["PUT", "/api/doc/debrief", { data: {}, base: 0 }], ["PUT", "/api/doc/team/south", { data: {}, base: 0 }], ["DELETE", "/api/doc/team/north"], ["POST", "/api/reset"], ["GET", "/api/download"], ["POST", "/api/undo", { team: "north", round: 1 }], ["POST", "/api/draw", { case: "ptx" }], ["POST", "/api/release", { team: "north" }], ["POST", "/api/ai", { task: "feedback", data: {} }]] as [string, string, unknown?][]) {
    assertEquals([p, (await send(m, p, b, room)).status], [p, 403]);
  }
  assertEquals(docs.rows.has("team:south"), false);
  assertEquals((await setup({ empty: true }).send("GET", "/api/state", undefined, room)).status, 401); // no game yet: no room
});

Deno.test("room code: the first device keeps the team; the same device gets it again; a wrong tap gives the first team back", async () => {
  const { send, docs } = setup(), room = { code: ROOM }, claim = (team: string, by: string) => send("POST", "/api/claim", { team, by }, room);
  assertEquals((await claim("north", D1)).json, { ok: true, team: "north", code: N });
  assertEquals((await claim("north", D1)).json.code, N); // the answer was lost on the way
  const no = await claim("north", D2);
  assertEquals([no.status, no.json], [409, { error: "Another device already has North." }]);
  assertEquals((await send("GET", "/api/state", undefined, room)).json.taken, ["north"]);
  assertEquals((await send("GET", "/api/state")).json.taken, ["north"]);
  assertEquals((await send("GET", "/api/state", undefined, { code: N })).json.ownCode, N); // shown for a second device
  assertEquals((await claim("south", D1)).json.code, S); // wrong tap: north goes back
  assertEquals((await send("GET", "/api/state", undefined, room)).json.taken, ["south"]);
  await send("PUT", "/api/doc/team/south", { data: { players: ["A"] }, base: 0 }, { code: S });
  assertEquals((await claim("north", D1)).status, 200); // south has started, so it stays taken
  assertEquals((await send("GET", "/api/state", undefined, room)).json.taken, ["north", "south"]);
  for (const bad of [{ team: "west", by: D1 }, { team: "north" }, { team: "north", by: "x" }, { by: D1 }, null]) assertEquals((await send("POST", "/api/claim", bad, room)).status, 400);
  assertEquals((await send("POST", "/api/claim", { team: "south", by: D2 }, { code: N })).status, 404); // a team's own code picks nothing
  assert(!JSON.stringify((await send("GET", "/api/state")).json).includes(D1)); // device names stay on the server
  assert(docs.rows.has("claims"));
});

Deno.test("room code: a team started with its own code is not given away; a facilitator frees it and its game stays", async () => {
  const { send, docs } = setup(), room = { code: ROOM };
  await send("PUT", "/api/doc/team/north", { data: { players: ["A"] }, base: 0 }, { code: N });
  assertEquals((await send("POST", "/api/claim", { team: "north", by: D1 }, room)).status, 409);
  assertEquals((await send("GET", "/api/state", undefined, room)).json.taken, ["north"]);
  assertEquals((await send("POST", "/api/release", { team: "west" })).status, 400);
  assertEquals((await send("POST", "/api/release", { team: "north" }, { code: N })).status, 403);
  assertEquals((await send("POST", "/api/release", { team: "north" })).json, { ok: true });
  assertEquals((await send("GET", "/api/state", undefined, room)).json.taken, []);
  assertEquals((await send("POST", "/api/claim", { team: "north", by: D1 }, room)).json.code, N);
  assertEquals((docs.rows.get("team:north")!.data as { players: string[] }).players, ["A"]);
});

Deno.test("room code: 21 tables pick at once, and two devices never get the same team", async () => {
  const { send, docs } = setup(), teams = Array.from({ length: 21 }, (_, i) => ({ id: `team-${i + 1}`, name: `Team ${i + 1}`, case: "ptx" }));
  docs.rows.set("settings", { id: "settings", data: { teams }, version: 1 });
  const got = await Promise.all(teams.flatMap((t, i) => ["c", "d"].map((x) => send("POST", "/api/claim", { team: t.id, by: (x + i.toString(36)).padEnd(20, "0") }, { code: ROOM }))));
  assertEquals(got.filter((g) => g.status === 200).length, 21);
  assertEquals(got.filter((g) => g.status === 409).length, 21);
  assertEquals(new Set(got.filter((g) => g.status === 200).map((g) => g.json.team)).size, 21);
  assertEquals((await send("GET", "/api/state", undefined, { code: ROOM })).json.taken.length, 21);
});

Deno.test("room code: picking a team is not part of the game, a removed team is forgotten, and a new game has a new code", async () => {
  const { send, docs } = setup();
  const before = (await send("GET", "/api/download")).json;
  await send("POST", "/api/claim", { team: "north", by: D1 }, { code: ROOM });
  const after = (await send("GET", "/api/download")).json;
  assertEquals(after.stamp, before.stamp); // picking after the download does not ask for a second one
  assert(!JSON.stringify(after.file).includes(D1) && !JSON.stringify(after.file).includes(ROOM));
  const cur = (await send("GET", "/api/state")).json;
  assertEquals("claims" in cur.versions, false);
  assertEquals((await send("PUT", "/api/doc/settings", { data: { ...cur.settings, teams: [SETTINGS.teams[1]] }, base: cur.versions.settings })).status, 200);
  assertEquals(docs.rows.get("claims")!.data, {});
  assertEquals((await send("POST", "/api/reset", { stamp: (await send("GET", "/api/download")).json.stamp })).status, 200);
  assertEquals(docs.rows.size, 0);
  await send("PUT", "/api/doc/settings", { data: SETTINGS, base: 0 });
  const next = (await send("GET", "/api/state")).json;
  assert(next.room && next.room !== cur.room && !Object.values(next.codes).includes(next.room));
  assertEquals((await send("GET", "/api/state", undefined, { code: cur.room })).status, 401);
});

Deno.test("AI answers: debriefs, feedback and the console's notes have room to finish", () => {
  assertEquals([TASKS.feedback.maxTokens, TASKS.debrief.maxTokens, TASKS.console.maxTokens], [4000, 6000, 6000]);
});

Deno.test("a weak network: the page never waits for outside fonts, and no request waits for ever", async () => {
  const page = await Deno.readTextFile(new URL("../artifacts/six-moves.html", import.meta.url));
  for (const [tag] of page.matchAll(/<link[^>]*rel="stylesheet"[^>]*>/g)) assert(tag.includes('media="print"'), "holds the page up: " + tag);
  assert(!/<script[^>]+src=/.test(page), "the game's code is in the page itself");
  assertEquals([...page.matchAll(/[^.\w]fetch\(/g)].length, 1);
  assert(page.includes("signal:stop.signal"));
});
