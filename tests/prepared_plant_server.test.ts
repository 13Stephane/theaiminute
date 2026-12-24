// The Prepared Plant game server (supabase/functions/prepared-plant/handler.ts)
// on in-memory tables. The strongest check: the 40 golden games, played
// through the HTTP endpoints as a facilitator and six teams would play them,
// end exactly as engine.py played them. Along the way, every view any team or
// the wall receives is checked for what it must never carry.

import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { STEPS } from "../supabase/functions/prepared-plant/engine.ts";
import { leadFor } from "../supabase/functions/prepared-plant/game.ts";
import { roomCode, RULES, teamCode } from "../supabase/functions/prepared-plant/handler.ts";
import { cardsOf, GOLDEN, liveScripts, PEPPER, playGolden, type Script, setup, SIZE, tableAll } from "./prepared_plant_play.ts";

const near = (a: number, b: number, what: string) => assert(Math.abs(a - b) <= 1e-6 + 1e-12, `${what}: ${a} vs ${b}`);

type Expected = {
  landed: Record<string, number>;
  events: string[];
  teams: { tokens: number; charge: number; log: string[][]; served: Record<string, string> }[];
  results: { value: number; ok: boolean }[];
};
type WorldTeam = { tokens: number; charge: number; log: string[][]; ready_at_landing: Record<string, string> };

GOLDEN.games.forEach((game: { seed: number; scripts: Script[]; expected: Expected }, g: number) => {
  Deno.test(`golden game ${g} played through the endpoints ends as engine.py ended it${g < 5 ? ", and no view leaks" : ""}`, async () => {
    const { final, send, room } = await playGolden(game, { checkViews: g < 5 });
    const exp = game.expected;
    assertEquals(JSON.stringify(final.world.landed), JSON.stringify(exp.landed));
    assertEquals(final.events, exp.events);
    final.world.teams.forEach((t: WorldTeam, i: number) => {
      near(t.tokens, exp.teams[i].tokens, `team ${i} tokens`);
      near(t.charge, exp.teams[i].charge, `team ${i} charge`);
      assertEquals(t.log, exp.teams[i].log, `team ${i} log`);
      assertEquals(JSON.stringify(t.ready_at_landing), JSON.stringify(exp.teams[i].served), `team ${i} served`);
    });
    final.results.forEach((x: { value: number; ok: boolean }, i: number) => {
      near(x.value, exp.results[i].value, `result ${i}`);
      assertEquals(x.ok, exp.results[i].ok);
    });
    // the console replays every round from seed + submissions and gets the stored state
    for (const r of [1, 2, 3]) {
      const rp = await send("POST", "/api/console/replay", { room, round: r });
      assertEquals(rp.json.same, true, `round ${r} replay`);
    }
  });
});

Deno.test("health, CORS, codes and origins", async () => {
  const { send } = setup();
  const h = await send("GET", "/api/health", undefined, { code: "" });
  assertEquals(h.status, 200);
  assertEquals(h.json.ok, true);
  assertEquals(h.json.steps, 12);
  assertEquals((await send("OPTIONS", "/api/state")).status, 204);
  assertEquals((await send("GET", "/api/state?room=x", undefined, { origin: "https://evil.example" })).status, 403);
  assertEquals((await send("GET", "/api/state", undefined, { code: "WRONG1" })).status, 401);
  assertEquals((await send("GET", "/api/rooms", undefined, { code: "" })).status, 401);
});

async function smallRoom() {
  const { db, send } = setup();
  const c = await send("POST", "/api/room/create", {
    id: "room-s", seed: 77, teams: [
      { id: "north", name: "North", company: "Halvoy", size: 4 },
      { id: "south", name: "South", company: "Nodula", size: 3 },
    ],
  });
  const code = c.json.codes.room, tc = c.json.codes.teams;
  return { db, send, room: "room-s", code, north: { code, team: tc.north }, south: { code, team: tc.south } };
}

