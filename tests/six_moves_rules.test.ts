// Six Moves with the rules on the server: what a team's device can read, and
// which rounds the server refuses. Every check reads the raw HTTP response.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { handle, resetRoomCache } from "../supabase/functions/six-moves/handler.ts";
import { teamCode } from "../supabase/functions/six-moves/rules.ts";
import * as E from "../supabase/functions/six-moves/engine.js";
import { MemDb, MemDocs } from "./memstore.ts";

const ORIGIN = "https://theaiminute.blog", PEPPER = "test-pepper", F = "facilitator-code";
const N = await teamCode(PEPPER, "test-salt", "north"), S = await teamCode(PEPPER, "test-salt", "south");
const SETTINGS = { teams: [{ id: "north", name: "North", case: "ptx" }, { id: "south", name: "South", case: "ptx" }], openRound: 1 };
const PLAYERS = ["Ana (CTO)", "Bo (CFO)", "Cy (CCO)"];
// The traced Power-to-X team from the factory review: 82 points, "Won the market, lost the room".
const TRACED = [
  { round: 1, cards: [{ id: "monkey" }], agreed: "all", promise: { kind: "card", target: "book", owner: 1 } },
  { round: 2, cards: [{ id: "refocus" }, { id: "book" }], agreed: "ceo", pm: 1, promise: { kind: "card", target: "room", owner: 2 } },
  { round: 3, cards: [{ id: "secure", opt: "partner" }, { id: "pivot", opt: "pivot", route: "local" }], agreed: "ceo", pm: 2, due: { type: "release", reason: "tokens ran short" } },
];
// A round-1 turn that measures nothing.
const QUIET = { round: 1, cards: [{ id: "room" }], agreed: "all", promise: { none: true } };

function setup() {
  resetRoomCache();
  const docs = new MemDocs(), db = new MemDb();
  const send = async (method: string, path: string, body?: unknown, code = F) => {
    const res = await handle(
      new Request("https://x.supabase.co/functions/v1/six-moves" + path, { method, headers: { "content-type": "application/json", "x-code": code, Origin: ORIGIN }, body: body === undefined ? undefined : JSON.stringify(body) }),
      { docs, spend: db, callModel: () => Promise.reject(new Error("no model")), hasKey: false, facilitatorCode: F, pepper: PEPPER, allowedOrigins: ORIGIN },
    );
    const text = await res.text();
    return { status: res.status, text, json: JSON.parse(text) };
  };
  // A team's write, as the page makes it: the whole document, on the version it last read.
  const write = async (code: string, id: string, edit: (d: any) => void) => {
    const cur = docs.rows.get("team:" + id);
    const d = cur ? structuredClone(cur.data) as any : {};
    edit(d);
    return await send("PUT", "/api/doc/team/" + id, { data: d, base: cur ? cur.version : 0 }, code);
  };
  const lock = (code: string, id: string) => write(code, id, (d) => { d.players = PLAYERS; d.charter = { route: "pipeline", locked: true }; });
  const play = (code: string, id: string, turn: unknown) => write(code, id, (d) => { d.turns = (d.turns || []).concat([structuredClone(turn)]); });
  return { docs, db, send, write, lock, play };
}

async function started(fav = false) {
  const t = setup();
  await t.send("PUT", "/api/doc/settings", { data: SETTINGS, base: 0 });
  (t.docs.rows.get("settings")!.data as any).codeSalt = "test-salt"; // so N and S are this game's codes
  await t.send("POST", "/api/draw", { case: "ptx", fav });
  await t.lock(N, "north");
  await t.lock(S, "south");
  return t;
}

const LEAK = /"(fav|bindBad|draws|salt|code|codeSalt)"/;

Deno.test("the hidden answer never reaches a team: not in its state, not in its replies, not before it measures", async () => {
  const t = await started(false);
  const q = await t.play(S, "south", QUIET);
  assertEquals(q.status, 200, q.text);
  for (const code of [N, S]) {
    const st = await t.send("GET", "/api/state", undefined, code);
    assert(!LEAK.test(st.text), st.text.slice(0, 300));
    assert(!/favourable/i.test(st.text), "no hint of the hidden answer before it is revealed");
  }
  assert(!LEAK.test(q.text) && !/favourable/i.test(q.text));
  // The facilitators see it, and every team's code.
  const f = await t.send("GET", "/api/state");
  assertEquals(f.json.settings.draws.ptx.fav, false);
  assertEquals(f.json.codes, { north: N, south: S });
});

