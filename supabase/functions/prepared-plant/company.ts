// The Company tab on a team's phone: its cash, what it owes and on what terms,
// what is taken from its earnings, and how far it is from success. One team's
// own position, read from the engine's state and ledger. Nothing here decides
// anything, and nothing here is hidden from the team that sees it: a secret the
// state happens to hold (a slow approval route, a need's lean) is never read.

import { capture, type Rules, STEPS, type World } from "./engine.ts";
import { type Progress, NEED_SHORT, num, SOURCE_NAMES, YEARS } from "./game.ts";

const pct = (x: number) => `${Math.round(x * 100)}%`;

export type Term = { text: string; state: "met" | "open" | "broken" | null };
export type Debt = { name: string; year: number; amount: number; owed: number; pending: boolean; terms: Term[] };
export type YearRow = { year: number; start: number; investors: number; earned: number; invested: number; costs: number; other: number; end: number };

// What each source of money gives, costs and asks for. The Raise card and the
// Company tab both say it, so they cannot disagree.
export function raiseTerms(rules: Rules, source: string): string {
  const P = rules.params;
  switch (source) {
    case "vc": return `Without a plant at the end of 2033, investors take ${pct(P.vc_control_cut)} of what you earn.`;
    case "corp": return `Takes ${pct(P.corp_cut)} of what you earn, and rules out an alliance with another team.`;
    case "grant": return "Arrives a round late, and your plant can't take the offer to move to the US.";
    default: return "Rules out a pivot.";
  }
}

export function companyOf(rules: Rules, w: World, i: number, pr: Progress) {
  const P = rules.params, t = w.teams[i];
  const past = (step: typeof STEPS[number], r: number) => pr.reckoned || pr.round > r || (pr.round === r && pr.applied > STEPS.indexOf(step));

  // the rounds that are over, and 2040 once it is counted
  const years: YearRow[] = [];
  let cash = t.start;
  for (const r of [1, 2, 3, 4]) {
    if (r === 4 ? !pr.reckoned : !past("strings", r)) break;
    const row = { investors: 0, earned: 0, invested: 0, costs: 0, other: 0 };
    for (const [k, cat, item, amt] of t.ledger) {
      if (k !== r) continue;
      if (item.startsWith("raise:") || item === "repay") row.investors += amt;
      else if (cat === "revenue") row.earned += amt;
      else if (cat === "capex") row.invested += amt;
      else if (cat === "opex") row.costs += amt;
      else row.other += amt; // the US offer, a correction by the facilitator
    }
    const end = cash + row.investors + row.earned + row.invested + row.costs + row.other;
    years.push({ year: YEARS[r - 1], start: num(cash), investors: num(row.investors), earned: num(row.earned), invested: num(row.invested), costs: num(row.costs), other: num(row.other), end: num(end) });
    cash = end;
  }

  // one line for each raise that has taken effect, in order
  const debts: Debt[] = [];
  for (const r of [1, 2, 3]) {
    if (!past("pivots", r)) break;
    const src = Object.keys(SOURCE_NAMES).find((s) => t.log[r - 1].includes(`Position(${s})`));
    if (!src) continue;
    const amount = P.raise_amt[src] + (src === "grant" && w.deck[r - 1] === "window" ? P.funding_window_bonus : 0);
    let state: Term["state"] = null;
    if (src === "vc") {
      // the engine looks once, at the end of 2033
      if (t.vc === "control") state = "broken";
      else if (!past("strings", 2)) state = w.has_S(t, 2) ? "met" : "open";
    }
    const text = src === "vc" && state === "broken" ? `Broken: you had no plant at the end of 2033, so investors take ${pct(P.vc_control_cut)} of what you earn.`
      : src === "vc" && state === null ? "The plant check at the end of 2033 has passed. No cut applies." : raiseTerms(rules, src);
    debts.push({ name: SOURCE_NAMES[src], year: YEARS[r - 1], amount: num(amount), owed: num(amount * P.raise_charge[src]), pending: src === "grant" && t.grant_pending > 0, terms: [{ text, state }] });
  }

  // what is taken from every payout
  const cuts: { label: string; cut: string }[] = [];
  if (t.stance !== "ARC" && t.n_ally_cut) {
    const each = t.stance === "IP" && t.inventor ? P.ally_cut_ip : P.ally_cut;
    cuts.push({ label: t.n_ally_cut === 1 ? "One board partner" : `${t.n_ally_cut} board partners, ${pct(each)} each`, cut: pct(each * t.n_ally_cut) });
  }
  if (t.corp) cuts.push({ label: "Corporate investor", cut: pct(P.corp_cut) });
  if (t.vc === "control") cuts.push({ label: "VC in control", cut: pct(P.vc_control_cut) });

  // what the next upkeep will move if nothing changes before it
  const next = past("upkeep", pr.round) ? pr.round + 1 : pr.round;
  const upkeep: { label: string; tokens: number }[] = [];
  if (!pr.reckoned && next <= 3) {
    const add = (label: string, tokens: number) => { if (tokens) upkeep.push({ label, tokens: num(tokens) }); };
    if (t.comp.S === "own" && t.s_loc !== null) {
      if (t.s_state === "idle") add("Upkeep, idle plant", -P.carry_idle);
      else if (t.s_state === "warm") add("Upkeep, warm plant", -P.carry_warm);
      else if (t.s_state === "dayjob") add("Your plant's day job", rules.pathways[t.path].dayjob);
    }
    for (const n of Object.keys(t.contract)) if (!(n in w.landed)) add(`${NEED_SHORT[n]} contract fee`, P.contract_fee);
    if (t.crop && w.has_S(t, next) && !rules.companies[t.co].feed_exempt && "food" in w.landed) add("Food prices are up", -P.food_spike);
    add("Income from old units", P.legacy_income[next - 1] * t.legacy);
  }

  // the bill in 2040, and what is left if it came today
  const strand = pr.reckoned ? 0 : P.strand * t.legacy;
  const value = t.tokens + t.grant_pending - t.charge - strand - t.start;
  return {
    tokens: num(t.tokens),
    start: num(t.start),
    years,
    debts,
    owed: num(t.charge),
    strand: num(strand),
    pending: num(t.grant_pending),
    cuts,
    keep: pct(capture(t, P)),
    upkeep,
    upkeepYear: upkeep.length ? YEARS[next - 1] : null,
    value: num(value),
    target: P.success_T,
    short: num(Math.max(0, P.success_T - value)),
    served: Object.keys(t.ready_at_landing).map((n) => NEED_SHORT[n]),
  };
}
