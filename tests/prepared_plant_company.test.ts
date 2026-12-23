// The Company tab (company.ts) and the phone's plainer cards: the money adds up
// in every golden game, the terms follow the engine, a Test says what a lean does
// to the odds, and both sides of a failed alliance are told.

import { assert, assertAlmostEquals, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { companyOf } from "../supabase/functions/prepared-plant/company.ts";
import { debrief } from "../supabase/functions/prepared-plant/debrief.ts";
import { STEPS } from "../supabase/functions/prepared-plant/engine.ts";
import { type Bundle, type Card, hand, type Progress, replay, teamView, testedOdds } from "../supabase/functions/prepared-plant/game.ts";
import { teamRecap } from "../supabase/functions/prepared-plant/recap.ts";
import { RULES } from "../supabase/functions/prepared-plant/handler.ts";
import { GOLDEN, playGolden } from "./prepared_plant_play.ts";

type Plays = Record<string, Partial<Record<1 | 2 | 3, { cards?: Card[]; allies?: string[] }>>>;
const END: Progress = { round: 3, applied: STEPS.length, reckoned: true };
const at = (round: number, applied = 0): Progress => ({ round, applied, reckoned: false });
const c = (seat: string, card: string, target?: string): Card => ({ seat, card, ...(target ? { target } : {}) }) as Card;

// Nodula (t1) and Halvøy (t2), both people, on nitrogen under Value chain.
function game(seed: number, plays: Plays, extra: Record<string, unknown> = {}): Bundle {
  const team = (id: string, ord: number, company: string, size: number) => ({ room_id: "x", id, name: `Table ${ord + 1}`, company, size, ord, path: "P3", stance: "VCH", sealed_at: "x", bot: null });
  return {
    room: { id: "x", name: "x", seed, salt: "", phase: "plan", round: 1, applied: 0, plan_minutes: 8, version: 1, created_at: "" },
    teams: [team("t1", 0, "Nodula", 3), team("t2", 1, "Halvoy", 4)],
    submissions: Object.entries(plays).flatMap(([team_id, rs]) =>
      Object.entries(rs).map(([r, s]) => ({ room_id: "x", team_id, round: Number(r), cards: s!.cards ?? [], allies: s!.allies ?? [], plant_state: "idle", foreign: false, us: false, by: "tech", at: "" }))
    ),
    seats: [], rounds: [], estimates: [], taps: [], memos: [], tabled: [], log: [], ...extra,
  } as unknown as Bundle;
}
const company = (b: Bundle, p: Progress) => companyOf(RULES, replay(RULES, b, p, false).world!, 0, p);

Deno.test("golden games: the Company tab's rounds follow on, and end at the tokens and value the engine gives", async () => {
  let raised = 0;
  for (const g of GOLDEN.games) {
    const { db } = await playGolden(g), t = db.tables;
    const b = { room: t.rooms[0], teams: t.teams, seats: t.seats, rounds: t.rounds, submissions: t.submissions, estimates: t.estimates, taps: t.decision_taps, memos: t.memo_deals, tabled: t.tabled, log: t.events_log } as unknown as Bundle;
    for (const p of [at(1), at(2), at(3, 5), at(3, STEPS.length), END]) {
      const w = replay(RULES, b, p, false).world!, res = w.results();
      w.teams.forEach((x, i) => {
        const f = companyOf(RULES, w, i, p), what = `seed ${g.seed}, team ${i}, ${JSON.stringify(p)}`;
        assertEquals(f.years.length, p.reckoned ? 4 : p.applied === STEPS.length ? p.round : p.round - 1, what);
        f.years.forEach((y, k) => {
          assertAlmostEquals(y.start, k ? f.years[k - 1].end : x.start, 0.011, what);
          assertAlmostEquals(y.start + y.investors + y.earned + y.invested + y.costs + y.other, y.end, 0.05, what);
        });
        assertAlmostEquals(f.debts.reduce((s, d) => s + d.owed, 0), x.charge, 0.011, what);
        raised += f.debts.length;
        if (p.applied === 0) assertAlmostEquals(f.years.at(-1)?.end ?? x.start, x.tokens, 0.011, what);
        if (p.reckoned) {
          assertAlmostEquals(f.value, res[i].value, 0.011, what);
          assertAlmostEquals(f.years[3].end - x.start, res[i].value, 0.02, what);
        }
      });
    }
  }
  assert(raised > 0, "no golden game raises money: the debts are not tested");
});

Deno.test("VC terms: open without a plant, met with one, broken when the engine takes the cut", () => {
  const vc = c("market", "Position", "vc"), plant = c("ops", "Build", "S");
  const none = game(5, { t1: { 1: { cards: [vc] } } }), built = game(5, { t1: { 1: { cards: [vc, plant] } } });
  const state = (b: Bundle, p: Progress) => company(b, p).debts[0].terms[0].state;
  assertEquals([state(none, at(2)), state(built, at(2)), state(none, at(3)), state(built, at(3))], ["open", "met", "broken", null]);
  const f = company(none, at(3));
  assertEquals([f.owed, f.debts[0].amount, f.keep], [6.5, 5, "70%"]);
  assert(f.debts[0].terms[0].text.includes("30%"));
  assertEquals(company(built, at(3)).keep, "100%");
});

Deno.test("a Test shows the odds with the lean: a late nitrogen is 0 in 2033 and 1 in 6 in 2037, and nobody sees it untested", () => {
  const plays: Plays = { t1: { 1: { cards: [c("tech", "Test")] } } };
  let late = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const b = game(seed, plays), w = replay(RULES, b, at(2), false).world!;
    const odds = testedOdds(RULES, w, ["nitrogen"], at(2));
    if ("nitrogen" in w.landed) { assertEquals(odds, []); continue; }
    assertEquals(odds[0].rounds.map((x) => x.year), [2033, 2037]);
    if (w.band.nitrogen < 0) {
      late++;
      assertEquals(odds[0].rounds.map((x) => x.real), [w.deck[1] === "gas" ? 1 : 0, 1]); // 2037 can always bring it
    }
    const v = (id: string, plan: Bundle) => teamView(RULES, { ...plan, room: { ...plan.room, round: 2 } }, id, "tech").me;
    assertEquals(v("t1", b).slips!.odds, odds);
    assertEquals(v("t2", b).slips!.odds, null);
  }
  assert(late > 0, "no late seed in the sample");
});