Deno.test("a team that does not measure gets the same Round 1, word for word, under either answer, in every case", () => {
  for (const [k, cs] of Object.entries(E.GAME_DATA.cases as Record<string, any>)) {
    for (const route of Object.keys(cs.routes)) for (const c of E.GAME_DATA.common.concat(cs.cards)) {
      if (c.measure || ["monkey", "club", "sovereign", "anchor"].includes(c.id)) continue;
      const turn = { round: 1, cards: [c.options ? { id: c.id, opt: c.options[0].id } : { id: c.id }], agreed: "all", promise: { none: true } };
      const team = { players: PLAYERS, charter: { route, locked: true }, turns: [turn] };
      const out = (fav: boolean, bindBad: boolean) => JSON.stringify(E.replay(cs, team, { draws: { [k]: { fav, bindBad } } }));
      const a = out(true, true);
      for (const [f, b] of [[false, false], [true, false], [false, true]]) assertEquals(out(f as boolean, b as boolean), a, k + " " + route + " " + c.id);
    }
  }
});

Deno.test("a team that measures in Round 1 learns its answer from the resolved round, and only that team", async () => {
  const t = await started(false);
  const m = await t.play(N, "north", TRACED[0]);
  assertEquals(m.status, 200, m.text);
  assertStringIncludes(m.text, "the hidden answer is revealed to you: unfavourable.");
  assert(!LEAK.test(m.text));
  await t.play(S, "south", QUIET);
  const south = await t.send("GET", "/api/state", undefined, S);
  assert(!/favourable/i.test(south.text) && !south.text.includes("monkey"), "nothing of the other team's round");
});

Deno.test("the traced team plays through the server to 82, 'Won the market, lost the room', as the page scores it", async () => {
  const t = await started(false);
  for (const turn of TRACED) {
    if (turn.round === 3) await t.send("PUT", "/api/doc/settings", { data: { ...SETTINGS, openRound: 3 }, base: t.docs.rows.get("settings")!.version });
    const r = await t.play(N, "north", turn);
    assertEquals(r.status, 200, r.text);
  }
  const st = await t.send("GET", "/api/state", undefined, N);
  assertEquals(st.json.replays.north.score.total, 82);
  assertEquals(st.json.replays.north.score.verdict, "Won the market, lost the room");
  const doc = t.docs.rows.get("team:north")!.data as any;
  const page = E.replay((E.GAME_DATA.cases as any).ptx, doc, { draws: { ptx: { fav: false, bindBad: (await t.send("GET", "/api/state")).json.settings.draws.ptx.bindBad } } });
  assertEquals(JSON.stringify(st.json.replays.north), JSON.stringify({ rounds: page.rounds, states: page.states, final: page.final, score: page.score }));
});

Deno.test("an illegal round is refused with the engine's reason, and nothing is saved", async () => {
  const t = await started();
  const refuse = async (turn: unknown, why: string) => {
    const before = t.docs.rows.get("team:north")!.version;
    const r = await t.play(N, "north", turn);
    assertEquals([r.status, r.json.error], [422, why]);
    assertEquals(t.docs.rows.get("team:north")!.version, before);
  };
  const base = { round: 1, agreed: "all", promise: { none: true } };
  await refuse({ ...base, cards: [{ id: "pivot", opt: "pivot", route: "local" }] }, "Pivot is only possible from Round 2.");
  await refuse({ ...base, cards: [{ id: "allin" }, { id: "book" }] }, "At most one commitment a round.");
  await refuse({ ...base, cards: [{ id: "monkey" }, { id: "club" }, { id: "room" }] }, "At most two moves a round.");
  await refuse({ ...base, cards: [] }, "Choose your moves.");
  await refuse({ ...base, cards: [{ id: "nope" }] }, "Unknown card.");
  await refuse({ ...base, round: 2, cards: [{ id: "room" }] }, "This is not the next round.");
  await refuse({ ...base, cards: [{ id: "room" }], promise: undefined }, "Make a promise, or choose no promise.");
  await refuse({ ...base, cards: [{ id: "room" }], promise: { owner: 0, kind: "card", target: "room" } }, "Promise a card the team has not played.");
  await refuse({ ...base, cards: [{ id: "room" }], pm: 0 }, "There is no people moment in Round 1.");
  // Not enough tokens, in the engine's own words: after monkey and room, 4 tokens are left.
  assertEquals((await t.play(N, "north", { ...base, cards: [{ id: "monkey" }, { id: "room" }] })).status, 200);
  await refuse({ round: 2, cards: [{ id: "allin" }, { id: "golocal" }], agreed: "all", pm: 0, promise: { none: true } }, "Not enough tokens: this costs 5, you have 4.");
});

