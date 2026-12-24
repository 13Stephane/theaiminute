// The Prepared Plant: three mistakes the facilitator can name in the debrief.
// Console only: the wall, the phones and the projected debrief never carry
// them. Each compares what a team paid for with what it knew when it paid,
// never with how the dice fell, so a flagged team may well have won.
//
//   idle     two rounds or more with its own plant idle, its need still to
//            come at the start of each, and no test result in hand (the gate's hoarder)
//   warm     the same, with the plant warm (the gate's always-warm player)
//   ignored  a test result in hand, and a move against it: it got a plant
//            ready on odds below 2 in 6, or left a complete chain unready on
//            2 in 6 or better with a free action and the tokens to get ready
//            (not when the round's event took its plant away)
//
// 2 in 6 is the line the informed player uses (bots.ts, warm). A test moves
// the odds by two either way, so a result usually falls clearly on one side; a
// late aviation in 2037 sits on the line, and counts as worth being ready for.

import { cfg, eventOddsMod, type Rules, STEPS, type World } from "./engine.ts";
import { type Bundle, NEED_SHORT, replay, YEARS } from "./game.ts";

export const GOOD = 2; // in 6
export const BLIND_ROUNDS = 2;

export type Kind = "idle" | "warm" | "ignored";
export type Mistake = { kind: Kind; title: string; evidence: string; ask: string };

// What the rules need to see of one team at one moment.
export type Look = {
  path: string; tokens: number; plant: string | null; state: string | null; allyWarm: boolean; known: boolean;
  complete: boolean; ready: boolean; actions: number; readyCost: number;
  waiting: boolean; // none of its needs has landed
  odds: number; need: string | null; // its best true odds this round, in sixths, and for which need
  base: number; // the same without the round's public event: what the test alone says
  lost: boolean; // the round's event took its plant away
  spent: number; // tokens its own actions cost this round, upkeep and events aside
};

export function look(w: World, i: number, r: number): Look {
  const t = w.teams[i], mod = eventOddsMod(w.deck[r - 1]);
  let odds = 0, base = 0, need: string | null = null;
  for (const n of t.needs) {
    const b = w.rules.needs[n].odds[r - 1] + w.band[n];
    const o = Math.max(0, Math.min(6, b + (mod[n] ?? 0)));
    base = Math.max(base, b);
    if (need === null || o > odds) [odds, need] = [o, n];
  }
  return {
    path: t.path, tokens: t.tokens, plant: t.comp.S, state: t.s_state, allyWarm: t.ally_s_warm, known: t.band_known,
    complete: w.complete(t, r), ready: w.s_ready_now(t, r), actions: t.log[r - 1].length,
    readyCost: t.comp.S === "own" && cfg(w.rules, t).ready_free ? 0 : w.P.ready_cost,
    waiting: t.needs.length > 0 && !t.needs.some((n) => n in w.landed), odds, need, base,
    lost: t.log[r - 1].includes("Event:lostS"),
    spent: -t.ledger.filter(([k, , item, amt]) => k === r && amt < 0 && !/^(carry_|event:|crowd|food_spike|strand)/.test(item)).reduce((s, x) => s + x[3], 0),
  };
}

const years = (rs: number[]) => rs.map((r) => YEARS[r - 1]).join(", ").replace(/, (\d+)$/, " and $1");

// starts and ends: the team at the start and the end of rounds 1 to 3.
export function mistakesOf(rules: Rules, starts: Look[], ends: Look[]): Mistake[] {
  const P = rules.params, out: Mistake[] = [];
  const blind = (state: string) => [1, 2, 3].filter((r) => starts[r - 1].waiting && !starts[r - 1].known && ends[r - 1].plant === "own" && ends[r - 1].state === state);
  const cost = (n: number) => `${n} tokens, €${n * P.eur_per_token} million`;

  const idle = blind("idle");
  if (idle.length >= BLIND_ROUNDS) {
    out.push({
      kind: "idle", title: "Paid for an idle plant without a test result",
      evidence: `Kept its plant idle in ${years(idle)} without knowing its hidden odds. Upkeep: ${cost(idle.length * P.carry_idle)}.`,
      ask: "What did you know about your odds when you chose to keep the plant waiting?",
    });
  }
  const warm = blind("warm");
  if (warm.length >= BLIND_ROUNDS) {
    out.push({
      kind: "warm", title: "Kept the plant warm without a test result",
      evidence: `Kept its plant warm in ${years(warm)} without knowing its hidden odds. Upkeep: ${cost(warm.length * P.carry_warm)}, and no day job income.`,
      ask: "What would you have needed to hear to let the plant earn instead?",
    });
  }
  const against: string[] = [];
  for (const r of [1, 2, 3]) {
    const a = starts[r - 1], z = ends[r - 1];
    if (!a.known || !a.waiting || a.path !== z.path || a.need === null) continue;
    const said = `In ${YEARS[r - 1]} it knew the odds for ${NEED_SHORT[a.need].toLowerCase()} were ${a.odds} in 6`;
    const paid = (a.state !== "warm" && z.state === "warm") || (!a.allyWarm && z.allyWarm) || (a.plant === null && z.plant === "own" && z.state === "idle");
    if (a.odds < GOOD && paid) against.push(`${said}, and paid to have a plant ready.`);
    const could = a.plant !== null && !z.lost && a.tokens - z.spent >= z.readyCost && z.actions < 3;
    if (a.base >= GOOD && could && z.complete && !z.ready) against.push(`${said}. Everything else was in place, and it left the plant unready.`);
  }
  if (against.length) {
    out.push({ kind: "ignored", title: "Acted against its own test", evidence: against.join(" "), ask: "Who brought up the test result, and what outweighed it?" });
  }
  return out;
}

export function mistakes(rules: Rules, b: Bundle) {
  const teams = [...b.teams].sort((x, y) => x.ord - y.ord);
  const at = (applied: number) => [1, 2, 3].map((r) => replay(rules, b, { round: r, applied, reckoned: false }, false).world!);
  const starts = at(0), ends = at(STEPS.length);
  return teams.map((t, i) => ({
    team: t.id,
    found: mistakesOf(rules, starts.map((w, k) => look(w, i, k + 1)), ends.map((w, k) => look(w, i, k + 1))),
  }));
}
