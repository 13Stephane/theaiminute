// The Prepared Plant: bot tables. A TypeScript port of the heuristic player
// in games/prepared-plant/reference/policy.py (Policy, random_genes), held to
// it by the golden games: the same genes and seed send the same actions.
//
// A bot table plays from genes, not from submissions. It decides inside the
// replay, from the world as it stands at the choose step, so it never needs
// a stored row and the debrief's fresh-seed replays let it react to the dice.
//
// Levels:
//   novice  random genes, like the field in the golden games (about 1 in 4)
//   solid   fixed genes per company that succeed about half the time
//   strong  the best genes found per company (about 3 in 4 or better)
// Or a character (characters.ts): fixed genes per company with a style of its own.
// The solid and strong genes come from a search against rooms of novice bots
// (bots.json, with the success each reached on 2,000 fresh games).

import { type Action, cfg, type Policy, req, type Rules, type Team, type World } from "./engine.ts";
import { Mulberry32 } from "./prng.ts";
import BOTS from "./bots.json" with { type: "json" };
import CAST from "./characters.json" with { type: "json" };
import { type Character, isCharacter } from "./characters.ts";

export type Mode = "build" | "rent" | "ally";
export type Genes = {
  path: string;
  stance: string;
  mode: Partial<Record<"P" | "S" | "A" | "C", Mode>>;
  timing: number;
  test: boolean;
  scout: boolean;
  warm: boolean;
  sstate: string;
  bid: number;
  market: boolean;
  dealfirst: boolean;
  allyteam: boolean;
  foreign: boolean;
  us: boolean;
  pivot: boolean;
  retire: number[];
  raise: (string | null)[];
};

export const LEVELS = ["novice", "solid", "strong"] as const;
export type Level = typeof LEVELS[number];
export type BotKind = Level | Character; // what plays a bot table
export const LEVEL_NAMES: Record<Level, string> = { novice: "Bot, novice", solid: "Bot, solid", strong: "Bot, strong" };

const ALLOWED: Record<string, Record<"P" | "S" | "A" | "C", Mode[]>> = {
  IP: { P: ["build"], S: ["rent", "ally"], A: ["build", "ally"], C: ["rent", "ally"] },
  VCH: { P: ["build", "ally"], S: ["build"], A: ["build", "ally"], C: ["build", "rent", "ally"] },
  DIS: { P: ["build"], S: ["build", "rent"], A: ["build"], C: ["build", "rent"] },
  ARC: { P: ["build"], S: ["build"], A: ["build"], C: ["build"] },
};
const STANCES = ["IP", "VCH", "DIS", "ARC"];

// random_genes: the same draws in the same order as the Python.
export function randomGenes(rules: Rules, co: string, rng: Mulberry32): Genes {
  const c = rules.companies[co];
  const stance = rng.choice(STANCES);
  const al = ALLOWED[stance];
  const path = rng.choice(c.nat);
  const mode = { P: rng.choice(al.P), S: rng.choice(al.S), A: rng.choice(al.A), C: rng.choice(al.C) };
  const timing = rng.choice([1, 2, 3]);
  const test = rng.random() < 0.5, scout = rng.random() < 0.4, warm = rng.random() < 0.4;
  const sstate = rng.choice(["idle", "dayjob"]);
  const bid = rng.choice([0, 0, 1, 2, 3]);
  const market = rng.random() < 0.35, dealfirst = rng.random() < 0.3, allyteam = rng.random() < 0.4;
  const foreign = rng.random() < 0.3, us = rng.random() < 0.2, pivot = rng.random() < 0.3;
  const retire = [...rng.sample([1, 2, 3], rng.choice([0, 1, 1, 2, 2]))].sort((a, b) => a - b);
  const srcs = [null, null, "vc", "corp", "grant", "found"];
  const raise = [rng.choice(srcs), rng.choice(srcs), rng.choice(srcs)];
  return { path, stance, mode, timing, test, scout, warm, sstate, bid, market, dealfirst, allyteam, foreign, us, pivot, retire, raise };
}

type Found = { genes: Genes; success: number };
const FOUND = BOTS as unknown as { companies: Record<string, Record<"solid" | "strong", Found>> };

// The genes a bot table plays: fixed for solid and strong, drawn from the
// room's seed and the table's place for novice, so a room always replays alike.
export function genesFor(rules: Rules, co: string, level: BotKind, seed: number, ord: number): Genes {
  if (isCharacter(level)) return structuredClone((CAST as unknown as { companies: Record<string, Record<Character, { genes: Genes }>> }).companies[co][level].genes);
  if (level !== "novice") return structuredClone(FOUND.companies[co][level].genes);
  return randomGenes(rules, co, new Mulberry32(((seed ^ 0x0b07ab1e) + 7919 * (ord + 1)) >>> 0));
}

export const expectedSuccess = (co: string, level: Level): number | null => level === "novice" ? null : FOUND.companies[co]?.[level]?.success ?? null;

// Policy: the heuristic player.
export class Bot implements Policy {
  readonly path: string;
  readonly stance: string;
  readonly accept_foreign: boolean;
  readonly accept_us: boolean;
  readonly key: string;
  // what the bot sent, by round, for the console, the wall and the debrief
  sent: Record<number, Action[]> = {};
  states: string[] = [];
  answers: boolean[] = [];

