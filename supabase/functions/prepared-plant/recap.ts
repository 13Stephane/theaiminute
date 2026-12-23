// What a round did, once it is fully resolved.
//
//   teamRecap  one team's own round, for its phones: each action its lead sent,
//              whether it took effect and why not, then every other token that
//              moved, from the balance at the start to the balance at the end.
//   wallRecap  the round for the whole room: the needs that landed and HOW MANY
//              teams were paid. Never which teams: a paid team's needs would
//              give away its sealed pathway.
//
// Nothing here decides anything. The tokens are the engine's ledger, and each
// outcome is read from the engine's state before and after the step that
// resolved the card.

import { type Key, req, type Rules, STEPS, type Team, World } from "./engine.ts";
import { type Bundle, type Card, COMP_NAMES, NEED_SHORT, num, type Progress, replay, SOURCE_NAMES, teamLabel, type TeamRow, YEARS } from "./game.ts";

export type Outcome = { label: string; ok: boolean; text: string; tokens: number };
export type TeamRecap = { year: number; needs: string[]; start: number; end: number; actions: Outcome[]; other: { label: string; tokens: number }[]; notes: string[] };
export type WallRecap = { year: number; landed: { id: string; name: string; paid: number }[]; late: { name: string; paid: number }[]; waiting: string[] };

type Row = [number, string, string, number];
const need = (n: string) => NEED_SHORT[n] ?? n;
const low = (s: string) => s.toLowerCase();
const sum = (rows: Row[]) => num(rows.reduce((s, x) => s + x[3], 0));

// The tokens no action explains. Every ledger item the engine can book during
// a round is here or belongs to a card; the tests fail on one that is not.
function otherLabel(item: string): string | null {
  const [kind, n, tag] = item.split(":");
  if (kind === "payout") return tag === "late" ? `${need(n)} landed last round: your late payout` : `${need(n)} landed and you were ready`;
  return ({
    carry_idle: "Upkeep, idle plant",
    carry_warm: "Upkeep, warm plant",
    dayjob: "Your plant's day job",
    contract_fee: "Contract fee",
    crowd: "Feedstock is crowded",
    food_spike: "Food prices are up",
    legacy: "Income from legacy units",
    foreign_plant: "The plant you took abroad",
    us_offer: "The US offer",
    "raise:grant": "The grant you raised last round",
    platform: "Platform fees",
    correction: "Correction by the facilitator",
    "event:soy": "The event hit your legacy units",
  } as Record<string, string>)[item] ?? (kind === "event" ? "This round's event" : null);
}

const SHORT_OF_TOKENS = "Not enough tokens when its turn came.";

