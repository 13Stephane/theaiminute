// The Prepared Plant memos (supabase/functions/prepared-plant/memos.ts and
// memos/Halvoy.json): every state finds a memo, the variant follows the hidden
// state, the bracketed sentences follow the room, slots are filled, and the
// dealing at round open reaches the right seat of the right team only.

import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { type Policy, type Rules, World } from "../supabase/functions/prepared-plant/engine.ts";
import type { TeamRow } from "../supabase/functions/prepared-plant/game.ts";
import { handle } from "../supabase/functions/prepared-plant/handler.ts";
import { BANKS, dealTeam } from "../supabase/functions/prepared-plant/memos.ts";
import { Mulberry32 } from "../supabase/functions/prepared-plant/prng.ts";
import { MemPlantDb } from "./prepared_plant_memdb.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const RULES: Rules = JSON.parse(Deno.readTextFileSync(ROOT + "supabase/functions/prepared-plant/rules.json"));
const BANK = BANKS.Halvoy;
const CONDITIONS = ["rival_on_path", "rival_has_channel", "rival_quiet", "crowd_reached", "crowd_next", "crowd_far", "one_line", "many_lines", "event_line"];

const idle = (path: string, stance = "VCH"): Policy => ({
  key: "test", path, stance, accept_foreign: false, accept_us: false, choose: () => [], scale_state: () => "idle", accept_ally: () => false,
});
function world(specs: [string, string][], seed = 1) {
  return new World(specs.map(([co, path]) => [co, idle(path)]), RULES, new Mulberry32(seed));
}
const row = (id: string, company: string, size = 4): TeamRow => ({ room_id: "r", id, name: id, company, size, ord: 0, path: null, stance: null, sealed_at: null });
const deal = (w: World, r: number, size = 4) => dealTeam(RULES, w, 0, row("h", "Halvoy", size), r);
const seatMemo = (w: World, r: number, seat: string) => deal(w, r).find((m) => m.seat === seat)!;

// Every bank, on each pathway its Technology memos cover.
for (const [co, BANK] of Object.entries(BANKS)) for (const path of [...new Set(BANK.memos.flatMap((m) => m.paths ?? []))])
Deno.test(`memo bank ${co} on ${path}: every seat and round has a memo for every state, conditions and slots are known, house style holds`, () => {
  const want: Record<string, string[][]> = {
    tech: [["route_normal", "route_slow"], ["route_normal", "route_slow"], ["one"]],
    ops: [["one"], ["one"], ["one"]],
    market: [["band_early", "band_late"], ["band_early", "band_late"], ["landed", "not_landed"]],
    finance: [["one"], ["one"], ["one"]],
  };
  want.market[1].push("landed"); // the need landed in 2029
  assert(RULES.companies[co].nat.includes(path) && RULES.pathways[path].needs.includes(BANK.need), `${co} ${path} ${BANK.need}`);
  for (const [seat, rounds] of Object.entries(want)) {
    rounds.forEach((vs, k) => {
      const got = BANK.memos.filter((m) => m.seat === seat && m.round === k + 1 && (!m.paths || m.paths.includes(path))).map((m) => m.variant).sort();
      assertEquals(got, [...vs].sort(), `${seat} round ${k + 1}`);
    });
  }
  assertEquals(Object.keys(BANK.event_lines).sort(), [...RULES.events].sort());
  for (const m of BANK.memos) {
    for (const p of m.text) if (typeof p !== "string") assert(CONDITIONS.includes(p.if), `${m.seat}.${m.round}: unknown condition ${p.if}`);
    for (const f of m.facts) if (f.if) assert(CONDITIONS.includes(f.if), `${m.seat}.${m.round}: unknown condition ${f.if}`);
    const all = JSON.stringify(m);
    assertFalse(all.includes("—"), `${m.seat}.${m.round}.${m.variant} has an em dash`);
    for (const s of all.match(/\[[A-Z_ ]+\]/g) ?? []) assert(["[EVENT LINE]", "[CROP_PLANTS]", "[CROP_GAP]", "[CROP_THRESHOLD]"].includes(s), s);
    assertEquals(m.facts.filter((f) => f.key).length, 1, `${m.seat}.${m.round}.${m.variant}: one key fact`);
  }
});