Deno.test("codes: derived from the room's salt, case and dashes do not matter, a team code from another room does not work", async () => {
  const { db, send, code, north } = await smallRoom();
  const salt = (db.tables.rooms[0].salt as string);
  assertEquals(code, await roomCode(PEPPER, salt));
  assertEquals(north.team, await teamCode(PEPPER, salt, "north"));
  assertEquals((await send("GET", "/api/state", undefined, { code: code.toLowerCase().replace(/(...)/, "$1-"), team: north.team })).json.role, "team");
  assertEquals((await send("GET", "/api/state", undefined, { code })).json.role, "wall");
  assertEquals((await send("GET", "/api/state", undefined, { code, team: "ZZZZZZ" })).status, 401);
  const c2 = await send("POST", "/api/room/create", { id: "room-2", teams: [{ id: "north", name: "N", company: "Halvoy", size: 4 }] });
  assertEquals((await send("GET", "/api/state", undefined, { code, team: c2.json.codes.teams.north })).status, 401);
  assert(!JSON.stringify(db.tables).includes(code), "a room code is stored");
});

Deno.test("setup: companies unique, pathways from the company, the room opens only once every team has sealed", async () => {
  const { send, room, north, south } = await smallRoom();
  assertEquals((await send("POST", "/api/room/create", { teams: [{ id: "a", company: "Halvoy", size: 4 }, { id: "b", company: "Halvoy", size: 4 }] })).status, 400);
  assertEquals((await send("POST", "/api/team/seal", { path: "P9", stance: "IP" }, north)).status, 400);
  assertEquals((await send("POST", "/api/team/seal", { path: "P3", stance: "XX" }, north)).status, 400);
  assertEquals((await send("POST", "/api/team/seal", { path: "P3", stance: "IP" }, north)).status, 200);
  assertEquals((await send("POST", "/api/round/open", { room })).status, 409);
  assertEquals((await send("POST", "/api/team/seal", { path: "P2", stance: "DIS" }, south)).status, 200);
  assertEquals((await send("POST", "/api/round/open", { room }, north)).status, 403);
  assertEquals((await send("POST", "/api/round/open", { room })).status, 200);
  assertEquals((await send("POST", "/api/team/seal", { path: "P2", stance: "IP" }, north)).status, 409);
});

