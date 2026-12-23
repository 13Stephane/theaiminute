// The Prepared Plant: the debrief (SPEC section 6). Everything here is
// computed from stored rows, no LLM:
//   0. story     one line per round for each team: believed, did, cost, happened
//                (story.ts). It comes first: the other parts explain it.
//   1. quality   each team's odds before the dice: the whole game replayed
//                with fresh seeds, every team's submissions as sent, and the
//                share of replays the team succeeds in; against what happened.
//                A bot table decides again inside each replay, from the dice it
//                meets, so its odds are its strategy's, not one set of actions'.
//   2. calibration  per team and round: each seat's estimate, the lead's team
//                estimate, the informed odds (with the hidden band and the
//                event deck), and whether the need landed by 2037.
//   3. facts     the memo facts the lead ticked at lock against those dealt,
//                and the ones nobody used.
//   4. taps      the three taps counted per team, by round, and so by lead. Never
//                by seat: this goes on the projector, and people answer honestly
//                only if the room cannot see who said what.
//   5. money     each team's ledger (every token it moved: capex, opex,
//                revenue, financing), for the page to show in euros and
//                discount to a net present value.

import { eventOddsMod, type Rules, STEPS, type Team, type World } from "./engine.ts";
import { type Bundle, leadFor, NEED_SHORT, num, replay, SEAT_NAMES, seatsFor, YEARS } from "./game.ts";
import { Mulberry32 } from "./prng.ts";
import { storyOf } from "./story.ts";

export const RUNS = 1000;
export const HIGH = 0.5; // odds at or above this are "high" on the 2x2
const END = { round: 3, applied: STEPS.length, reckoned: true };

export type Quadrant = "earned" | "unlucky" | "lucky" | "expected";
const quadrant = (high: boolean, won: boolean): Quadrant => high ? (won ? "earned" : "unlucky") : (won ? "lucky" : "expected");

// The seeds of the replays: fresh, but the same every time for a room.
export function seedsFor(seed: number, runs: number): number[] {
  const g = new Mulberry32((seed ^ 0x5eedf00d) >>> 0);
  return Array.from({ length: runs }, () => Math.floor(g.random() * 4294967296));
}

// The chance one of `needs` lands in rounds r..3, seen from the start of
// round r with the hidden band and the event deck known. 1 if one already has.
export function informedOdds(rules: Rules, w: World, needs: string[], r: number): number {
  if (needs.some((n) => (w.landed[n] ?? 9) < r)) return 1;
  let miss = 1;
  for (const n of needs) {
    const v = rules.needs[n];
    for (let k = r; k <= 3; k++) {
      const mod = eventOddsMod(w.deck[k - 1])[n] ?? 0;
      const o = Math.max(0, Math.min(6, v.odds[k - 1] + w.band[n] + mod));
      miss *= 1 - o / 6;
    }
  }
  return 1 - miss;
}

// Some memo facts only matter after an earlier choice. A team that never rented a
// plant did not miss "a line rented in 2029 goes back this round".
function applies(id: string, r: number, w: World, t: Team, did: string[]): boolean {
  const canRent = w.legal(t, ["Rent", "S"]);
  if (r === 1 && (id === "ops.slots" || id === "ops.rent")) return canRent;
  if (r === 2 && id === "ops.rent") return t.comp.S === "rent";
  if (r === 2 && id === "market.finish") return Object.values(t.mm_start).includes(1);
  if (r === 2 && id === "finance.control") return !!t.vc || did.includes("Position(vc)");
  return true;
}

const brier = (xs: [number, boolean][]) => xs.length ? num(xs.reduce((s, [p, t]) => s + (p - (t ? 1 : 0)) ** 2, 0) / xs.length) : null;