Deno.test("rounds are played in order, one at a time, only when open, and stay as submitted", async () => {
  const t = await started();
  assertEquals((await t.play(N, "north", TRACED[0])).status, 200);
  const two = await t.write(N, "north", (d) => { d.turns.push(structuredClone(TRACED[1]), structuredClone(TRACED[2])); });
  assertEquals([two.status, two.json.error], [422, "Submit one round at a time."]);
  assertEquals((await t.play(N, "north", TRACED[1])).status, 200);
  const early = await t.play(N, "north", TRACED[2]);
  assertEquals([early.status, early.json.error], [422, "Round 3 is not open yet."]);
  const edit = await t.write(N, "north", (d) => { d.turns[0].agreed = "ceo"; });
  assertEquals([edit.status, edit.json.error], [422, "A submitted round cannot be changed."]);
  const drop = await t.write(N, "north", (d) => { d.turns.pop(); });
  assertEquals([drop.status, drop.json.error], [422, "A submitted round cannot be removed."]);
  const charter = await t.write(N, "north", (d) => { d.charter.route = "local"; });
  assertEquals([charter.status, charter.json.error], [422, "The charter is locked."]);
  // What the page adds later is still allowed, once: the game master's feedback and the reflection.
  assertEquals((await t.write(N, "north", (d) => { d.turns[0].feedback = { story: "s" }; d.turns[0].reflection = { ceoLast: true, least: 1 }; })).status, 200);
  assertEquals((await t.write(N, "north", (d) => { d.turns[0].reflection = { ceoLast: false, least: 0 }; })).status, 422);
  // The server stamps the time a round was submitted.
  assert(typeof (t.docs.rows.get("team:north")!.data as any).turns[1].submittedAt === "string");
});

Deno.test("a round before the charter is locked is refused; facilitators can still correct any team", async () => {
  const t = setup();
  await t.send("PUT", "/api/doc/settings", { data: SETTINGS, base: 0 });
  (t.docs.rows.get("settings")!.data as any).codeSalt = "test-salt"; // so N and S are this game's codes
  const r = await t.play(N, "north", QUIET);
  assertEquals([r.status, r.json.error], [422, "Lock the charter before playing a round."]);
  const fix = await t.send("PUT", "/api/doc/team/north", { data: { turns: [{ round: 9 }] }, base: 0 }, F);
  assertEquals(fix.status, 200);
});

Deno.test("draws: set at setup for every case, drawn again or set by facilitators, never by a team", async () => {
  const t = setup();
  await t.send("PUT", "/api/doc/settings", { data: { ...SETTINGS, draws: { ptx: { fav: true } } }, base: 0 });
  (t.docs.rows.get("settings")!.data as any).codeSalt = "test-salt"; // so N and S are this game's codes
  const f = await t.send("GET", "/api/state");
  assertEquals(Object.keys(f.json.settings.draws).sort(), ["mistral", "ptx", "quantum"]);
  assert(!("draws" in (t.docs.rows.get("settings")!.data as any)), "draws are not stored in the settings");
  const set = await t.send("POST", "/api/draw", { case: "quantum", fav: true });
  assertEquals(set.json.draws.quantum.fav, true);
  assertEquals(set.json.draws.quantum.bindBad, f.json.settings.draws.quantum.bindBad); // setting the answer keeps the partner signal
  assertEquals((await t.send("POST", "/api/draw", { case: "nowhere" })).status, 400);
  assertEquals((await t.send("POST", "/api/draw", { case: "ptx" }, N)).status, 403);
});