Deno.test("a round: the lead sends, seat estimates during Plan, team estimate and taps at lock, then the dice", async () => {
  const { db, send, room, north, south, code } = await smallRoom();
  await send("POST", "/api/team/seal", { path: "P3", stance: "VCH" }, north);
  await send("POST", "/api/team/seal", { path: "P2", stance: "IP" }, south);
  await send("POST", "/api/round/open", { room });
  const card = [{ seat: "ops", card: "Build", target: "S" }];
  assertEquals((await send("POST", "/api/round/submit", { round: 1, seat: "ops", cards: card }, north)).status, 403); // not the lead
  assertEquals((await send("POST", "/api/round/submit", { round: 1, seat: "tech", cards: card }, { code })).status, 403); // the wall
  assertEquals((await send("POST", "/api/round/submit", { round: 2, seat: "tech", cards: card }, north)).status, 409);
  assertEquals((await send("POST", "/api/round/submit", { round: 1, seat: "tech", cards: [...card, { seat: "ops", card: "Build", target: "A" }] }, north)).status, 400);
  assertEquals((await send("POST", "/api/round/submit", { round: 1, seat: "tech", cards: [{ seat: "finance", card: "Test" }] }, south)).status, 400); // no Finance seat
  assertEquals((await send("POST", "/api/round/submit", { round: 1, seat: "tech", cards: [{ seat: "tech", card: "Build", target: "S" }] }, north)).status, 400); // Build is Operations'
  assertEquals((await send("POST", "/api/round/submit", { round: 1, seat: "tech", cards: card }, north)).status, 400); // not tabled yet
  assertEquals((await send("POST", "/api/round/table", { round: 1, seat: "tech", cards: ["Build"] }, north)).status, 400); // not tech's to table
  assertEquals((await send("POST", "/api/round/table", { round: 1, seat: "ops", cards: ["Build"] }, north)).status, 200);
  assertEquals((await send("POST", "/api/round/submit", { round: 1, seat: "tech", cards: card }, north)).status, 200);
  assertEquals((await send("POST", "/api/round/estimate", { round: 1, seat: "ops", value: 40 }, north)).status, 200);
  assertEquals((await send("POST", "/api/round/estimate", { round: 1, seat: "ops", value: 140 }, north)).status, 400);
  assertEquals((await send("POST", "/api/round/estimate", { round: 1, seat: "tech", value: 50, kind: "team" }, north)).status, 409); // not yet locked
  assertEquals((await send("POST", "/api/round/taps", { round: 1, seat: "ops", said: true, asked: true, agree: false }, north)).status, 409);
  assertEquals((await send("POST", "/api/round/lock", { room, round: 1 })).status, 200);
  assertEquals((await send("POST", "/api/round/submit", { round: 1, seat: "tech", cards: [] }, north)).status, 409);
  assertEquals((await send("POST", "/api/round/estimate", { round: 1, seat: "ops", value: 45 }, north)).status, 409); // seat estimates are before acting
  assertEquals((await send("POST", "/api/round/estimate", { round: 1, seat: "ops", value: 50, kind: "team" }, north)).status, 403); // the lead only
  assertEquals((await send("POST", "/api/round/estimate", { round: 1, seat: "tech", value: 50, kind: "team", facts: ["f1"] }, north)).status, 200);
  assertEquals((await send("POST", "/api/round/taps", { round: 1, seat: "ops", said: true, asked: true, agree: false }, north)).status, 200);
  // the facilitator can still send for a team that dropped, before the first step
  assertEquals((await send("POST", "/api/round/submit", { room, team: "south", round: 1, cards: [{ seat: "tech", card: "Test" }] })).status, 200);
  assertEquals((await send("POST", "/api/console/roll", { room, expect: "1.0" })).status, 409); // the next step is events
  assertEquals((await send("POST", "/api/console/step", { room, expect: "1.1" })).status, 409); // stale
  for (let k = 0; k < STEPS.indexOf("shocks"); k++) assertEquals((await send("POST", "/api/console/step", { room, expect: `1.${k}` })).status, 200);
  const roll = await send("POST", "/api/console/roll", { room, expect: "1.8" });
  assertEquals(roll.status, 200);
  assertEquals(Object.keys(roll.json.dice).length, 6);
  assertEquals((await send("POST", "/api/round/taps", { round: 1, seat: "tech", said: true, asked: true, agree: true }, north)).status, 409); // after the dice
  const ns = (await send("GET", "/api/state", undefined, north)).json;
  assertEquals(ns.me.state.comp.S, "own");
  // a phone that names no seat gets the team's estimate only
  assertEquals(ns.me.estimates.map((e: { seat: string }) => e.seat), ["team"]);
  assertEquals(ns.me.taps, []);
  assertEquals(db.tables.submissions.find((s) => s.team_id === "south")!.by, "facilitator");
});

Deno.test("memos: a seat's memo shows to its own team during Plan only, never to another team or the wall", async () => {
  const { db, send, room, north, south, code } = await smallRoom();
  await send("POST", "/api/team/seal", { path: "P3", stance: "VCH" }, north);
  await send("POST", "/api/team/seal", { path: "P2", stance: "IP" }, south);
  await send("POST", "/api/round/open", { room });
  await db.upsert("memo_deals", { room_id: room, team_id: "north", round: 1, seat: "tech", memo_key: "k", text: "NORTH-SECRET", facts: [] });
  assert(JSON.stringify((await send("GET", "/api/state?seat=tech", undefined, north)).json).includes("NORTH-SECRET"));
  assertFalse(JSON.stringify((await send("GET", "/api/state?seat=ops", undefined, north)).json).includes("NORTH-SECRET"));
  assertFalse(JSON.stringify((await send("GET", "/api/state", undefined, south)).json).includes("NORTH-SECRET"));
  assertFalse(JSON.stringify((await send("GET", "/api/state", undefined, { code })).json).includes("NORTH-SECRET"));
  await send("POST", "/api/round/lock", { room, round: 1 });
  assertFalse(JSON.stringify((await send("GET", "/api/state?seat=tech", undefined, north)).json).includes("NORTH-SECRET"));
});