export function debrief(rules: Rules, b: Bundle, runs = RUNS) {
  const teams = [...b.teams].sort((x, y) => x.ord - y.ord);
  const end = replay(rules, b, END, false).world!;
  const results = end.results();

  // 1. decision quality against outcome
  const wins = teams.map(() => 0), sums = teams.map(() => 0);
  // what moved the odds, counted over the same replays
  const landed = teams.map(() => 0), ready = teams.map(() => 0);
  for (const seed of seedsFor(b.room.seed, runs)) {
    const w = replay(rules, { ...b, room: { ...b.room, seed } }, END, false).world!;
    w.results().forEach((x, i) => {
      if (x.ok) wins[i]++;
      sums[i] += x.value;
      const came = w.teams[i].needs.filter((n) => w.landed[n] <= 3);
      if (came.length) landed[i]++;
      if (came.some((n) => x.ready[n] === "surge")) ready[i]++;
    });
  }
  const quality = teams.map((t, i) => {
    const odds = runs ? wins[i] / runs : 0;
    return {
      id: t.id,
      name: t.name,
      company: t.company,
      bot: t.bot ?? null,
      odds: num(odds),
      meanValue: num(runs ? sums[i] / runs : 0),
      won: results[i].ok,
      value: num(results[i].value),
      why: results[i].failed ? results[i].why : null,
      quadrant: quadrant(odds >= HIGH, results[i].ok),
      needs: end.teams[i].needs.map((n) => NEED_SHORT[n]),
      landedShare: num(runs ? landed[i] / runs : 0), // one of its needs landed by 2037
      readyShare: num(landed[i] ? ready[i] / landed[i] : 0), // of those games, the share it was ready in
    };
  });

  // the world at the start of each round, for the team's needs then
  const starts = [1, 2, 3].map((r) => replay(rules, b, { round: r, applied: 0, reckoned: false }, false).world!);

  const est = (team: string, r: number, seat: string) => b.estimates.find((e) => e.team_id === team && e.round === r && e.seat === seat);

  // 2. calibration
  const calibration = teams.map((t, i) => {
    const seats = seatsFor(t.size);
    const rounds = [1, 2, 3].map((r) => {
      const w = starts[r - 1], needs = w.teams[i].needs;
      const landedBy = needs.map((n) => end.landed[n]).filter((x) => x !== undefined && x <= 3).sort()[0];
      return {
        round: r,
        year: YEARS[r - 1],
        lead: leadFor(t.size, r),
        needs,
        seats: seats.map((s) => ({ seat: s, value: est(t.id, r, s)?.value ?? null })),
        team: est(t.id, r, "team")?.value ?? null,
        informed: Math.round(informedOdds(rules, w, needs, r) * 100),
        truth: landedBy !== undefined,
        landed: landedBy !== undefined ? YEARS[landedBy - 1] : null,
      };
    });
    // the same thing in words, from the first round the team gave a number
    const x = rounds.find((q) => q.team !== null) ?? rounds[0], names = x.needs.map((n) => NEED_SHORT[n]);
    const leans = x.needs.map((n) => `${NEED_SHORT[n]} leaned ${end.band[n] > 0 ? "early" : end.band[n] < 0 ? "late" : "neither way"}`).join(", ");
    const it = names.length > 1 ? "one of them" : "it";
    const say = !names.length ? "This pathway serves no need of its own: it earns when any need lands." : [
      `${leans}.`,
      x.informed === 0 ? `So from ${x.year}, ${names.length > 1 ? "none of them" : "it"} could${names.length > 1 ? "" : " not"} land by 2037.` : `Knowing that in ${x.year}, the odds that ${it} would land by 2037 were ${x.informed}%.`,
      x.team === null ? "The team sent no estimate in any round." : `The team said ${x.team}%.`,
      x.truth ? `${names.length > 1 ? "One" : "It"} landed in ${x.landed}.` : x.informed === 0 ? "" : `${names.length > 1 ? "None" : "It did not"}${names.length > 1 ? " landed" : " land"} by 2037.`,
    ].filter(Boolean).join(" ");
    const seatPts: [number, boolean][] = [], teamPts: [number, boolean][] = [], infPts: [number, boolean][] = [];
    for (const x of rounds) {
      for (const s of x.seats) if (s.value !== null) seatPts.push([s.value / 100, x.truth]);
      if (x.team !== null) teamPts.push([x.team / 100, x.truth]);
      infPts.push([x.informed / 100, x.truth]);
    }
    return { id: t.id, name: t.name, say, rounds, brier: { seats: brier(seatPts), team: brier(teamPts), informed: brier(infPts) } };
  });

  // 3. what reached the lead
  const facts = teams.map((t, i) => ({
    id: t.id,
    name: t.name,
    rounds: [1, 2, 3].map((r) => {
      const w = starts[r - 1], me = w.teams[i];
      const dealt = b.memos.filter((m) => m.team_id === t.id && m.round === r)
        .flatMap((m) => m.facts.map((f) => ({ id: f.id, text: f.text, key: !!f.key })))
        .filter((f) => applies(f.id, r, w, me, end.teams[i].log[r - 1]));
      const used = new Set(est(t.id, r, "team")?.facts ?? []);
      const untouched = dealt.filter((f) => !used.has(f.id));
      return {
        round: r,
        lead: leadFor(t.size, r),
        available: dealt.length,
        used: dealt.filter((f) => used.has(f.id)).length,
        ticked: !!est(t.id, r, "team"),
        untouched: untouched.map(({ text, key }) => ({ text, key })), // never whose memo it was: that points to a person
        keyMissed: untouched.filter((f) => f.key).length,
      };
    }),
  }));

  // 4. process, by lead
  const taps = teams.map((t) => ({
    id: t.id,
    name: t.name,
    rounds: [1, 2, 3].map((r) => {
      const rows = seatsFor(t.size).map((s) => {
        const x = b.taps.find((y) => y.team_id === t.id && y.round === r && y.seat === s);
        return { said: x?.said ?? null, asked: x?.asked ?? null, agree: x?.agree ?? null };
      });
      const n = rows.filter((x) => x.said !== null).length;
      const yes = (k: "said" | "asked" | "agree") => rows.filter((x) => x[k] === true).length;
      return { round: r, lead: leadFor(t.size, r), leadName: SEAT_NAMES[leadFor(t.size, r)], of: n, said: yes("said"), asked: yes("asked"), agree: yes("agree") };
    }),
  }));

  // 5. money: every token each team moved, from the engine's ledger, by year and category
  const money = teams.map((t, i) => ({
    id: t.id,
    name: t.name,
    company: t.company,
    bot: t.bot ?? null,
    value: num(results[i].value),
    ledger: results[i].ledger.map(([r, cat, item, amt]) => ({ year: YEARS[r - 1], cat, item, amt: num(amt) })),
  }));

  return {
    room: { id: b.room.id, name: b.room.name }, runs, high: HIGH, story: teams.map((_, i) => storyOf(rules, b, end, i)), quality, calibration, facts, taps, money,
    euro: { perToken: rules.params.eur_per_token, discountRate: rules.params.discount_rate, years: YEARS },
  };
}

export type Debrief = ReturnType<typeof debrief>;
