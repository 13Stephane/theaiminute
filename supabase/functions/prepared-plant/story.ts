// The Prepared Plant: how the game ended, and how each team got there.
//
//   finalOf    one team's result after the 2040 reckoning, for its phones: the
//              value, whether it succeeded, why, and the 2040 money line by line.
//   wallFinal  every result for the room, best first, with the teams' names: the
//              game is over, so no pathway is left to protect. During the game
//              the wall still counts the teams paid and never names them.
//   storyOf    one line per round for the debrief: what the team believed, what
//              it did, what that cost, and what happened.
//
// Nothing here decides anything: results and tokens are the engine's own.

import type { Rules, World } from "./engine.ts";
import { type Bundle, leadFor, NEED_SHORT, num, SEAT_NAMES, YEARS } from "./game.ts";
import { teamRecap } from "./recap.ts";

type Row = [number, string, string, number];
type Line = { label: string; tokens: number };
export type Final = { value: number; ok: boolean; reason: string; toYou: string; means: string; start: number; owed: number; lines: Line[] };

const need = (n: string) => NEED_SHORT[n] ?? n;
const and = (xs: string[]) => xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1];
const tokens = (x: number) => `${x < 0 ? "−" : ""}${Math.abs(num(x))} token${Math.abs(num(x)) === 1 ? "" : "s"}`;

export const successMeans = (rules: Rules) =>
  `Success takes two things: at least ${tokens(rules.params.success_T)} more than you started with, once your debts are paid, and a payout from at least one need.`;

// The 2040 money. The tests fail on an item with no label.
export function reckoningLabel(item: string): string {
  const [kind, n, tag] = item.split(":");
  if (kind === "payout") return tag === "late" ? `${need(n)} landed in 2037: your late payout` : `${need(n)} came by 2040: your payout`;
  return ({
    "raise:grant": "The grant you raised",
    market_income: "Yearly income from the needs you served",
    strand: "Legacy units left stranded",
    repay: "Owed to investors",
    correction: "Correction by the facilitator",
  } as Record<string, string>)[item] ?? item;
}

export function finalOf(rules: Rules, w: World, i: number): Final {
  const t = w.teams[i], x = w.results()[i], goal = rules.params.success_T;
  const served = Object.keys(x.ready);
  const lines: Line[] = [];
  for (const [r, , item, amt] of t.ledger as Row[]) {
    if (r !== 4) continue;
    const label = reckoningLabel(item), had = lines.find((l) => l.label === label);
    if (had) had.tokens = num(had.tokens + amt);
    else lines.push({ label, tokens: num(amt) });
  }
  const paid = `paid for ${and(served.map((n) => need(n).toLowerCase()))}`;
  const reason = x.failed
    ? `${x.why ?? "The company failed"}.`
    : x.ok
    ? `Created ${tokens(x.value)} of value and was ${paid}.`
    : served.length
    ? `Was ${paid}, but ended with ${tokens(x.value)} of value, short of the ${tokens(goal)} needed.`
    : x.value >= goal
    ? `Created ${tokens(x.value)} of value, but no need ever paid it.`
    : `No need ever paid it, and it ended with ${tokens(x.value)} of value.`;
  // the same sentence, said to the team on its own phones
  const toYou = reason.replace(/^Created/, "You created").replace(/^Was/, "You were").replace(" and was paid", " and were paid").replace("ever paid it, and it ended", "ever paid you, and you ended").replace("ever paid it.", "ever paid you.");
  return { value: num(x.value), ok: x.ok, reason, toYou, means: successMeans(rules), start: num(t.start), owed: num(t.charge), lines: lines.filter((l) => l.tokens !== 0) };
}

export function wallFinal(rules: Rules, w: World, names: string[]) {
  const all = w.results().map((x, i) => ({ name: names[i], value: num(x.value), ok: x.ok })).sort((a, b) => Number(b.ok) - Number(a.ok) || b.value - a.value);
  return { results: all, won: all.filter((x) => x.ok).length, means: successMeans(rules).replace("you started", "it started").replace("your debts", "its debts") };
}

/** `end` is the world after the reckoning; `b` carries the bots' submissions too. */
export function storyOf(rules: Rules, b: Bundle, end: World, i: number) {
  const me = [...b.teams].sort((x, y) => x.ord - y.ord)[i], ledger = end.teams[i].ledger as Row[];
  return {
    id: me.id,
    name: me.name,
    bot: me.bot ?? null,
    rounds: [1, 2, 3].map((r) => {
      const c = teamRecap(rules, b, i, r), moves = [...c.actions, ...c.other].map((x) => x.tokens);
      const e = b.estimates.find((x) => x.team_id === me.id && x.round === r && x.seat === "team");
      const mine = c.needs.map((n) => {
        const paid = num(ledger.filter(([k, , item]) => k === r && item.startsWith(`payout:${n}:`)).reduce((s, x) => s + x[3], 0));
        const at = end.landed[n];
        if (at < r) return `${need(n)} had landed in ${YEARS[at - 1]}${paid ? `: ${tokens(paid)} paid late` : ""}.`;
        if (at > r) return `${need(n)} did not land.`;
        if (paid) return `${need(n)} landed and paid ${tokens(paid)}.`;
        // the round summary knows why: its first sentence, without the advice for the next round
        const why = c.notes.find((x) => x.startsWith(`${need(n)} landed, but`));
        return why ? why.split(". ")[0].replace(/\.?$/, ".") : `${need(n)} landed and paid nothing.`;
      });
      return {
        year: c.year,
        lead: SEAT_NAMES[leadFor(me.size, r)],
        believed: e?.value ?? null,
        needs: c.needs.map(need),
        did: c.actions.map((a) => ({ label: a.label, ok: a.ok, text: a.text })),
        spent: num(-moves.filter((x) => x < 0).reduce((s, x) => s + x, 0)),
        earned: num(moves.filter((x) => x > 0).reduce((s, x) => s + x, 0)),
        end: c.end,
        happened: mine,
      };
    }),
    final: finalOf(rules, end, i),
  };
}