Deno.test("slips: a Test's band goes out at the end of the round, to the team that tested", async () => {
  const { send, room, north, south } = await smallRoom();
  await send("POST", "/api/team/seal", { path: "P3", stance: "VCH" }, north);
  await send("POST", "/api/team/seal", { path: "P2", stance: "IP" }, south);
  await send("POST", "/api/round/open", { room });
  await send("POST", "/api/round/table", { round: 1, seat: "tech", cards: ["Test"] }, north);
  await send("POST", "/api/round/submit", { round: 1, seat: "tech", cards: [{ seat: "tech", card: "Test" }] }, north);
  await send("POST", "/api/round/lock", { room, round: 1 });
  for (let k = 0; k < STEPS.length; k++) {
    await send("POST", "/api/console/step", { room, expect: `1.${k}` });
    const slip = (await send("GET", "/api/state", undefined, north)).json.me.slips;
    if (k < STEPS.length - 1) assertEquals(slip, null, `slip out after step ${STEPS[k]}`);
  }
  const me = (await send("GET", "/api/state", undefined, north)).json.me;
  assertEquals(Object.keys(me.slips.test), ["nitrogen"]);
  assert(["early", "late"].includes(me.slips.test.nitrogen));
  assertEquals((await send("GET", "/api/state", undefined, south)).json.me.slips.test, null);
});

Deno.test("override and rewind: corrections are replayed, a rewound round resolves to the same state", async () => {
  const game = GOLDEN.games[3];
  const { send, room } = await playGoldenUpTo(game, 2);
  // round 2 is locked; apply five steps, correct a team, rewind, apply again
  for (let k = 0; k < 5; k++) await send("POST", "/api/console/step", { room, expect: `2.${k}` });
  const before = (await send("GET", "/api/state?room=" + room)).json.world.teams[1].tokens;
  const o = await send("POST", "/api/console/override", { room, team: "t1", tokens: 2, reason: "Tabled the wrong card" });
  assertEquals(o.status, 200);
  assertEquals(o.json.override.after, 5);
  assertEquals((await send("GET", "/api/state?room=" + room)).json.world.teams[1].tokens, before + 2);
  assertEquals((await send("POST", "/api/console/replay", { room, round: 2 })).json.same, true);
  const rw = await send("POST", "/api/console/replay", { room, round: 2, rewind: true });
  assertEquals(rw.status, 200);
  for (let k = 0; k < 5; k++) assertEquals((await send("POST", "/api/console/step", { room, expect: `2.${k}` })).status, 200);
  assertEquals((await send("GET", "/api/state?room=" + room)).json.world.teams[1].tokens, before + 2);
  assertEquals((await send("POST", "/api/console/replay", { room, round: 2 })).json.same, true);
  assertEquals((await send("POST", "/api/console/override", { room, team: "t1", tokens: 2, reason: "" })).status, 400);
});

// A golden game played through round `upto` - 1 and locked at round `upto`.
async function playGoldenUpTo(game: { seed: number; scripts: Script[] }, upto: number) {
  const { send } = setup();
  const live = liveScripts(game);
  const teams = game.scripts.map((s, i) => ({ id: `t${i}`, name: s.company, company: s.company, size: SIZE(i) }));
  const c = await send("POST", "/api/room/create", { id: "room-u", seed: game.seed, teams });
  const room = c.json.room, code = c.json.codes.room, tcode = c.json.codes.teams;
  for (const [i, s] of game.scripts.entries()) await send("POST", "/api/team/seal", { path: s.path, stance: s.stance }, { code, team: tcode[`t${i}`] });
  for (let r = 1; r <= upto; r++) {
    await send("POST", "/api/round/open", { room });
    for (const [i, s] of game.scripts.entries()) {
      const lead = leadFor(SIZE(i), r);
      await tableAll(send, live[i].acts[r], SIZE(i), r, { code, team: tcode[`t${i}`] });
      await send("POST", "/api/round/submit", {
        round: r, seat: lead, cards: cardsOf(live[i].acts[r], SIZE(i)), plant_state: live[i].plant[r] ?? "idle",
        foreign: s.accept_foreign, us: s.accept_us, allies: (live[i].allies[r] ?? []).map((j) => `t${j}`),
      }, { code, team: tcode[`t${i}`] });
    }
    await send("POST", "/api/round/lock", { room, round: r });
    if (r < upto) for (let k = 0; k < STEPS.length; k++) await send("POST", "/api/console/step", { room, expect: `${r}.${k}` });
  }
  return { send, room };
}

