// How the game ended and how each team got there (story.ts): checked on every
// golden game, so each 2040 token has a label and each story adds up.

import { assert, assertAlmostEquals, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { STEPS } from "../supabase/functions/prepared-plant/engine.ts";
import { type Bundle, replay, teamView, wallView } from "../supabase/functions/prepared-plant/game.ts";
import { debrief } from "../supabase/functions/prepared-plant/debrief.ts";
import { finalOf, storyOf } from "../supabase/functions/prepared-plant/story.ts";
import { RULES } from "../supabase/functions/prepared-plant/handler.ts";
import { GOLDEN, playGolden } from "./prepared_plant_play.ts";

// deno-lint-ignore no-explicit-any
const bundle = (t: any): Bundle => ({ room: t.rooms[0], teams: t.teams, seats: t.seats, rounds: t.rounds, submissions: t.submissions, estimates: t.estimates, taps: t.decision_taps, memos: t.memo_deals, tabled: t.tabled, log: t.events_log }) as Bundle;

Deno.test("golden games: the 2040 result adds up, says why, and the wall names each team with its own result", async () => {
  const reasons = new Set<string>();
  for (const game of GOLDEN.games) {
    const { db } = await playGolden(game), b = bundle(db.tables);
    const before = replay(RULES, b, { round: 3, applied: STEPS.length, reckoned: false }, false).world!;
    const end = replay(RULES, b, { round: 3, applied: STEPS.length, reckoned: true }, false).world!;
    end.teams.forEach((t, i) => {
      const f = finalOf(RULES, end, i), at = `seed ${game.seed}, team ${i}`;
      assertEquals(f.ok, game.expected.results[i].ok, at);
      assertAlmostEquals(f.value, game.expected.results[i].value, 0.01, at);
      assertAlmostEquals(before.teams[i].tokens + f.lines.reduce((s, x) => s + x.tokens, 0) - f.start, f.value, 0.06, at);
      for (const l of f.lines) assertFalse(/^[a-z_]+(:|$)/.test(l.label), `${at}: unexplained ${l.label}`);
      reasons.add(f.ok ? "ok" : f.reason.includes("short of") ? "short" : f.reason.startsWith("No need") ? "neither" : f.reason.startsWith("Created") ? "unpaid" : "failed");

      assertFalse(/\bit\b|^Was|^Created/.test(f.toYou), f.toYou);

      const s = storyOf(RULES, b, end, i);
      s.rounds.forEach((x, k) => {
        const start = k ? s.rounds[k - 1].end : t.start;
        assertAlmostEquals(start - x.spent + x.earned, x.end, 0.06, `${at}, round ${k + 1}`);
        assertEquals(x.happened.length, x.needs.length);
        for (const n of x.needs) assert(x.happened.some((h) => h.startsWith(n)), at);
      });
    });
    const wall = wallView(RULES, b);
    assertEquals(wall.final!.results.length, b.teams.length);
    assertEquals(wall.final!.won, game.expected.results.filter((x: { ok: boolean }) => x.ok).length);
    for (const x of wall.final!.results) {
      const i = [...b.teams].sort((p, q) => p.ord - q.ord).findIndex((t) => t.name === x.name);
      assertEquals([x.ok, x.value], [game.expected.results[i].ok, finalOf(RULES, end, i).value]);
    }
    assertEquals(teamView(RULES, b, b.teams[0].id).me.final!.ok, game.expected.results[b.teams[0].ord]?.ok ?? game.expected.results[0].ok);
  }
  for (const k of ["ok", "short", "neither"]) assert(reasons.has(k), [...reasons].join());
});

Deno.test("no result before the reckoning, and the debrief says in words what the charts show", async () => {
  const { db } = await playGolden(GOLDEN.games[0]), b = bundle(db.tables);
  const early = { ...b, room: { ...b.room, phase: "resolved", round: 3, applied: STEPS.length } } as Bundle;
  assertEquals([wallView(RULES, early).final, teamView(RULES, early, b.teams[0].id).me.final], [null, null]);

  for (const value of [60, null]) {
    const c = { ...b, estimates: value === null ? [] : [{ room_id: b.room.id, team_id: b.teams[0].id, round: 1, seat: "team", value, facts: [], at: "" }] } as Bundle;
    const d = debrief(RULES, c, 100), x = d.calibration[0];
    const w = replay(RULES, b, { round: 3, applied: STEPS.length, reckoned: true }, false).world!;
    assert(x.say.startsWith(`Nitrogen leaned ${w.band.nitrogen > 0 ? "early" : "late"}.`), x.say);
    assert(x.say.includes(value === null ? "sent no estimate" : "said 60%"), x.say);
    assertEquals(x.say.includes("could not land"), x.rounds[0].informed === 0);
    assertEquals(d.story[0].rounds[0].believed, value);
    for (const q of d.quality) assert(q.landedShare >= 0 && q.landedShare <= 1 && q.readyShare >= 0 && q.readyShare <= 1);
  }
});