Deno.test("an older game's obfuscated draws are read, hidden from teams, and moved out of the settings on the next save", async () => {
  const t = setup();
  const salt = "legacy-salt-123";
  const old = { ...SETTINGS, salt, draws: { ptx: { code: E.encodeDraw({ fav: true, bindBad: false }, salt) } } };
  t.docs.rows.set("settings", { id: "settings", data: old, version: 4 });
  const team = await t.send("GET", "/api/state", undefined, N);
  assert(!LEAK.test(team.text), team.text);
  assertEquals(team.json.settings.drawn, { ptx: true });
  assertEquals((await t.send("GET", "/api/state")).json.settings.draws.ptx, { fav: true, bindBad: false });
  await t.send("PUT", "/api/doc/settings", { data: old, base: 4 });
  assertEquals((t.docs.rows.get("draws")!.data as any).ptx, { fav: true, bindBad: false });
  assert(!("salt" in (t.docs.rows.get("settings")!.data as any)));
});

Deno.test("two laptops at a table: when the other one submits, this one starts the next round clean", () => {
  const page = Deno.readTextFileSync(new URL("../artifacts/six-moves.html", import.meta.url));
  const src = page.match(/^function startRound\(.*$/m)?.[0];
  assert(src, "startRound is in the page");
  assert(/function roundForm\(id,cs,doc,rep,r\)\{\n  startRound\(ui,id\+"\/"\+r\);/.test(page), "every round form starts with it");
  const startRound = new Function(src + "; return startRound;")() as (u: Record<string, unknown>, key: string) => void;
  const chosen = (): Record<string, unknown> => ({ sel: [{ id: "monkey" }], pm: 0, agreed: "ceo", promise: { none: true }, due: { type: "release" }, tab: "round" });
  const u: Record<string, unknown> = { ...chosen(), roundKey: "team-1/2" };
  startRound(u, "team-1/2");
  assertEquals(u, { ...chosen(), roundKey: "team-1/2" }); // polling in the same round keeps the choices
  startRound(u, "team-1/3");
  assertEquals(u, { sel: [], pm: null, agreed: "all", promise: null, due: null, tab: "round", roundKey: "team-1/3" });
});

Deno.test("team codes last the whole course: rotating the class code or editing the settings keeps them, a new game changes them", async () => {
  const { docs, db, send } = setup();
  await send("PUT", "/api/doc/settings", { data: SETTINGS, base: 0 });
  const first = (await send("GET", "/api/state")).json;
  assertEquals((await send("GET", "/api/state", undefined, first.codes.north)).json.team, "north");

  db.ctl.class_code_salt = "rotated-overnight";
  resetRoomCache();
  assertEquals((await send("GET", "/api/state")).json.codes, first.codes);
  // the console saves the settings it was given, with a salt a browser made up
  assertEquals((await send("PUT", "/api/doc/settings", { data: { ...first.settings, openRound: 3, codeSalt: "forged" }, base: 1 })).status, 200);
  const later = await send("GET", "/api/state");
  assertEquals(later.json.codes, first.codes);
  const seed = (docs.rows.get("settings")!.data as any).codeSalt;
  assert(seed.length === 32 && !later.text.includes(seed), "the seed stays on the server");
  assert(!(await send("GET", "/api/state", undefined, first.codes.north)).text.includes(seed));
  assert(!(await send("PUT", "/api/doc/settings", { data: SETTINGS, base: 0 })).text.includes(seed), "not in a conflict either");

  await send("POST", "/api/reset", { stamp: (await send("GET", "/api/download")).json.stamp });
  await send("PUT", "/api/doc/settings", { data: SETTINGS, base: 0 });
  assert((await send("GET", "/api/state")).json.codes.north !== first.codes.north, "the last cohort's codes stop working");
  assertEquals((await send("GET", "/api/state", undefined, first.codes.north)).status, 401);
});

Deno.test("a game set up before this version keeps the codes it shows now, once its settings are saved", async () => {
  const { docs, db, send } = setup();
  docs.rows.set("settings", { id: "settings", data: structuredClone(SETTINGS), version: 1 });
  const before = (await send("GET", "/api/state")).json;
  await send("PUT", "/api/doc/settings", { data: before.settings, base: 1 });
  db.ctl.class_code_salt = "rotated-overnight";
  resetRoomCache();
  assertEquals((await send("GET", "/api/state")).json.codes, before.codes);
});

const file = async (t: { send: (m: string, p: string) => Promise<{ json: any }> }) => (await t.send("GET", "/api/download")).json;

Deno.test("download: the whole game with its results, without the codes or their seed; facilitators only", async () => {
  const t = await started();
  await t.send("PUT", "/api/doc/settings", { data: { ...SETTINGS, openRound: 3 }, base: 1 });
  for (const turn of TRACED) assertEquals((await t.play(N, "north", turn)).status, 200);
  await t.send("PUT", "/api/doc/debrief", { data: { text: "notes" }, base: 0 });
  const r = await t.send("GET", "/api/download"), f = r.json.file;
  assertEquals([f.format, f.debrief.text, Object.keys(f.teams).sort()], ["six-moves-game/1", "notes", ["north", "south"]]);
  assertEquals(f.teams.north, (t.docs.rows.get("team:north") as any).data);
  assertEquals([f.results.north.score.total, f.results.north.score.verdict], [82, "Won the market, lost the room"]);
  assertEquals(f.hidden_answers.ptx.fav, false);
  const codes = (await t.send("GET", "/api/state")).json.codes;
  for (const secret of [codes.north, codes.south, "codeSalt", F]) assert(!r.text.includes(secret), secret);
  assertEquals((await t.send("GET", "/api/download", undefined, N)).status, 403);
  // a game corrected by hand that no longer replays can still be saved
  await t.send("PUT", "/api/doc/team/south", { data: { charter: 1, turns: [{ round: 9 }] }, base: t.docs.rows.get("team:south")!.version });
  assertEquals((await file(t)).file.teams.south, { charter: 1, turns: [{ round: 9 }] });
});

Deno.test("new game: refused without a download, or when anything changed since it", async () => {
  const t = await started();
  const kept = () => t.docs.rows.has("team:north") && t.docs.rows.has("settings");
  assertEquals((await t.send("POST", "/api/reset")).status, 428);
  assertEquals((await t.send("POST", "/api/reset", { stamp: "x" })).status, 412);
  const changes: (() => Promise<unknown>)[] = [
    () => t.play(N, "north", QUIET),
    () => t.send("POST", "/api/draw", { case: "ptx", fav: true }),
    () => t.send("PUT", "/api/doc/debrief", { data: { text: "late" }, base: 0 }),
  ];
  for (const change of changes) {
    const { stamp } = await file(t);
    await change();
    assertEquals([(await t.send("POST", "/api/reset", { stamp })).status, kept()], [412, true]);
  }
  // a team reset and set up again has the version it had before: still a change
  await t.send("DELETE", "/api/doc/team/south");
  await t.lock(S, "south");
  const { stamp } = await file(t);
  await t.send("DELETE", "/api/doc/team/south");
  await t.write(S, "south", (d) => { d.players = ["Other", "People", "Here"]; });
  assertEquals((await t.send("POST", "/api/reset", { stamp })).status, 412);
  assertEquals((await t.send("POST", "/api/reset", { stamp }, N)).status, 403);
  assertEquals((await t.send("POST", "/api/reset", { stamp: (await file(t)).stamp })).json, { ok: true });
  assertEquals(t.docs.rows.size, 0);
});

Deno.test("undo: takes back one team's last round only, once, and the team can play it again", async () => {
  const t = await started();
  await t.send("PUT", "/api/doc/settings", { data: { ...SETTINGS, openRound: 3 }, base: 1 });
  for (const turn of TRACED) await t.play(N, "north", turn);
  await t.play(S, "south", QUIET);
  await t.write(N, "north", (d) => { d.debrief = { hypothesis: "h" }; });
  const doc = () => t.docs.rows.get("team:north")!.data as any, before = structuredClone(doc()), south = JSON.stringify(t.docs.rows.get("team:south"));

  assertEquals((await t.send("POST", "/api/undo", { team: "north", round: 3 }, N)).status, 403);
  assertEquals((await t.send("POST", "/api/undo", { team: "north", round: 2 })).status, 409); // not the last round
  assertEquals((await t.send("POST", "/api/undo", { team: "west", round: 1 })).status, 409);
  assertEquals((await t.send("POST", "/api/undo", { team: "north" })).status, 400);
  const u = await t.send("POST", "/api/undo", { team: "north", round: 3 });
  assertEquals([u.status, u.json.data], [200, doc()]);
  assertEquals((await t.send("POST", "/api/undo", { team: "north", round: 3 })).status, 409); // pressed twice

  assertEquals(doc().turns, before.turns.slice(0, 2));
  assertEquals([doc().charter, doc().players], [before.charter, before.players]);
  assertEquals([doc().undone.length, doc().undone[0].round, doc().undone[0].turn], [1, 3, before.turns[2]]);
  assert(!("debrief" in doc()), "the debrief of an unfinished game goes");
  assertEquals(JSON.stringify(t.docs.rows.get("team:south")), south);

  assertEquals((await t.write(N, "north", (d) => { delete d.undone; })).json.error, "Only facilitators can undo a round.");
  const again = await t.play(N, "north", TRACED[2]);
  assertEquals([again.status, again.json.replay.score.total], [200, 82]);
  assertEquals((await t.send("POST", "/api/undo", { team: "south", round: 1 })).status, 200); // round 1 leaves the charter locked
  assertEquals([(t.docs.rows.get("team:south")!.data as any).turns.length, (t.docs.rows.get("team:south")!.data as any).charter.locked], [0, true]);
});

Deno.test("a reload keeps what was chosen but not sent: for that round, that code and that build only", () => {
  const page = Deno.readTextFileSync(new URL("../artifacts/six-moves.html", import.meta.url));
  const src = ["keepDraft", "keptDraft", "dropDraft"].map((f) => page.match(new RegExp("^function " + f + "\\(.*$", "m"))![0]).join("\n") + "\n" + page.match(/^function takeBack\([\s\S]*?\n  .*\}$/m)![0];
  const kept = new Map<string, string>(), said: string[] = [];
  const store = { setItem: (k: string, v: string) => kept.set(k, v), getItem: (k: string) => kept.get(k) ?? null, removeItem: (k: string) => kept.delete(k) };
  const on = (CODE: string, BUILD = "v1", role = "team") => new Function("localStorage", "CODE", "BUILD", "role", "toast", "setTimeout", src + "; return { keepDraft, keptDraft, dropDraft, takeBack };")(store, CODE, BUILD, role, (t: string) => said.push(t), (f: () => void) => f());
  const chosen = { sel: [{ id: "secure", opt: "build" }], pm: 1, agreed: "ceo", promise: { owner: 3, kind: "decision", target: 0 }, due: null };
  on("AAA").keepDraft("team-1/2", chosen);
  const after = (p: ReturnType<typeof on>, key: string) => { const u: Record<string, unknown> = { sel: [] }; p.takeBack(u, key); return u; };
  assertEquals(after(on("AAA"), "team-1/2"), { ...chosen, keptKey: "team-1/2" });
  assertEquals(said, ["Your choices are back. They are not sent yet."]);
  for (const [p, key] of [[on("AAA"), "team-1/3"], [on("BBB"), "team-1/2"], [on("AAA", "v2"), "team-1/2"], [on("AAA", "v1", "facilitator"), "team-1/2"]] as const) assertEquals(after(p, key).sel, []);
  const u: Record<string, unknown> = { sel: [{ id: "monkey" }], keptKey: "team-1/2" };
  on("AAA").takeBack(u, "team-1/2"); // taken back once: a card unticked afterwards stays unticked
  assertEquals(u.sel, [{ id: "monkey" }]);
  on("AAA").dropDraft(); assertEquals(kept.size, 0);
  on("F", "v1", "facilitator").keepDraft("team-1/2", chosen); assertEquals(kept.size, 0); // a facilitator looking at a team keeps nothing
  store.setItem("sixmoves.draft", "{broken"); assertEquals(after(on("AAA"), "team-1/2").sel, []);
});

// On 28 December 2026 a class test on the live server lost 22 of 24 teams this way: the answer to a
// save has the fields as the device sent them, and the database keeps them in its own order.
Deno.test("a team can save again straight away, from the server's answer, and still cannot change a round", async () => {
  const t = await started(), put = (data: unknown, base: number) => t.send("PUT", "/api/doc/team/north", { data, base }, N);
  await t.lock(N, "north");
  const locked = t.docs.rows.get("team:north")!;
  const sent = await put({ ...(locked.data as any), turns: [TRACED[0]] }, locked.version);
  assertEquals(sent.status, 200);
  const noted = structuredClone(sent.json.data);
  noted.turns[0].reflection = { note: "The CEO spoke last." };
  const again = await put(noted, sent.json.version);
  assertEquals([again.status, again.json.error], [200, undefined]);
  const changed = structuredClone(again.json.data);
  changed.turns[0].promise.owner = 2;
  const refused = await put(changed, again.json.version);
  assertEquals([refused.status, refused.json.error], [422, "A submitted round cannot be changed."]);
});