Deno.test("dealing: Technology's variant follows the approval route, and a Test settles it by 2033", () => {
  const w = world([["Halvoy", "P3"], ["Kaldvik", "P7"]]);
  const t = w.teams[0];
  t.route_slow = false;
  assertEquals(seatMemo(w, 1, "tech").memo_key, "Halvoy.tech.1.route_normal");
  t.route_slow = true;
  assertEquals(seatMemo(w, 1, "tech").memo_key, "Halvoy.tech.1.route_slow");
  assert(seatMemo(w, 1, "tech").text.includes("assume we lose a round"));
  assertEquals(seatMemo(w, 2, "tech").memo_key, "Halvoy.tech.2.route_slow");
  t.tested = true;
  assertEquals(seatMemo(w, 2, "tech").memo_key, "Halvoy.tech.2.route_normal");
  assertEquals(seatMemo(w, 3, "tech").memo_key, "Halvoy.tech.3.one");
});

Deno.test("dealing: Market and policy's variant follows the hidden band, then whether nitrogen landed", () => {
  const w = world([["Halvoy", "P3"], ["Kaldvik", "P7"]]);
  w.band.nitrogen = 1;
  assertEquals(seatMemo(w, 1, "market").memo_key, "Halvoy.market.1.band_early");
  assert(seatMemo(w, 1, "market").text.includes("probably coming"));
  w.band.nitrogen = -1;
  assertEquals(seatMemo(w, 2, "market").memo_key, "Halvoy.market.2.band_late");
  assertEquals(seatMemo(w, 3, "market").memo_key, "Halvoy.market.3.not_landed");
  w.landed.nitrogen = 2;
  assertEquals(seatMemo(w, 3, "market").memo_key, "Halvoy.market.3.landed");
});

Deno.test("dealing: the Copenhagen sentences appear only with a rival on nitrogen, and in 2033 follow what the rival did", () => {
  const alone = world([["Halvoy", "P3"], ["Grundstof", "P9"]]);
  for (const [r, s] of [[1, "market"], [2, "market"], [2, "tech"]] as const) assertFalse(seatMemo(alone, r, s).text.includes("Copenhagen"), `${s} ${r}`);
  assertFalse(seatMemo(alone, 1, "market").facts.some((f) => f.id === "market.rival"));
  // the Technology 2029 memo names the spin-out as a licensor, whoever is in the room
  assert(seatMemo(alone, 1, "tech").text.includes("Copenhagen"));

  const rival = world([["Halvoy", "P3"], ["Nodula", "P3"]]);
  assert(seatMemo(rival, 1, "market").text.includes("(She"));
  assert(seatMemo(rival, 2, "tech").text.includes("Copenhagen spin-out"));
  assert(seatMemo(rival, 2, "market").text.includes("has gone quiet"));
  rival.teams[1].comp.C = "ally";
  const m = seatMemo(rival, 2, "market");
  assert(m.text.includes("has a channel partner now"));
  assertFalse(m.text.includes("gone quiet"));
  assertEquals(m.facts.filter((f) => f.id === "market.rival").length, 1);
});

Deno.test("dealing: Operations previews next round's event and counts crop-fed plants from the state", () => {
  const w = world([["Halvoy", "P3"], ["Nodula", "P2"], ["Fjordmark", "P1"], ["Grundstof", "P9"]]);
  const r1 = seatMemo(w, 1, "ops");
  assert(r1.text.endsWith(BANK.event_lines[w.deck[1]]), r1.text);
  assert(r1.facts.some((f) => f.id === "ops.event" && f.text === BANK.event_lines[w.deck[1]]));
  assertFalse(seatMemo(w, 3, "ops").text.includes(BANK.event_lines[w.deck[3]]), "2037 previews a round that never comes");

  // three crop-fed plants running: one more and everyone pays
  for (const i of [0, 1, 2]) {
    w.teams[i].comp.S = "own";
    w.teams[i].s_loc = "eu";
  }
  let o = seatMemo(w, 2, "ops");
  assert(o.text.includes("Three crop-fed plants are running"), o.text);
  assert(o.text.includes("One more and the sugar price goes up"));
  assertFalse(o.text.includes("["), o.text);
  assert(o.facts.some((f) => f.text === "Three crop-fed plants in the region; at 4, each pays about one token a round more"));
  w.teams[0].comp.S = null;
  w.teams[0].s_loc = null;
  o = seatMemo(w, 2, "ops");
  assert(o.text.includes("Two crop-fed plants") && o.text.includes("Two more and the sugar price"), o.text);
});