Deno.test("wall sentences: a market start is counted, not named; the event names only companies in the room", async () => {
  const { send, room, north, south, code } = await smallRoom();
  await send("POST", "/api/team/seal", { path: "P3", stance: "VCH" }, north);
  await send("POST", "/api/team/seal", { path: "P2", stance: "IP" }, south);
  await send("POST", "/api/round/open", { room });
  // both teams start the same market, North also builds a plant
  await send("POST", "/api/round/table", { round: 1, seat: "market", cards: ["Market"] }, north);
  await send("POST", "/api/round/table", { round: 1, seat: "ops", cards: ["Build"] }, north);
  await send("POST", "/api/round/table", { round: 1, seat: "market", cards: ["Market"] }, south);
  assertEquals((await send("POST", "/api/round/submit", { round: 1, seat: "tech", cards: [{ seat: "market", card: "Market", target: "water" }, { seat: "ops", card: "Build", target: "S" }] }, north)).status, 200);
  assertEquals((await send("POST", "/api/round/submit", { round: 1, seat: "tech", cards: [{ seat: "market", card: "Market", target: "water" }] }, south)).status, 200);
  await send("POST", "/api/round/lock", { room, round: 1 });
  for (let k = 0; k < STEPS.length; k++) await send("POST", "/api/console/step", { room, expect: `1.${k}` });
  const wall = (await send("GET", "/api/state", undefined, { code })).json;
  assert(wall.moves.includes("Two teams start a water market"), JSON.stringify(wall.moves));
  assert(wall.moves.includes("North builds a plant"), JSON.stringify(wall.moves));
  assertFalse(wall.moves.some((m: string) => m.includes("South")), "a market start names its team");
  const ev = wall.event.text as string;
  for (const co of ["Kaldvik", "Aldersund", "Fjordmark"]) assertFalse(ev.includes(co), `event text names ${co}, not in the room`);
  const con = (await send("GET", "/api/state?room=" + room)).json;
  assert(con.flags.some((f: string) => f.includes("both tried to open the water market")), JSON.stringify(con.flags));

  // North plays Market again: the water market is made, and its pool grows for every team that serves water
  assertEquals((await send("POST", "/api/round/open", { room })).status, 200);
  const water = (s: { needs: { id: string; pool: number; grown: boolean }[] }) => s.needs.find((n) => n.id === "water")!;
  const w1 = water((await send("GET", "/api/state", undefined, { code })).json);
  // sized from the rules in force, never from a literal
  const D = RULES.needs.water.D, grownD = D * (1 + RULES.params.mm_pool_growth);
  assertEquals([w1.pool, w1.grown], [D, false]);
  await send("POST", "/api/round/table", { round: 2, seat: "market", cards: ["Market"] }, north);
  assertEquals((await send("POST", "/api/round/submit", { round: 2, seat: leadFor(4, 2), cards: [{ seat: "market", card: "Market", target: "water" }] }, north)).status, 200);
  await send("POST", "/api/round/lock", { room, round: 2 });
  for (let k = 0; k < STEPS.length; k++) await send("POST", "/api/console/step", { room, expect: `2.${k}` });
  const wall2 = (await send("GET", "/api/state", undefined, { code })).json;
  assert(wall2.moves.includes(`North makes the water market. Its pool grows from ${D} to ${grownD}`), JSON.stringify(wall2.moves));
  assertEquals([water(wall2).pool, water(wall2).grown], [grownD, true]);
});