export function teamRecap(rules: Rules, b: Bundle, i: number, round: number): TeamRecap {
  const teams = [...b.teams].sort((x, y) => x.ord - y.ord), me = teams[i];
  const cache = new Map<number, World>();
  const at = (applied: number) => {
    if (!cache.has(applied)) cache.set(applied, replay(rules, b, { round, applied, reckoned: false } as Progress, false).world!);
    return cache.get(applied)!;
  };
  const around = (step: typeof STEPS[number]) => {
    const k = STEPS.indexOf(step), w0 = at(k), w1 = at(k + 1);
    return { w0, w1, x: w0.teams[i], y: w1.teams[i] };
  };
  const z = at(STEPS.length), t = z.teams[i];
  const rows = (t.ledger as Row[]).filter(([k]) => k === round);
  const used = new Set<Row>();
  const take = (item: string) => {
    const xs = rows.filter((x) => x[2] === item);
    xs.forEach((x) => used.add(x));
    return { hit: xs.length > 0, tokens: sum(xs) };
  };

  const cards = b.submissions.find((s) => s.team_id === me.id && s.round === round)?.cards ?? [];
  const seen = new Set<string>();
  const actions = cards.map((c): Outcome => {
    const o = outcome(c);
    seen.add(c.card);
    return o;
  });

  function outcome(c: Card): Outcome {
    const k = c.target as Key, isBoard = !!c.target && c.target in COMP_NAMES;
    const j = c.card === "Ally" && !isBoard ? teams.findIndex((x: TeamRow) => x.id === c.target) : -1;
    const label = cardLabel(c, j >= 0 ? teamLabel(teams[j]) : null);
    const no = (text: string): Outcome => ({ label, ok: false, text, tokens: 0 });
    const yes = (text: string, tokens = 0): Outcome => ({ label, ok: true, text, tokens });
    if (seen.has(c.card)) return no("Only the first card of a kind counts in a round.");
    const early = around("choose").x;
    const action = (c.card === "Ally" ? ["Ally", j >= 0 ? j : c.target] : [c.card, ...(c.target ? [c.target] : [])]) as Parameters<World["legal"]>[1];
    if (!at(1).legal(early, action)) {
      if (c.card === "Pivot") return no(early.pivoted ? "You can pivot only once." : "Foundation money rules out a pivot.");
      return no("Your stance does not allow it.");
    }
    switch (c.card) {
      case "Build": {
        const { x, y } = around("builds"), got = take("build:" + k);
        // a free build books nothing: read the board
        if (got.hit || (x.comp[k] === null && y.comp[k] === "own")) {
          if (k === "A" && (y.a_ready ?? 0) > round) return yes(`Filed. The approval arrives in ${YEARS[y.a_ready! - 1] ?? 2040}.`, got.tokens);
          if (k === "S") return yes(y.s_state === "dayjob" ? "Your plant is built and has a day job." : y.s_state === "warm" ? "Your plant is built and warm." : "Your plant is built and idle.", got.tokens);
          return yes(`You now own your ${low(COMP_NAMES[k])}.`, got.tokens);
        }
        return no(y.comp[k] !== null ? "You already had one." : SHORT_OF_TOKENS);
      }
      case "Rent": {
        const { y } = around("builds"), got = take("rent:" + k);
        if (got.hit) return yes(`Yours until the end of ${YEARS[(y.rent_exp[k as "S" | "C"] ?? round) - 1] ?? 2040}.`, got.tokens);
        return no(y.comp[k] !== null && y.comp[k] !== "rent" ? "You already had one." : y.log[round - 1].includes("RentFailed") ? "No slot was left for you." : SHORT_OF_TOKENS);
      }
      case "Ready": {
        const { y } = around("builds"), got = take("ready");
        const warm = y.comp.S === "ally" ? y.ally_s_warm : y.comp.S === "own" && y.s_state === "warm";
        if (got.hit || (warm && !!rules.companies[y.co].ready_free)) return yes(y.comp.S === "ally" ? "Your partner's plant is warm." : "Your plant is warm.", got.tokens);
        if (y.comp.S === null || y.comp.S === "rent") return no(y.comp.S === "rent" ? "A rented plant is already ready." : "You had no plant to warm.");
        const plantCard = cards.findIndex((d) => (d.card === "Build" || d.card === "Ally") && d.target === "S");
        return no(plantCard > cards.indexOf(c) ? "Your plant did not exist yet: Ready was sent before the card that brought it." : SHORT_OF_TOKENS);
      }
      case "Ally": {
        if (isBoard) {
          const { y } = around("builds"), got = take("partner:" + k);
          if (got.hit) return yes(`A board partner now covers your ${low(COMP_NAMES[k])}, for a cut of what you earn.`, got.tokens);
          return no(y.comp[k] !== null ? "You already had one." : SHORT_OF_TOKENS);
        }
        const { w0, y, x } = around("alliances"), who = teams[j] ? teamLabel(teams[j]) : "that team";
        if (y.ally === j) return yes(`You and ${who} are allied and share payouts.`);
        if (x.ally !== null || y.ally !== null) return no("You already had an ally.");
        if (y.corp) return no("Corporate money rules out an alliance.");
        const o = w0.teams[j];
        if (o?.ally !== null || o?.corp) return no(`${who} was not free to ally.`);
        return no(`${who} did not accept your offer this round. It cost you no tokens.`);
      }
      case "Bid": {
        const n = c.target!, { w0, x, y } = around("bids"), got = take("bid");
        if (y.contract[n] === round && x.contract[n] === undefined) return yes(`You won the ${low(need(n))} contract.`, got.tokens);
        if (n in x.contract || (rules.params.one_contract && Object.keys(x.contract).length)) return no("You already held a contract.");
        if (!x.needs.includes(n)) return no("Your pathway doesn't serve that need.");
        if (!w0.holders.includes(n)) return no("There was nobody to bid to yet.");
        if (n in w0.landed) return no("That need had already landed.");
        if (!w0.eu_S(x, round)) return no("A bid needs a plant in the EU by then.");
        return no(x.tokens < (c.amount ?? 0) ? SHORT_OF_TOKENS : "Another team won the contract. You kept your bid.");
      }
      case "Market": {
        const n = c.target!, { w0, x, y } = around("market"), got = take("market");
        if (y.log[round - 1].includes("MarketMade")) return yes(`You made the ${low(need(n))} market.${y.contract[n] === round && x.contract[n] === undefined ? " You hold its contract." : !y.needs.includes(n) ? " Your pathway doesn't serve it, so its contract is open to bids." : ""}`, got.tokens);
        if (got.hit) return yes(round < 3 ? "Started. Play it again next round to make the market." : "Started, but no round is left to finish it.", got.tokens);
        return no(n in w0.landed ? "That need had already landed." : x.tokens < rules.params.mm_cost ? SHORT_OF_TOKENS : "That need already had a market.");
      }
      case "Test": {
        const { y } = around("intel"), got = take("test");
        return y.tested ? yes("Done. The answer is in your slips.", got.tokens) : no(SHORT_OF_TOKENS);
      }
      case "Scout": {
        const got = take("scout");
        return got.hit || rules.params.scout_cost === 0 ? yes("Done. The answer is in your slips.", got.tokens) : no(SHORT_OF_TOKENS);
      }
      case "Position": {
        const { x, y } = around("pivots");
        if (c.target === "retire") {
          const got = take("retire");
          return y.legacy < x.legacy ? yes("One legacy unit is closed. Your next plant costs 1 less.", got.tokens) : no(x.legacy < 1 ? "You had no legacy unit left." : SHORT_OF_TOKENS);
        }
        if (c.target === "grant") return yes(`Agreed: ${num(y.grant_pending - x.grant_pending)} tokens arrive ${round < 3 ? "at the end of next round" : "in 2040"}.`);
        return yes("The money is in. It is owed back in 2040.", take("raise:" + c.target).tokens);
      }
      case "Pivot": {
        const { x, y } = around("pivots"), got = take("pivot");
        return y.pivoted && !x.pivoted ? yes(`You are now on ${rules.pathways[y.path].name}.`, got.tokens) : no(SHORT_OF_TOKENS);
      }
    }
    return no("It had no effect.");
  }

  // both sides of an alliance that came to nothing: an accept nobody met, and an offer not accepted
  function allyNotes(): string[] {
    const { w0, x, y } = around("alliances");
    if (x.ally !== null) return [];
    if (y.ally !== null) return y.log[round - 1].includes("AlliedWith") ? [`${teamLabel(teams[y.ally])} offered an alliance and you had accepted: you are now allied.`] : [];
    const willing = b.submissions.find((s) => s.team_id === me.id && s.round === round)?.allies ?? [];
    const ctxOffers = teams.filter((_, j) => j !== i && w0.teams[j].log[round - 1].includes(`Ally(${i})`)).map((o) => o.id);
    const out: string[] = [];
    for (const o of teams) {
      if (o.id === me.id) continue;
      if (willing.includes(o.id) && !ctxOffers.includes(o.id)) out.push(`You were ready to accept an offer from ${teamLabel(o)}, but it made none this round.`);
      else if (!willing.includes(o.id) && ctxOffers.includes(o.id)) out.push(`${teamLabel(o)} offered you an alliance. You had not marked it as accepted, so nothing happened.`);
      else if (willing.includes(o.id) && ctxOffers.includes(o.id)) out.push(`${teamLabel(o)} offered you an alliance and you had accepted, but one of you was no longer free to ally.`);
    }
    return out;
  }

  // the rest of the money, in the order it moved, one line per reason
  const other: { label: string; tokens: number }[] = [];
  for (const x of rows) {
    if (used.has(x)) continue;
    const label = otherLabel(x[2]) ?? x[2], had = other.find((o) => o.label === label);
    if (had) had.tokens = num(had.tokens + x[3]);
    else other.push({ label, tokens: num(x[3]) });
  }
  return { year: YEARS[round - 1], needs: [...t.needs], start: num(at(0).teams[i].tokens), end: num(t.tokens), actions, other: other.filter((o) => o.tokens !== 0), notes: [...allyNotes(), ...notes(at(STEPS.indexOf("shocks") + 1), z, t, round, at(0).teams[i])] };
}