Deno.test("dealing: a Halvøy team off nitrogen gets Operations and Finance only; a company without a bank gets nothing", () => {
  const w = world([["Halvoy", "P2"], ["Nodula", "P3"]]);
  assertEquals(deal(w, 1).map((m) => m.seat), ["ops", "finance"]);
  const g = world([["Grundstof", "P9"]]);
  assertEquals(dealTeam(RULES, g, 0, row("g", "Grundstof"), 1), []);
});

Deno.test("dealing: a need that landed in 2029 replaces the 2033 signal", () => {
  for (const [co, path] of [["Kaldvik", "P7"], ["Kaldvik", "P8"], ["Nodula", "P3"], ["Switchyard", "P4"], ["Halvoy", "P3"]]) {
    const w = world([[co, path]]), need = BANKS[co].need;
    w.band[need] = 2;
    const key = () => dealTeam(RULES, w, 0, row("x", co), 2).find((m) => m.seat === "market")!.memo_key;
    assertEquals(key(), `${co}.market.2.band_early`);
    w.landed[need] = 1;
    assertEquals(key(), `${co}.market.2.landed`);
  }
});

Deno.test("dealing: the ELPIS four get four finished memos each round, in 300 rooms", () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 300; seed++) {
    const w = world([["Halvoy", "P3"], ["Kaldvik", seed % 2 ? "P7" : "P8"], ["Nodula", "P3"], ["Switchyard", "P4"]], seed);
    for (const r of [1, 2, 3]) {
      w.teams.forEach((t, i) => {
        const ms = dealTeam(RULES, w, i, row("t" + i, t.co), r);
        assertEquals(ms.map((m) => m.seat), ["tech", "ops", "market", "finance"], `${t.co} ${r}`);
        for (const m of ms) {
          assertFalse(/[[\]]|undefined/.test(m.text + m.facts.map((f) => f.text).join(" ")), m.memo_key);
          assertEquals(new Set(m.facts.map((f) => f.id)).size, m.facts.length, m.memo_key);
          seen.add(m.memo_key + (t.co === "Kaldvik" ? t.path : ""));
        }
      });
      w.round = r;
      w.do_round(r);
    }
  }
  for (const co of ["Halvoy", "Kaldvik", "Nodula", "Switchyard"]) {
    for (const m of BANKS[co].memos) for (const q of m.paths ?? (co === "Kaldvik" ? ["P7", "P8"] : [""])) {
      assert(seen.has(`${co}.${m.seat}.${m.round}.${m.variant}${co === "Kaldvik" ? q : ""}`), `${co}.${m.seat}.${m.round}.${m.variant} ${q} never dealt`);
    }
  }
});

// ------------------------------------------------------------------ through the endpoints