Deno.test("the hand: every card, with its owner seat and the reason it is off", async () => {
  const { send, room, north, south } = await smallRoom();
  await send("POST", "/api/team/seal", { path: "P3", stance: "DIS" }, north);
  await send("POST", "/api/team/seal", { path: "P2", stance: "IP" }, south);
  await send("POST", "/api/round/open", { room });
  const n = (await send("GET", "/api/state", undefined, north)).json.me.hand as { id: string; owner: string; off: string | null }[];
  assertEquals(n.map((c) => c.id), ["Build", "Rent", "Test", "Scout", "Bid", "Ally", "Market", "Ready", "Retire", "Raise", "Pivot"]);
  const by = Object.fromEntries(n.map((c) => [c.id, c]));
  assertEquals(by.Ally.off, "Not open to Disruption");
  assertEquals(by.Raise.off, "Spin-outs only");
  assertEquals(by.Retire.off, null);
  assertEquals(by.Retire.owner, "finance");
  const s = (await send("GET", "/api/state", undefined, south)).json.me.hand as { id: string; owner: string; off: string | null }[];
  assertEquals(s.find((c) => c.id === "Raise")!.owner, "market"); // a 3-player team: Market and policy holds Finance's cards
  assertEquals(s.find((c) => c.id === "Retire")!.off, "Incumbents only");
});

Deno.test("a two-team room plays three rounds, the reckoning and the debrief", async () => {
  const { send, room, north, south } = await smallRoom();
  await send("POST", "/api/team/seal", { path: "P3", stance: "VCH" }, north);
  await send("POST", "/api/team/seal", { path: "P3", stance: "IP" }, south);
  for (const r of [1, 2, 3]) {
    assertEquals((await send("POST", "/api/round/open", { room })).status, 200);
    if (r === 1) {
      assertEquals((await send("POST", "/api/round/table", { round: 1, seat: "ops", cards: ["Build"] }, north)).status, 200);
      const sub = { round: 1, seat: leadFor(4, 1), cards: [{ seat: "ops", card: "Build", target: "S" }], plant_state: "idle", foreign: false, us: false, allies: [] };
      assertEquals((await send("POST", "/api/round/submit", sub, north)).status, 200);
    }
    assertEquals((await send("POST", "/api/round/lock", { room, round: r })).status, 200);
    for (const [k, name] of STEPS.entries()) {
      const res = await send("POST", name === "shocks" ? "/api/console/roll" : "/api/console/step", { room, expect: `${r}.${k}` });
      assertEquals(res.status, 200, JSON.stringify(res.json));
    }
    assertEquals((await send("GET", "/api/state", undefined, { code: north.code })).status, 200, "the wall");
  }
  assertEquals((await send("POST", "/api/console/step", { room, expect: "3.12" })).json.step, "reckoning");
  const final = (await send("GET", "/api/state?room=" + room)).json;
  assertEquals(final.results.length, 2);
  const d = await send("GET", `/api/debrief?room=${room}&runs=50`);
  assertEquals(d.status, 200, JSON.stringify(d.json));
  assertEquals(d.json.quality.length, 2);
  assertEquals(d.json.taps.map((t: { rounds: unknown[] }) => t.rounds.length), [3, 3]);
});

Deno.test("privacy: a phone gets its own seat's estimate and taps, never a teammate's", async () => {
  const { db, send, room, north } = await smallRoom();
  await send("POST", "/api/team/seal", { path: "P3", stance: "IP" }, north);
  await db.update("teams", { room_id: room, id: "south" }, { path: "P2", stance: "DIS", sealed_at: "x" });
  await send("POST", "/api/round/open", { room });
  const seats = ["tech", "ops", "market", "finance"];
  for (const [k, seat] of seats.entries()) assertEquals((await send("POST", "/api/round/estimate", { round: 1, seat, value: 11 + k }, north)).status, 200);
  await send("POST", "/api/round/lock", { room, round: 1 });
  for (const seat of seats) assertEquals((await send("POST", "/api/round/taps", { round: 1, seat, said: true, asked: false, agree: seat === "ops" }, north)).status, 200);
  for (const [k, seat] of seats.entries()) {
    const me = (await send("GET", "/api/state?seat=" + seat, undefined, north)).json.me;
    assertEquals(me.estimates.map((e: { seat: string; value: number }) => [e.seat, e.value]), [[seat, 11 + k]]);
    assertEquals(me.taps.map((t: { seat: string }) => t.seat), [seat]);
  }
  for (const q of ["", "?seat=", "?seat=team", "?seat=all"]) {
    const me = (await send("GET", "/api/state" + q, undefined, north)).json.me;
    assertEquals([me.estimates.length, me.taps.length], [0, 0], q);
  }
  assertEquals((await send("GET", "/api/state?room=" + room)).json.taps.length, 4, "the facilitator still sees them");
});

