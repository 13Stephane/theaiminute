// The Prepared Plant debrief (supabase/functions/prepared-plant/debrief.ts):
// odds before the dice from fresh-seed replays, calibration against the
// informed odds and the truth, the memo facts that reached the lead, and the
// three taps by lead. Played through the endpoints on golden game 0
// (Halvøy on P3, so memos are dealt every round).

import { assert, assertAlmostEquals, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { type Policy, type Rules, World } from "../supabase/functions/prepared-plant/engine.ts";
import { informedOdds, seedsFor } from "../supabase/functions/prepared-plant/debrief.ts";
import { leadFor, seatsFor } from "../supabase/functions/prepared-plant/game.ts";
import { RULES } from "../supabase/functions/prepared-plant/handler.ts";
import { Mulberry32 } from "../supabase/functions/prepared-plant/prng.ts";
import { GOLDEN, playGolden, setup, SIZE } from "./prepared_plant_play.ts";

type Q = { id: string; odds: number; won: boolean; value: number; quadrant: string };

Deno.test("debrief: facilitator only, and only after the 2040 reckoning", async () => {
  const { send } = setup();
  const c = await send("POST", "/api/room/create", { id: "d", seed: 3, teams: [{ id: "a", name: "A", company: "Halvoy", size: 4 }] });
  assertEquals((await send("GET", "/api/debrief?room=d")).status, 409);
  assertEquals((await send("GET", "/api/debrief", undefined, { code: c.json.codes.room, team: c.json.codes.teams.a })).status, 403);
  assertEquals((await send("GET", "/api/debrief", undefined, { code: c.json.codes.room })).status, 403);
});

Deno.test("seeds: fresh, many, and the same every time for a room", () => {
  const a = seedsFor(7, 1000);
  assertEquals(new Set(a).size, 1000);
  assertEquals(a, seedsFor(7, 1000));
  assertNotEquals(a[0], seedsFor(8, 1)[0]);
  assert(!a.includes(7));
});

Deno.test("informed odds: the public odds plus the hidden band plus the event, over the rounds left", () => {
  const idle: Policy = { key: "t", path: "P3", stance: "VCH", accept_foreign: false, accept_us: false, choose: () => [], scale_state: () => "idle", accept_ally: () => false };
  const w = new World([["Halvoy", idle]], RULES as Rules, new Mulberry32(1));
  const o = RULES.needs.nitrogen.odds;
  w.band.nitrogen = 1;
  w.deck = ["carbon", "gas", "window", ...w.deck.slice(3)];
  const clamp = (x: number) => Math.max(0, Math.min(6, x));
  const miss = (1 - clamp(o[0] + 1) / 6) * (1 - clamp(o[1] + 2) / 6) * (1 - clamp(o[2] + 1) / 6);
  assertAlmostEquals(informedOdds(RULES, w, ["nitrogen"], 1), 1 - miss, 1e-12);
  assertAlmostEquals(informedOdds(RULES, w, ["nitrogen"], 3), clamp(o[2] + 1) / 6, 1e-12);
  w.landed.nitrogen = 1;
  assertEquals(informedOdds(RULES, w, ["nitrogen"], 2), 1);
});

Deno.test("debrief on a played golden game: odds and the 2x2, calibration, facts that reached the lead, taps by lead", async () => {
  const game = GOLDEN.games[0];
  const { db, send, room } = await playGolden(game);
  const ids = game.scripts.map((_: unknown, i: number) => `t${i}`);

  // what the phones would have sent: seat estimates, the lead's team estimate with two facts, taps
  for (const r of [1, 2, 3]) {
    for (const [i, id] of ids.entries()) {
      for (const [k, s] of seatsFor(SIZE(i)).entries()) {
        await db.upsert("estimates", { room_id: room, team_id: id, round: r, seat: s, value: 10 * k + r, facts: [], at: "x" });
        await db.upsert("decision_taps", { room_id: room, team_id: id, round: r, seat: s, said: true, asked: k !== 1, agree: k === 0, at: "x" });
      }
    }
    const dealt = db.tables.memo_deals.filter((m) => m.team_id === "t0" && m.round === r).flatMap((m) => (m.facts as { id: string }[]).map((f) => f.id));
    await db.upsert("estimates", { room_id: room, team_id: "t0", round: r, seat: "team", value: 50, facts: dealt.slice(0, 2), at: "x" });
  }

  const d = (await send("GET", `/api/debrief?room=${room}&runs=200`)).json;
  assertEquals(d.runs, 200);

  // 1. the 2x2: won is what happened, the quadrant follows odds and outcome, and the dice matter
  const quality = d.quality as Q[];
  assertEquals(quality.map((q) => q.won), game.expected.results.map((x: { ok: boolean }) => x.ok));
  quality.forEach((q, i) => assertAlmostEquals(q.value, game.expected.results[i].value, 0.01));
  for (const q of quality) {
    assert(q.odds >= 0 && q.odds <= 1);
    assertEquals(q.quadrant, q.odds >= d.high ? (q.won ? "earned" : "unlucky") : (q.won ? "lucky" : "expected"));
  }
  assert(quality.some((q) => q.odds > 0 && q.odds < 1), "fresh seeds should change some outcomes");
  assertEquals((await send("GET", `/api/debrief?room=${room}&runs=200`)).json.quality, quality, "the same room gives the same odds");

  // 2. calibration: truth is the team's need landing by 2037; Halvøy on P3 waits on nitrogen
  const h = d.calibration[0];
  assertEquals(h.rounds[0].needs, ["nitrogen"]);
  const nl = game.expected.landed.nitrogen;
  for (const x of h.rounds) {
    assertEquals(x.truth, nl <= 3);
    assertEquals(x.seats.map((s: { value: number }) => s.value), [1, 11, 21, 31].map((v) => v + x.round - 1));
    assertEquals(x.team, 50);
    assert(x.informed >= 0 && x.informed <= 100);
  }
  assertAlmostEquals(h.brier.team, (0.5 - (nl <= 3 ? 1 : 0)) ** 2, 0.01);

  // 3. facts: two ticked of the dealt, the rest untouched with the key ones counted
  for (const x of d.facts[0].rounds) {
    assert(x.available >= 8, JSON.stringify(x));
    assertEquals(x.used, 2);
    assertEquals(x.untouched.length, x.available - 2);
    for (const f of x.untouched) assertEquals(Object.keys(f).sort(), ["key", "text"], "never whose memo it was");
    assertEquals(x.keyMissed, x.untouched.filter((f: { key: boolean }) => f.key).length);
  }
  assert(d.facts[1].rounds[0].available > 0, "Kaldvik has a memo bank");
  assertEquals(d.facts[1].rounds[0].ticked, false);

  // 4. taps by round, and so by lead: counts only, never which seat said what
  for (const t of d.taps) for (const x of t.rounds) assertEquals(Object.keys(x).sort(), ["agree", "asked", "lead", "leadName", "of", "round", "said"]);
  for (const [i, t] of d.taps.entries()) {
    for (const x of t.rounds) {
      const n = seatsFor(SIZE(i)).length;
      assertEquals(x.lead, leadFor(SIZE(i), x.round));
      assertEquals([x.of, x.said, x.asked, x.agree], [n, n, n - 1, 1]);
    }
  }
});