const F = "facilitator-code", ORIGIN = "https://theaiminute.blog";
function setup() {
  const db = new MemPlantDb();
  const send = async (method: string, path: string, body?: unknown, h: { code?: string; team?: string } = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json", "x-code": h.code ?? F, Origin: ORIGIN };
    if (h.team) headers["x-team"] = h.team;
    const res = await handle(
      new Request("https://x.supabase.co/functions/v1/prepared-plant" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
      { db, facilitatorCode: F, pepper: "p", allowedOrigins: ORIGIN },
    );
    return { status: res.status, json: await res.json() };
  };
  return { db, send };
}

Deno.test("round open deals the memos: the team sees its own during Plan, the merged seat reads Finance's, facts at lock, the console sees the keys", async () => {
  const { db, send } = setup();
  const c = await send("POST", "/api/room/create", {
    id: "m", seed: 9, teams: [{ id: "h", name: "North", company: "Halvoy", size: 3 }, { id: "n", name: "South", company: "Nodula", size: 4 }],
  });
  const code = c.json.codes.room, H = { code, team: c.json.codes.teams.h }, N = { code, team: c.json.codes.teams.n };
  await send("POST", "/api/team/seal", { path: "P3", stance: "VCH" }, H);
  await send("POST", "/api/team/seal", { path: "P3", stance: "IP" }, N);
  assertEquals(db.tables.memo_deals.length, 0);
  assertEquals((await send("POST", "/api/round/open", { room: "m" })).status, 200);
  for (const id of ["h", "n"]) assertEquals(db.tables.memo_deals.filter((m) => m.team_id === id).map((m) => m.seat).sort(), ["finance", "market", "ops", "tech"]);

  const at = async (seat: string) => (await send("GET", "/api/state" + (seat && "?seat=" + seat), undefined, H)).json.me;
  const seen = async (seat: string) => (await at(seat)).memos.map((m: { seat: string }) => m.seat).sort();
  assertEquals([await seen("tech"), await seen("ops"), await seen("market"), await seen("")], [["tech"], ["ops"], ["finance", "market"], []]); // each phone gets its own seat's memo
  const me = await at("market");
  assert(me.memos.every((m: { text: string }) => !m.text.includes("[")), "a slot left unfilled");
  const other = JSON.stringify((await send("GET", "/api/state", undefined, N)).json);
  for (const m of db.tables.memo_deals.filter((m) => m.team_id === "h")) assertFalse(other.includes((m.text as string).split("\n")[1].slice(0, 40)), "another team sees a Halvøy memo");
  const con = (await send("GET", "/api/state?room=m")).json;
  assertEquals(con.teamsFull.find((t: { id: string }) => t.id === "h").memos.length, 4);

  await send("POST", "/api/round/lock", { room: "m", round: 1 });
  assertEquals((await at("ops")).facts, []); // the lead alone ticks the facts
  const locked = await at("tech");
  assertEquals(locked.memos, []);
  assert(locked.facts.length >= 8, JSON.stringify(locked.facts));
  assertEquals(locked.facts.filter((f: { key?: boolean }) => f.key).length, 4);
  const ids = locked.facts.map((f: { id: string }) => f.id);
  assertEquals(new Set(ids).size, ids.length, "fact ids repeat within a round");
});

Deno.test("fixed pathways: a room can offer only the pathways where every seat has a memo; without the option nothing changes", async () => {
  const { send } = setup();
  const teams = [["h", "Halvoy"], ["k", "Kaldvik"], ["n", "Nodula"], ["s", "Switchyard"]].map(([id, company]) => ({ id, name: id, company, size: 4 }));
  const want: Record<string, string[]> = { h: ["P3"], k: ["P7", "P8"], n: ["P3"], s: ["P4"] };
  for (const fix_paths of [true, false]) {
    const c = (await send("POST", "/api/room/create", { seed: 5, fix_paths, teams })).json;
    for (const t of teams) {
      const H = { code: c.codes.room, team: c.codes.teams[t.id] };
      const st = (await send("GET", "/api/state", undefined, H)).json;
      const got = st.me.choices.pathways.map((p: { id: string }) => p.id);
      assertEquals(got, fix_paths ? want[t.id] : RULES.companies[t.company].nat, t.company);
      for (const path of RULES.companies[t.company].nat) {
        assertEquals((await send("POST", "/api/team/seal", { path, stance: "VCH" }, H)).status, got.includes(path) ? 200 : 400, `${t.company} ${path}`);
      }
      await send("POST", "/api/team/seal", { path: got[0], stance: "VCH" }, H);
    }
    // four tables: one rental line of each kind, on the wall before and after opening, and on the phone
    const lines = async () => { const x = (await send("GET", "/api/state?room=" + c.room)).json.rentals; return [x.S.slots, x.C.slots]; };
    assertEquals(await lines(), [1, 1]);
    if (!fix_paths) continue;
    assertEquals((await send("POST", "/api/round/open", { room: c.room })).status, 200);
    assertEquals(await lines(), [1, 1]);
    const nodula = (await send("GET", "/api/state?seat=ops", undefined, { code: c.codes.room, team: c.codes.teams[teams.find((t) => t.company === "Nodula")!.id] })).json;
    assertEquals(nodula.me.hand.find((h: { card: string }) => h.card === "Rent").note, "Plant slots: 1 of 1 left · Channel slots: 1 of 1 left");
    for (const t of teams) {
      for (const seat of ["tech", "ops", "market", "finance"]) {
        const st = (await send("GET", "/api/state?seat=" + seat, undefined, { code: c.codes.room, team: c.codes.teams[t.id] })).json;
        assertEquals(st.me.memos.map((m: { seat: string }) => m.seat), [seat], t.company);
      }
    }
  }
  // a bot at a fixed table keeps to the pathway too, in the replay as in its row
  for (let seed = 1; seed <= 12; seed++) {
    const c = (await send("POST", "/api/room/create", { seed, fix_paths: true, teams: teams.map((t) => ({ ...t, bot: "solid" })) })).json;
    await send("POST", "/api/round/open", { room: c.room });
    const f = (await send("GET", "/api/state?room=" + c.room)).json;
    f.teamsFull.forEach((t: { id: string; path: string }, i: number) => {
      assert(want[t.id].includes(t.path), `${t.id} ${t.path}`);
      assertEquals(f.world.teams[i].path, t.path);
    });
  }
});

Deno.test("rental lines: the memos say one line in a four-table room and three in a larger one, as the engine has it", () => {
  const four: [string, string][] = [["Halvoy", "P3"], ["Kaldvik", "P7"], ["Nodula", "P3"], ["Switchyard", "P4"]];
  const one = /\bone (rental )?line\b/, three = /\bthree (rental )?lines\b/;
  const cases: { specs: [string, string][]; lines: number[]; says: RegExp; never: RegExp }[] = [
    { specs: four, lines: [1, 1], says: one, never: three },
    { specs: [...four, ["Fjordmark", "P1"]], lines: [3, 2], says: three, never: one },
  ];
  for (const { specs, lines, says, never } of cases) {
    const w = world(specs);
    assertEquals([w.slots_S, w.slots_C], lines);
    for (const [i, co] of [[0, "Halvoy"], [2, "Nodula"], [3, "Switchyard"]] as [number, string][]) {
      const m = dealTeam(RULES, w, i, row("x", co), 1).find((x) => x.seat === "ops")!;
      const facts = m.facts.filter((f) => f.id === "ops.slots" || f.id === "ops.rent");
      assertEquals(facts.length, 1, `${co}: one fact about the lines`);
      for (const t of [m.text, facts[0].text]) {
        assert(says.test(t), `${co}: ${t}`);
        assertFalse(never.test(t), `${co}: ${t}`);
      }
    }
  }
});

Deno.test("aviation: it never lands in 2029 without an early lean, can land by 2037 whatever its lean, and no memo rules out 2033", () => {
  const { odds } = RULES.needs.aviation, band = RULES.params.band;
  assertEquals(odds, [0, 3, 4]);
  assertEquals(odds.map((o) => Math.max(0, o - band)), [0, 1, 2]);
  const w = world([["Halvoy", "P3"], ["Kaldvik", "P7"]]);
  w.band.aviation = -band;
  for (const r of [1, 2]) {
    const m = dealTeam(RULES, w, 1, row("k", "Kaldvik"), r).find((x) => x.seat === "market")!;
    assertEquals(m.memo_key, `Kaldvik.market.${r}.band_late`);
    for (const t of [m.text, ...m.facts.map((f) => f.text)]) assertFalse(/nothing moves before 2037|2037 at the earliest|not coming this round/.test(t), t);
  }
});