// What a player would otherwise have to work out: why a need of theirs landed
// and paid them nothing.
function notes(w: World, z: World, t: Team, round: number, before: Team): string[] {
  const out: string[] = [], me = w.teams[t.i];
  for (const n of me.needs) {
    if (z.landed[n] !== round || n in me.ready_at_landing) continue;
    if (w.complete(me, round)) {
      const later = round < 3 ? " A smaller, late payout follows next round if you still have all you need." : w.complete(me, 4) ? " A smaller, late payout follows in 2040." : "";
      out.push(`${need(n)} landed, but your plant was not ready, so you were not paid.${later}`);
    } else {
      const ally = me.ally !== null ? w.teams[me.ally] : null;
      const lack = req(me).filter((k) => !w.has(me, k, round) && !(ally && w.has(ally, k, round))).map((k) => low(COMP_NAMES[k]));
      out.push(`${need(n)} landed, but you were not paid: you had no ${lack.join(" and no ")} in place.${round < 3 ? " Have everything in place next round for a smaller, late payout." : ""}`);
    }
  }
  if (t.vc === "control" && before.vc !== "control") out.push("Your investors took control: you had no plant by 2033.");
  return out;
}

function cardLabel(c: Card, ally: string | null): string {
  const t = c.target;
  if (c.card === "Position") return t === "retire" ? "Retire a legacy unit" : `Raise: ${t === "vc" ? "VC" : low(SOURCE_NAMES[t ?? ""] ?? "money")}`;
  if (c.card === "Market") return `Make the ${low(need(t ?? ""))} market`;
  if (c.card === "Bid") return `Bid ${c.amount} for ${low(need(t ?? ""))}`;
  if (c.card === "Ally") return ally ? `Ally with ${ally}` : `Ally with a board partner: ${low(COMP_NAMES[t as Key] ?? "")}`;
  if (c.card === "Build" || c.card === "Rent") return `${c.card}: ${low(COMP_NAMES[t as Key] ?? "")}`;
  return c.card;
}

export function wallRecap(rules: Rules, w: World, round: number): WallRecap {
  const paid = (n: string, tag: string) => w.teams.filter((t) => (t.ledger as Row[]).some(([r, , item]) => r === round && item === `payout:${n}:${tag}`)).length;
  const ids = Object.keys(rules.needs);
  return {
    year: YEARS[round - 1],
    landed: ids.filter((n) => w.landed[n] === round).map((n) => ({ id: n, name: need(n), paid: paid(n, "surge") })),
    late: ids.filter((n) => w.landed[n] === round - 1).map((n) => ({ name: need(n), paid: paid(n, "late") })),
    waiting: ids.filter((n) => !(n in w.landed)).map(need),
  };
}