Deno.test("deletion: one seat's entries go, the table's moves and result stay", async () => {
  const { db, send, room, code, tcode } = await playGolden(GOLDEN.games[0]);
  for (const r of [1, 2, 3]) {
    for (const seat of ["tech", "ops"]) {
      await db.upsert("estimates", { room_id: room, team_id: "t0", round: r, seat, value: 40, facts: [], at: "x" });
      await db.upsert("decision_taps", { room_id: room, team_id: "t0", round: r, seat, said: true, asked: true, agree: false, at: "x" });
    }
    await db.upsert("estimates", { room_id: room, team_id: "t0", round: r, seat: "team", value: 50, facts: [], at: "x" });
  }
  const before = structuredClone(db.tables), results = (await send("GET", "/api/state?room=" + room)).json.results;
  const body = { room, team: "t0", seat: "ops" };
  assertEquals((await send("POST", "/api/console/delete-seat", body, { code, team: tcode.t0 })).status, 403);
  assertEquals((await send("POST", "/api/console/delete-seat", { ...body, seat: "team" })).status, 400);
  assertEquals((await send("POST", "/api/console/delete-seat", { ...body, team: "nope" })).status, 404);
  assertEquals(db.tables, before, "a refused delete changes nothing");
  assertEquals((await send("POST", "/api/console/delete-seat", body)).status, 200);
  for (const t of ["estimates", "decision_taps", "tabled", "seats"]) {
    assertEquals(db.tables[t], before[t].filter((x) => !(x.team_id === "t0" && x.seat === "ops")), t);
    assert(db.tables[t].length < before[t].length, t);
  }
  for (const t of ["rooms", "teams", "rounds", "submissions", "memo_deals"]) assertEquals(db.tables[t], before[t], t);
  assertEquals((await send("GET", "/api/state?room=" + room)).json.results, results);
  const d = (await send("GET", `/api/debrief?room=${room}&runs=5`)).json;
  assertEquals(d.calibration[0].rounds[0].seats.find((x: { seat: string }) => x.seat === "ops").value, null);
  assertEquals(d.taps[0].rounds[0].of, 1);
});

Deno.test("deletion: a room goes with everything in it, and no other room does", async () => {
  const { db, send, code, north, room } = await smallRoom();
  await send("POST", "/api/room/create", { id: "keep", seed: 1, teams: [{ id: "a", company: "Halvoy", size: 4 }] });
  await send("POST", "/api/room/join", { seat: "tech", device: "d" }, north);
  assertEquals((await send("POST", "/api/console/delete-room", { room, confirm: room }, north)).status, 403);
  assertEquals((await send("POST", "/api/console/delete-room", { room })).status, 400);
  assertEquals((await send("POST", "/api/console/delete-room", { room, confirm: "keep" })).status, 400);
  assertEquals(db.tables.rooms.length, 2);
  assertEquals((await send("POST", "/api/console/delete-room", { room, confirm: room })).status, 200);
  assertFalse(JSON.stringify(db.tables).includes(`"${room}"`), "nothing left of the room");
  assertEquals((await send("GET", "/api/state", undefined, { code })).status, 401);
  assertEquals((await send("GET", "/api/rooms")).json.rooms.map((r: { id: string }) => r.id), ["keep"]);
  // every table of the game hangs on a room, so the database takes the same rows
  const sql = Deno.readTextFileSync(new URL("../supabase/migrations/20261127120000_prepared_plant.sql", import.meta.url));
  const tables = sql.split("create table if not exists public.prepared_plant_").slice(1);
  assertEquals(tables.length, 10);
  for (const t of tables.slice(1)) assert(t.split(");\n")[0].includes("on delete cascade"), t.slice(0, 20));
});