  constructor(readonly co: string, readonly g: Genes, name = "bot") {
    this.path = g.path;
    this.stance = g.stance;
    this.accept_foreign = g.foreign ?? false;
    this.accept_us = g.us ?? false;
    this.key = name;
  }

  private sign(w: World, t: Team): number {
    if (!t.band_known || !t.needs.length) return 0;
    return Math.max(...t.needs.map((n) => w.band[n])) > 0 ? 1 : -1;
  }

  scale_state(w: World, t: Team): string {
    const v = this.sign(w, t) ? "dayjob" : this.g.sstate;
    this.states.push(v);
    return v;
  }

  private oddsNow(w: World, t: Team, r: number): number {
    const xs = t.needs.filter((n) => !(n in w.landed)).map((n) => w.rules.needs[n].odds[r - 1] + w.band[n]);
    return xs.length ? Math.max(...xs) : 0;
  }

  private warm(w: World, t: Team, r: number): boolean {
    if (t.band_known && t.needs.length) return this.oddsNow(w, t, r) >= 2;
    return this.g.warm;
  }

  accept_ally(): boolean {
    this.answers.push(this.g.allyteam);
    return this.g.allyteam;
  }

  private timing(w: World, t: Team): number {
    const s = this.sign(w, t);
    if (s) return s > 0 ? 1 : 2;
    return this.g.timing;
  }

  choose(w: World, t: Team, r: number): Action[] {
    const P = w.P, g = this.g;
    const acts: Action[] = [], used = new Set<string>();
    let budget = t.tokens;
    const add = (a: Action, cost = 0): boolean => {
      if (used.has(a[0]) || acts.length >= 3 || cost > budget || !w.legal(t, a)) return false;
      used.add(a[0]);
      acts.push(a);
      budget -= cost;
      return true;
    };
    const need = t.needs.length ? t.needs[0] : null;
    const oAlly = t.ally !== null ? w.teams[t.ally] : null;
    const have = (k: "P" | "S" | "A" | "C") => w.has(t, k, r) || (oAlly !== null && w.has(oAlly, k, r));

    // pivot when the test says slow route and a late need
    if (g.pivot && r === 2 && !t.pivoted && t.band_known && t.route_slow && need && w.band[need] < 0) {
      const alts = cfg(w.rules, t).nat.filter((p) => p !== t.path);
      if (alts.length) add(["Pivot", alts[0]], P.pivot_cost);
    }
    // position moves
    if (t.kind === "inc" && g.retire.includes(r) && t.legacy > 0) add(["Position", "retire"]);
    if (t.kind === "spin") {
      const src = g.raise[r - 1];
      if (src && !(src === "corp" && t.ally !== null)) {
        if (add(["Position", src]) && src !== "grant") budget += P.raise_amt[src];
      }
    }
    const deals = () => {
      if (need && g.bid > 0 && w.holders.includes(need) && !(need in t.contract) && !(need in w.landed) && w.eu_S(t, r)) {
        add(["Bid", need, g.bid], g.bid);
      }
      if (need && g.market && !w.holders.includes(need) && !(need in w.landed)) add(["Market", need], P.mm_cost);
    };
    if (g.test && !t.tested && r === 1) add(["Test"], t.kind === "spin" ? P.test_cost_spin : P.test_cost_inc);
    if (g.dealfirst) deals();
    // complements
    const tim = this.timing(w, t);
    for (const k of req(t)) {
      if (have(k)) continue;
      if (k === "S" && r < tim) continue;
      if (k === "P") {
        if ((g.mode.P ?? "build") === "ally") add(["Ally", "P"], P.ally_board_cost);
        else add(["Build", "P"], w.build_cost(t, "P"));
        continue;
      }
      if (k === "A" && !have("P")) continue;
      const mode = g.mode[k];
      if (mode === "build") add(["Build", k], w.build_cost(t, k));
      else if (mode === "rent") add(["Rent", k], P.rent_cost);
      else add(["Ally", k], P.ally_board_cost);
    }
    if (
      this.warm(w, t, r) &&
      ((t.comp.S === "own" && t.s_state !== "warm" && t.s_loc !== null) || (t.comp.S === "ally" && !t.ally_s_warm))
    ) {
      add(["Ready"], cfg(w.rules, t).ready_free && t.comp.S === "own" ? 0 : P.ready_cost);
    }
    if (!g.dealfirst) deals();
    if (g.scout && !t.scouted && r <= 2) add(["Scout"], P.scout_cost);
    if (g.allyteam && t.ally === null && t.known.length && !t.corp) {
      for (const j of [...t.known].sort((a, b) => a - b)) {
        const o = w.teams[j];
        if (o.failed || o.ally !== null || o.corp || !o.needs.some((n) => t.needs.includes(n))) continue;
        if (req(t).some((k) => w.has(o, k, r) && !have(k))) {
          add(["Ally", j]);
          break;
        }
      }
    }
    this.sent[r] = acts.map((a) => [...a] as Action);
    return acts;
  }
}