Deno.test("nitrogen can land by 2037 whatever its lean: Halvoy and Nodula serve nothing else", () => {
  const o = RULES.needs.nitrogen.odds;
  assert(Math.max(...o) - RULES.params.band >= 1, `odds ${o} minus a late lean of ${RULES.params.band}`);
});

Deno.test("cards: Build names what is left, Raise what is owed, and a market says who it is for", () => {
  const b = game(5, { t1: { 1: { cards: [c("market", "Position", "vc"), c("market", "Ally", "C")] } } });
  const cards = (r: number) => Object.fromEntries(hand(RULES, replay(RULES, b, at(r), false).world!, 0, b.teams, r).map((x) => [x.id, x]));
  const one = cards(1), two = cards(2);
  assertEquals(one.Build.note, "One a round. Still to build: plant 4, approval 2, channel 2. You have product.");
  assertEquals(two.Build.note, "One a round. Still to build: plant 4, approval 2. You have product and channel.");
  assertFalse(one.Raise.note.includes("already owe"));
  assert(two.Raise.note.includes("You already owe 6.5."));
  assert(one.Raise.targets[0].detail!.startsWith("You owe 6.5 in 2040. Without a plant at the end of 2033"));
  const [first, ...rest] = one.Market.targets;
  assertEquals(first.label, "Nitrogen · you serve it");
  const food = rest.find((x) => x.id === "food")!;
  assertEquals(food.detail, "Pay 1 now and 1 again next round. The food prize then grows from 23 to 34.5 for every team that serves it. You don't serve food, so you can't be paid for it.");
  assert(cards(3).Market.targets[0].detail!.includes("would be lost"));
  assert(one.Ally.targets.some((x) => x.label === "Halvøy Nitrogen (Table 2)"));
});

Deno.test("alliances: the offer refused, the offer missed and the accept nobody met are all reported", () => {
  const offer = { cards: [c("market", "Ally", "t2")] };
  const says = (plays: Plays, i: number) => { const x = teamRecap(RULES, game(5, plays), i, 1); return { act: x.actions[0], notes: x.notes.join(" ") }; };
  const refused = says({ t1: { 1: offer } }, 0), missed = says({ t1: { 1: offer } }, 1);
  assertEquals([refused.act.ok, refused.act.text], [false, "Halvøy Nitrogen (Table 2) did not accept your offer this round. It cost you no tokens."]);
  assert(missed.notes.includes("Nodula Bio (Table 1) offered you an alliance. You had not marked it as accepted"), missed.notes);
  assert(says({ t1: { 1: { allies: ["t2"] } } }, 0).notes.includes("You were ready to accept an offer from Halvøy Nitrogen (Table 2), but it made none"));
  const both: Plays = { t1: { 1: offer }, t2: { 1: { allies: ["t1"] } } };
  assertEquals(says(both, 0).act.ok, true);
  assert(says(both, 1).notes.includes("you are now allied"));
});

Deno.test("debrief facts: one about a choice the team never made is left out, and comes back when it applies", () => {
  const fact = (id: string) => ({ id, text: id, key: true });
  const memos = [["ops", 1, "ops.slots"], ["ops", 2, "ops.rent"], ["market", 2, "market.finish"], ["finance", 2, "finance.control"], ["tech", 2, "tech.file"]]
    .map(([seat, round, id]) => ({ room_id: "x", team_id: "t1", seat, round, variant: "one", text: "", facts: [fact(id as string)] }));
  const left = (plays: Plays) => debrief(RULES, game(5, plays, { memos }), 1).facts[0].rounds.flatMap((x) => x.untouched.map((f) => f.text));
  assertEquals(left({}), ["tech.file"]);
  assertEquals(left({ t1: { 1: { cards: [c("market", "Position", "vc"), c("market", "Market", "nitrogen")] } } }), ["market.finish", "finance.control", "tech.file"]);
});
