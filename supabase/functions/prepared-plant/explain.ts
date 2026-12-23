// What a choice means, in one place: the lines the phone shows beside each
// pathway, stance and card. Every number comes from the rules, so a change of
// rule changes the text. Nothing here is hidden information: players are told
// how strong a need's lean is, never which way it goes.

import type { Rules, Team } from "./engine.ts";

type Company = Rules["companies"][string];
const pct = (x: number) => `${Math.round(x * 100)}%`;
const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]);
const has = (co: Company, p: string, k: string) => (co.own[p] ?? "").includes(k);
// starts with a product it can protect on this pathway
const inventor = (co: Company, p: string) => has(co, p, "P") && !(co.no_ip ?? []).includes(p);

export function pathwayNote(rules: Rules, company: string, path: string, short: Record<string, string>): string {
  const P = rules.params, co = rules.companies[company], pw = rules.pathways[path];
  const names = pw.needs.map((n) => short[n].toLowerCase()), buyers = pw.needs.filter((n) => rules.needs[n].mandate).length;
  const out: string[] = [];
  if (!names.length) return "Works for every team that serves a need.";
  if (names.length === 1) {
    out.push(buyers ? `Serves ${names[0]}, which has a buyer you can bid to.` : `Serves ${names[0]}. It has no buyer yet, so there is no contract to bid for until a team makes the market.`);
  } else {
    out.push(`Serves ${and(names)}.`);
    if (buyers === names.length) out.push(`Each has a buyer${P.one_contract ? ", but you can hold only one contract" : " you can bid to"}.`);
    if (P.multi_factor < 1) out.push(`The second need you serve pays you ${P.multi_factor === 0.5 ? "half" : pct(P.multi_factor)}.`);
  }
  out.push(pw.crop && !co.noncrop
    ? `Uses crops: with a plant, you pay ${P.drought_hit} in a drought, and ${P.food_spike} a round once the food need has landed.`
    : "Uses no crops.");
  return out.join(" ");
}

export function stanceNote(rules: Rules, company: string, paths: string[], stance: string): { cant: string; gain: string } {
  const P = rules.params, co = rules.companies[company];
  switch (stance) {
    case "IP":
      return {
        cant: "Build a plant or a channel, or use a board partner for the product",
        gain: paths.some((p) => inventor(co, p))
          ? `Partners take ${pct(P.ally_cut_ip)} of what you earn, not ${pct(P.ally_cut)}. Your share counts ${P.ip_weight === 2 ? "double" : `${P.ip_weight} times`} against a ready team on your pathway.`
          : "No gain for your company: it doesn't start with a product of its own that it can protect.",
      };
    case "VCH":
      return { cant: "Rent a plant, or use a board partner for one", gain: "No bonus, but the fewest limits." };
    case "DIS":
      return {
        cant: "Use the Ally card",
        gain: paths.every((p) => has(co, p, "C")) ? "No gain for your company: you already own a channel." : `Building a channel costs ${P.dis_c_discount} less.`,
      };
    default:
      return { cant: "Rent, or use the Ally card", gain: `If you are first to build approval on your pathway, other teams on it pay ${P.arch_std_penalty} more to build theirs.` };
  }
}

export function plantNotes(rules: Rules, path: string): { idle: string; dayjob: string } {
  const P = rules.params, earns = rules.pathways[path].dayjob;
  return { idle: `Idle · ready to serve, costs ${P.carry_idle} a round`, dayjob: `Day job · ${earns ? `earns ${earns} a round` : "earns nothing"}, not ready to serve` };
}

// On the wall and the Test card. The direction stays secret until a Test.
export const leanSize = (rules: Rules) => `early adds ${rules.params.band} in 6 to the odds each round, late takes ${rules.params.band} in 6 away`;
export const leanNote = (rules: Rules) => `Public odds. Each need also has a hidden lean, early or late, for the whole game: ${leanSize(rules)}. A Test shows which.`;

// Under the lead's list of offers to accept.
export const allianceNote = "This works only if that team plays its Ally card on you this same round. To make the offer yourself, play your Ally card. Accepting costs nothing. You cover each other's missing complements. If you both serve a need, you split one share of its prize; if only one of you does, that team keeps it.";

export function allyNote(rules: Rules, t: Team): string {
  const P = rules.params, cut = pct(t.stance === "IP" && t.inventor ? P.ally_cut_ip : P.ally_cut);
  return `Board partner: supplied by the game, not by another table. Costs ${P.ally_board_cost}, fills one gap, and takes ${cut} of what you earn. A partner's plant still needs the Ready card. ` +
    (t.corp ? "Corporate money rules out an alliance with another team." : "Another team: free, but they must accept in the same round. You cover each other's gaps, and split the prize if you both serve the need.");
}

export function bidNote(rules: Rules, plant: boolean): string {
  const P = rules.params;
  return `The highest bid wins, and only the winner pays. The contract pays you ${P.contract_fee} a round until the need lands. Your team then counts as ${P.contract_weight === 3 ? "three" : P.contract_weight} when the prize is shared.` +
    (P.one_contract ? " One contract at a time." : "") + (plant ? "" : " You need a plant in the EU, built or rented by the end of this round.");
}
