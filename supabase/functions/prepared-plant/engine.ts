// The Prepared Plant: game engine, a line-for-line port of
// games/prepared-plant/reference/engine.py (v0.1). Every number comes from
// rules.json; nothing is hard-coded here. The Python file is the source of
// truth: when this file and it disagree, this file is wrong.
//
// Differences of form, not of rule:
// - A team's policy lives in World.pols[i], not on the team, so a team's state
//   is plain data that serialises to JSON.
// - Python sets are arrays here (holders, created, known); dicts are plain
//   objects, whose string keys keep insertion order as Python's do.
// - do_round is split into the named steps of STEPS, run in the same order,
//   so the facilitator console can apply one step at a time. Running every
//   step of a round is exactly engine.py's do_round.

import { Mulberry32 } from "./prng.ts";

// ------------------------------------------------------------------ rules

export type Key = "P" | "S" | "A" | "C";
export type Need = { name: string; odds: number[]; D: number; mandate: boolean; fixed?: boolean };
export type Pathway = {
  name: string;
  needs: string[];
  crop: boolean;
  slow: number;
  dayjob: number;
  pull_only?: boolean;
  platform?: boolean;
};
export type Company = {
  kind: "inc" | "spin";
  nat: string[];
  own: Record<string, string>;
  a_cost?: Record<string, number>;
  s_cost?: number;
  legacy_exp?: string[];
  mm_one?: string[];
  noncrop?: boolean;
  no_ip?: string[];
  ready_free?: boolean;
  feed_exempt?: boolean;
};
export type Params = {
  /** The ledger in euros: millions per token, and the rate for its net present value. No effect on play. */
  eur_per_token: number;
  discount_rate: number;
  start_inc: number;
  start_spin: number;
  legacy_units: number;
  legacy_income: number[];
  strand: number;
  retire_cost: number[];
  legacy_event_hit: number;
  soy_hit: number;
  cost_build: Record<Key, number>;
  rent_cost: number;
  rent_slots_S: number;
  rent_slots_C: number;
  rent_small_room: number; // up to this many tables, rent_slots_small lines of each kind
  rent_slots_small: number;
  test_cost_inc: number;
  test_cost_spin: number;
  scout_cost: number;
  ready_cost: number;
  pivot_cost: number;
  mm_cost: number;
  mm_pool_growth: number;
  contract_fee: number;
  contract_weight: number;
  band: number;
  carry_idle: number;
  carry_warm: number;
  crowd_threshold: number;
  crowd_cost: number;
  food_spike: number;
  drought_hit: number;
  ally_cut: number;
  ally_cut_ip: number;
  ally_board_cost: number;
  corp_cut: number;
  cap_floor: number;
  arch_capture: number;
  arch_std_penalty: number;
  ip_weight: number;
  multi_factor: number;
  dis_c_discount: number;
  late_share: number;
  final_share: number;
  market_income: number;
  market_income_needs_service: boolean;
  platform_landing: number;
  pull_open_factor: number;
  raise_amt: Record<string, number>;
  raise_charge: Record<string, number>;
  funding_window_bonus: number;
  us_offer: number;
  foreign_cost: number;
  success_T: number;
  vc_control_cut: number;
  hard_fail: boolean;
  one_contract: boolean;
};
export type Rules = {
  needs: Record<string, Need>;
  pathways: Record<string, Pathway>;
  companies: Record<string, Company>;
  params: Params;
  stances: string[];
  events: string[];
  actions: string[];
};

const REQ: readonly Key[] = ["P", "S", "A", "C"];
const REQ_PLATFORM: readonly Key[] = ["P", "S", "C"];

// An action as a team tables it: ["Build", "S"], ["Bid", "medicines", 2],
// ["Ally", 3] (another team, by index), ["Ready"].
export type Action = [string, ...(string | number)[]];

export interface Policy {
  readonly path: string;
  readonly stance: string;
  readonly accept_foreign: boolean;
  readonly accept_us: boolean;
  readonly key: string;
  choose(w: World, t: Team, r: number): Action[];
  scale_state(w: World, t: Team): string;
  accept_ally(w: World, me: Team, other: Team): boolean;
}

// ------------------------------------------------------------------ team

export type Comp = "own" | "rent" | "ally" | null;

export class Team {
  i: number;
  co: string;
  kind: "inc" | "spin";
  path = "";
  needs: string[] = [];
  crop = false;
  platform = false;
  stance: string;
  tokens: number;
  start: number;
  charge = 0.0;
  /** Every token that moves: [round (4 = the 2040 reckoning), category, item, amount]. */
  ledger: [number, string, string, number][] = [];
  failed = false;
  why = "";
  comp: Record<Key, Comp> = { P: null, S: null, A: null, C: null };
  a_ready: number | null = null;
  s_state: string | null = null;
  s_loc: string | null = null;
  rent_exp: Partial<Record<Key, number>> = {};
  n_ally_cut = 0;
  tested = false;
  band_known = false;
  route_slow = false;
  scouted = false;
  known: number[] = [];
  legacy: number;
  retired_units = 0;
  brownfield = 0;
  raises: string[] = [];
  vc: boolean | "control" = false;
  corp = false;
  found = false;
  grant_pending = 0;
  contract: Record<string, number> = {};
  mm_start: Record<string, number> = {};
  ally: number | null = null;
  pivoted = false;
  log: string[][] = [[], [], []];
  paid = 0.0;
  ready_at_landing: Record<string, string> = {};
  income = 0.0;
  acted_public = false;
  inventor = false;
  ally_s_warm = false;
  n_served = 0;

  constructor(i: number, co: string, pol: Policy, rules: Rules, rng: Mulberry32) {
    const P = rules.params;
    this.i = i;
    this.co = co;
    this.kind = rules.companies[co].kind;
    this.tokens = this.kind === "inc" ? P.start_inc : P.start_spin;
    this.start = this.tokens;
    this.stance = pol.stance;
    this.legacy = this.kind === "inc" ? P.legacy_units : 0;
    setPath(this, pol.path, rules, rng, false);
  }
}

export function cfg(rules: Rules, t: Team): Company {
  return rules.companies[t.co];
}

export function setPath(t: Team, path: string, rules: Rules, rng: Mulberry32, keepS = true): void {
  t.path = path;
  const pw = rules.pathways[path];
  const c = cfg(rules, t);
  t.needs = pw.needs;
  t.platform = pw.platform ?? false;
  t.crop = pw.crop && !(c.noncrop ?? false);
  const own = c.own[path] ?? "";
  const sKeep = keepS && t.comp.S === "own";
  t.comp = {
    P: own.includes("P") ? "own" : null,
    S: sKeep ? "own" : null,
    A: own.includes("A") ? "own" : null,
    C: own.includes("C") ? "own" : null,
  };
  t.a_ready = own.includes("A") ? 0 : null;
  t.inventor = own.includes("P") && !(c.no_ip ?? []).includes(path);
  t.ally_s_warm = false;
  if (!sKeep) {
    t.s_state = null;
    t.s_loc = null;
  }
  t.rent_exp = {};
  t.n_ally_cut = 0;
  t.route_slow = rng.random() < pw.slow;
  t.tested = false;
  t.band_known = false;
}

export function req(t: Team): readonly Key[] {
  return t.platform ? REQ_PLATFORM : REQ;
}

export function capture(t: Team, P: Params): number {
  let cap: number;
  if (t.stance === "ARC") {
    cap = P.arch_capture;
  } else {
    const cut = t.stance === "IP" && t.inventor ? P.ally_cut_ip : P.ally_cut;
    cap = 1.0 - cut * t.n_ally_cut;
  }
  if (t.corp) cap -= P.corp_cut;
  if (t.vc === "control") cap -= P.vc_control_cut;
  return Math.max(P.cap_floor, cap);
}

function addOnce<T>(xs: T[], x: T): void {
  if (!xs.includes(x)) xs.push(x);
}

function overlaps(a: string[], b: string[]): boolean {
  return a.some((x) => b.includes(x));
}

// ------------------------------------------------------------------ round steps

// One round, resolved in engine.py's fixed order. The console shows these
// names and applies them one at a time.
export const STEPS = [
  "events", // immediate effects of the round's event, and its offers
  "choose", // the actions each team tabled, filtered by stance and deduplicated
  "pivots", // pivots and position moves (retire a legacy unit, raise money)
  "builds", // builds, allies with board firms, readying, then rentals
  "alliances", // team alliances
  "bids", // mandate bids, only for a need the team's pathway serves
  "market", // making a market
  "intel", // tests and scouts; public moves become known
  "shocks", // dice for each need, surge and late payouts, the platform
  "upkeep", // carrying costs, contract fees, crowding, legacy income
  "grants", // grants raised last round arrive
  "strings", // VC control and bankruptcy
] as const;
export type Step = typeof STEPS[number];

// What a round carries from one step to the next.
export type RoundCtx = {
  r: number;
  ev: string;
  odds_mod: Record<string, number>;
  alive: number[];
  choices: Record<number, Action[]>;
  newly: string[];
  dice: Record<string, { odds: number; die: number }>; // the shocks step's throws, for the console
  next: number; // index into STEPS of the step still to apply
};

// How the round's event moves this round's odds (in sixths). Public: the event
// is on the wall from the start of Plan.
export function eventOddsMod(ev: string): Record<string, number> {
  if (ev === "gas") return { nitrogen: 1 };
  if (ev === "drought") return { food: 1 };
  return {};
}

// Plant and channel lines to rent in a room of this many tables.
export function rentSlots(P: Params, tables: number): { S: number; C: number } {
  return tables <= P.rent_small_room ? { S: P.rent_slots_small, C: P.rent_slots_small } : { S: P.rent_slots_S, C: P.rent_slots_C };
}

// ------------------------------------------------------------------ world

export class World {
  rules: Rules;
  P: Params;
  rng: Mulberry32;
  pols: Policy[];
  teams: Team[];
  band: Record<string, number>;
  landed: Record<string, number> = {};
  holders: string[];
  created: string[] = [];
  deck: string[];
  events: string[] = [];
  slots_S: number;
  slots_C: number;
  standard: Record<string, number> = {}; // pathway -> team index that set the standard (architectural)
  public_path: Record<string, string> = {};
  round = 0;
  reckoned = false;
  landing_log: [string, number, number][] = [];

  constructor(specs: [string, Policy][], rules: Rules, rng: Mulberry32) {
    this.rules = rules;
    this.P = rules.params;
    this.rng = rng;
    this.pols = specs.map(([, pol]) => pol);
    this.teams = specs.map(([co, pol], i) => new Team(i, co, pol, rules, rng));
    this.band = {};
    for (const [n, v] of Object.entries(rules.needs)) {
      this.band[n] = !v.fixed ? rng.choice([1, -1]) * this.P.band : 0;
    }
    this.holders = Object.entries(rules.needs).filter(([, v]) => v.mandate).map(([n]) => n);
    this.deck = [...rules.events];
    rng.shuffle(this.deck);
    ({ S: this.slots_S, C: this.slots_C } = rentSlots(this.P, specs.length));
  }

  // ---------------------------------------------------------------- helpers
  has(x: Team, k: Key, r: number): boolean {
    const c = x.comp[k];
    if (c === null) return false;
    if (c === "rent") return (x.rent_exp[k] ?? 0) >= r;
    if (k === "S" && c === "own") return x.s_loc !== null;
    if (k === "A") return x.a_ready !== null && x.a_ready <= r;
    return true;
  }

  has_S(x: Team, r: number): boolean {
    return this.has(x, "S", r);
  }

  complete(t: Team, r: number): boolean {
    const o = t.ally !== null ? this.teams[t.ally] : null;
    for (const k of req(t)) {
      if (!(this.has(t, k, r) || (o !== null && this.has(o, k, r)))) return false;
    }
    return true;
  }

  s_ready_now(t: Team, r: number): boolean {
    const one = (x: Team) => {
      const c = x.comp.S;
      if (c === "own") return x.s_loc !== null && (x.s_state === "idle" || x.s_state === "warm");
      if (c === "rent") return (x.rent_exp.S ?? 0) >= r;
      return c === "ally" && x.ally_s_warm;
    };
    if (one(t)) return true;
    return t.ally !== null && one(this.teams[t.ally]);
  }

  eu_S(t: Team, r: number): boolean {
    if (t.comp.S === "own") return t.s_loc === "eu";
    if (t.comp.S === "rent") return (t.rent_exp.S ?? 0) >= r;
    return false;
  }

  // Stance constraints and once-per-game limits.
  legal(t: Team, a: Action): boolean {
    const kind = a[0];
    const s = t.stance;
    const board = typeof a[1] === "string" && ["P", "S", "A", "C"].includes(a[1]);
    if (kind === "Build" && s === "IP" && (a[1] === "S" || a[1] === "C")) return false;
    if (kind === "Rent" && (s === "ARC" || (s === "VCH" && a[1] === "S"))) return false;
    if (kind === "Ally" && board) {
      if (s === "ARC" || s === "DIS" || (s === "VCH" && a[1] === "S") || (s === "IP" && a[1] === "P")) return false;
    }
    if (kind === "Ally" && typeof a[1] === "number" && (s === "ARC" || s === "DIS")) return false;
    if (kind === "Pivot" && (t.pivoted || t.found)) return false;
    return true;
  }

  /** Every token movement goes through here. cat is capex, opex, revenue, financing or adjustment. */
  book(t: Team, amt: number, cat: string, item: string): void {
    t.tokens += amt;
    if (amt) t.ledger.push([this.reckoned ? 4 : this.round, cat, item, amt]);
  }

  pay(t: Team, amt: number, cat: string, item: string): void {
    this.book(t, -amt, cat, item);
  }

  // ---------------------------------------------------------------- game
  play(): Team[] {
    for (const r of [1, 2, 3]) {
      this.round = r;
      this.do_round(r);
    }
    this.reckoning();
    return this.teams;
  }

  do_round(r: number): void {
    const ctx = this.beginRound(r);
    while (ctx.next < STEPS.length) this.applyStep(ctx);
  }

  beginRound(r: number): RoundCtx {
    return { r, ev: "", odds_mod: {}, alive: [], choices: {}, newly: [], dice: {}, next: 0 };
  }

  // Applies the next step of the round and returns its name.
  applyStep(ctx: RoundCtx): Step {
    const step = STEPS[ctx.next];
    this[`step_${step}` as `step_${Step}`](ctx);
    ctx.next++;
    return step;
  }

  private alive(ctx: RoundCtx): Team[] {
    return ctx.alive.map((i) => this.teams[i]);
  }

  step_events(ctx: RoundCtx): void {
    const { P } = this;
    const r = ctx.r;
    const ev = this.deck[r - 1];
    ctx.ev = ev;
    this.events.push(ev);
    ctx.alive = this.teams.filter((t) => !t.failed).map((t) => t.i);
    const alive = this.alive(ctx);
    // events: immediate effects and offers
    if (ev === "abroad") {
      for (const t of alive) {
        const c = cfg(this.rules, t);
        if ((c.legacy_exp ?? []).includes("abroad")) this.book(t, -P.legacy_event_hit * t.legacy, "opex", "event:" + ev);
        if (t.comp.S === null && this.pols[t.i].accept_foreign && !t.raises.includes("grant") && t.tokens >= P.foreign_cost) {
          this.pay(t, P.foreign_cost, "capex", "foreign_plant");
          t.comp.S = "own";
          t.s_loc = "foreign";
          t.s_state = this.pols[t.i].scale_state(this, t);
          t.log[r - 1].push("Event:foreignS");
        }
      }
    } else if (ev === "export") {
      for (const t of alive) {
        if (t.comp.S === "own" && t.s_loc === "foreign") {
          t.comp.S = null;
          t.s_loc = null;
          t.s_state = null;
          t.log[r - 1].push("Event:lostS");
        }
      }
    } else if (ev === "gas" || ev === "carbon") {
      for (const t of alive) {
        if ((cfg(this.rules, t).legacy_exp ?? []).includes(ev)) this.book(t, -P.legacy_event_hit * t.legacy, "opex", "event:" + ev);
      }
      if (ev === "gas") ctx.odds_mod = eventOddsMod(ev);
    } else if (ev === "drought") {
      for (const t of alive) {
        if (t.crop && this.has_S(t, r) && !cfg(this.rules, t).feed_exempt) this.pay(t, P.drought_hit, "opex", "event:drought");
      }
      ctx.odds_mod = eventOddsMod(ev);
    } else if (ev === "us") {
      for (const t of alive) {
        if (t.comp.S === "own" && t.s_loc === "eu" && this.pols[t.i].accept_us && !t.raises.includes("grant")) {
          t.s_loc = "us";
          this.book(t, P.us_offer, "financing", "us_offer");
          t.contract = {};
          t.log[r - 1].push("Event:movedUS");
        }
      }
    }
  }

  step_choose(ctx: RoundCtx): void {
    const r = ctx.r;
    for (const t of this.alive(ctx)) {
      const acts = this.pols[t.i].choose(this, t, r).filter((a) => this.legal(t, a));
      const seen = new Set<string>(), uniq: Action[] = [];
      for (const a of acts) {
        if (!seen.has(a[0])) {
          seen.add(a[0]);
          uniq.push(a);
        }
      }
      ctx.choices[t.i] = uniq.slice(0, 3);
      for (const a of uniq.slice(0, 3)) {
        t.log[r - 1].push(a[0] + (a.length > 1 ? "(" + String(a[1]) + ")" : ""));
      }
    }
  }

  // resolve: pivots and position moves
  step_pivots(ctx: RoundCtx): void {
    const { P, rng } = this;
    const { r, ev } = ctx;
    for (const t of this.alive(ctx)) {
      for (const a of ctx.choices[t.i]) {
        if (a[0] === "Pivot" && !t.pivoted && !t.found && t.tokens >= P.pivot_cost) {
          this.pay(t, P.pivot_cost, "capex", "pivot");
          t.pivoted = true;
          if (t.ally !== null) {
            this.teams[t.ally].ally = null;
            t.ally = null;
          }
          t.contract = {};
          setPath(t, a[1] as string, this.rules, rng);
        } else if (a[0] === "Position") {
          if (t.kind === "inc" && t.legacy > 0 && t.tokens >= P.retire_cost[r - 1]) {
            this.pay(t, P.retire_cost[r - 1], "opex", "retire");
            t.legacy -= 1;
            t.retired_units += 1;
            t.brownfield += 1;
            t.acted_public = true;
          } else if (t.kind === "spin") {
            const src = a[1] as string;
            let amt = P.raise_amt[src];
            t.raises.push(src);
            if (src === "grant" && ev === "window") amt += P.funding_window_bonus;
            t.charge += amt * P.raise_charge[src];
            t.acted_public = true;
            if (src === "vc") {
              t.vc = t.vc || true; // raising again does not buy control back
              this.book(t, amt, "financing", "raise:vc");
            } else if (src === "corp") {
              t.corp = true;
              this.book(t, amt, "financing", "raise:corp");
            } else if (src === "found") {
              t.found = true;
              this.book(t, amt, "financing", "raise:found");
            } else if (src === "grant") {
              t.grant_pending += amt;
            }
          }
        }
      }
    }
  }

  // builds, allies with board firms, rents
  step_builds(ctx: RoundCtx): void {
    const { P, rng } = this;
    const { r, ev } = ctx;
    const rent_req: Record<"S" | "C", Team[]> = { S: [], C: [] };
    for (const t of this.alive(ctx)) {
      for (const a of ctx.choices[t.i]) {
        const kind = a[0];
        if (kind === "Build") {
          const k = a[1] as Key;
          const cost = this.build_cost(t, k);
          if (t.comp[k] === null && t.tokens >= cost) {
            this.pay(t, cost, "capex", "build:" + k);
            t.comp[k] = "own";
            t.acted_public = t.acted_public || k === "S" || k === "A";
            if (k === "S") {
              t.s_loc = "eu";
              t.s_state = this.pols[t.i].scale_state(this, t);
              if (t.brownfield > 0 && t.kind === "inc") t.brownfield -= 1;
            }
            if (k === "A") {
              let delay = t.route_slow && !t.tested ? 1 : 0;
              if (ev === "regdelay" && !t.tested) delay += 1;
              t.a_ready = r + delay;
              if (t.stance === "ARC" && !(t.path in this.standard)) this.standard[t.path] = t.i;
            }
          }
        } else if (kind === "Rent") {
          const k = a[1] as "S" | "C";
          if (t.tokens >= P.rent_cost) rent_req[k].push(t);
        } else if (kind === "Ally" && typeof a[1] === "string" && ["P", "S", "A", "C"].includes(a[1])) {
          const k = a[1] as Key;
          if (t.comp[k] === null && t.tokens >= P.ally_board_cost) {
            this.pay(t, P.ally_board_cost, "capex", "partner:" + k);
            t.comp[k] = "ally";
            t.n_ally_cut += 1;
            if (k === "A") t.a_ready = r;
          }
        } else if (kind === "Ready") {
          const cost = cfg(this.rules, t).ready_free ? 0 : P.ready_cost;
          if (t.comp.S === "own" && t.s_loc !== null && t.tokens >= cost) {
            this.pay(t, cost, "opex", "ready");
            t.s_state = "warm";
          } else if (t.comp.S === "ally" && t.tokens >= P.ready_cost) {
            this.pay(t, P.ready_cost, "opex", "ready");
            t.ally_s_warm = true;
          }
        }
      }
    }
    for (const [k, cap] of [["S", this.slots_S], ["C", this.slots_C]] as ["S" | "C", number][]) {
      const active = (x: Team) => x.comp[k] === "rent" && (x.rent_exp[k] ?? 0) >= r;
      const used = this.teams.filter(active).length;
      let free = cap - used;
      const reqs = rent_req[k].filter((x) => !active(x));
      const renew = rent_req[k].filter((x) => !reqs.includes(x));
      for (const x of renew) { // renewing an active rental keeps the slot
        this.pay(x, P.rent_cost, "opex", "rent:" + k);
        x.rent_exp[k] = r + 1;
      }
      rng.shuffle(reqs);
      for (const x of reqs) {
        if (free > 0 && (x.comp[k] === null || x.comp[k] === "rent")) {
          this.pay(x, P.rent_cost, "opex", "rent:" + k);
          x.comp[k] = "rent";
          x.rent_exp[k] = r + 1;
          free -= 1;
        } else {
          x.log[r - 1].push("RentFailed");
        }
      }
    }
  }

  // team alliances
  step_alliances(ctx: RoundCtx): void {
    const r = ctx.r;
    const offers: [Team, number][] = [];
    for (const t of this.alive(ctx)) {
      for (const a of ctx.choices[t.i]) {
        if (a[0] === "Ally" && typeof a[1] === "number") offers.push([t, a[1]]);
      }
    }
    for (const [t, j] of offers) {
      const o = this.teams[j];
      if (t.ally === null && o.ally === null && !o.failed && !t.corp && !o.corp && this.pols[o.i].accept_ally(this, o, t)) {
        t.ally = o.i;
        o.ally = t.i;
        t.log[r - 1].push("Allied");
        o.log[r - 1].push("AlliedWith");
      }
    }
  }

  // bids
  step_bids(ctx: RoundCtx): void {
    const { P, rng } = this;
    const r = ctx.r;
    const bids: Record<string, [number, number, Team][]> = {};
    for (const t of this.alive(ctx)) {
      for (const a of ctx.choices[t.i]) {
        if (a[0] === "Bid") {
          const n = a[1] as string, amt = a[2] as number;
          if (
            t.needs.includes(n) && this.holders.includes(n) && !(n in this.landed) && !(n in t.contract) && this.eu_S(t, r) && t.tokens >= amt &&
            !(P.one_contract && Object.keys(t.contract).length > 0)
          ) {
            (bids[n] ??= []).push([amt, rng.random(), t]);
          }
        }
      }
    }
    for (const [n, lst] of Object.entries(bids)) {
      lst.sort((x, y) => (y[0] - x[0]) || (x[1] - y[1]));
      const [amt, , w] = lst[0];
      this.pay(w, amt, "opex", "bid");
      w.contract[n] = r;
      w.acted_public = true;
      w.log[r - 1].push("WonBid");
    }
  }

  // make the market: the maker holds its contract only if its pathway serves the need
  step_market(ctx: RoundCtx): void {
    const P = this.P;
    const r = ctx.r;
    for (const t of this.alive(ctx)) {
      for (const a of ctx.choices[t.i]) {
        if (a[0] === "Market") {
          const n = a[1] as string;
          if (this.holders.includes(n) || n in this.landed || t.tokens < P.mm_cost) continue;
          this.pay(t, P.mm_cost, "opex", "market");
          t.acted_public = true;
          const one = (cfg(this.rules, t).mm_one ?? []).includes(n);
          if (one || t.mm_start[n] === r - 1) {
            addOnce(this.holders, n);
            addOnce(this.created, n);
            if (t.needs.includes(n) && !(P.one_contract && Object.keys(t.contract).length > 0)) t.contract[n] = r;
            t.log[r - 1].push("MarketMade");
          } else {
            t.mm_start[n] = r;
          }
        }
      }
    }
  }

  // tests and scouts (information arrives at end of round)
  step_intel(ctx: RoundCtx): void {
    const P = this.P;
    const alive = this.alive(ctx);
    for (const t of alive) {
      for (const a of ctx.choices[t.i]) {
        if (a[0] === "Test") {
          const cost = t.kind === "spin" ? P.test_cost_spin : P.test_cost_inc;
          if (t.tokens >= cost) {
            this.pay(t, cost, "opex", "test");
            t.tested = true;
            t.band_known = true;
          }
        } else if (a[0] === "Scout" && t.tokens >= P.scout_cost) {
          this.pay(t, P.scout_cost, "opex", "scout");
          t.scouted = true;
          for (const o of this.teams) {
            if (o.i !== t.i && (o.path === t.path || overlaps(o.needs, t.needs))) addOnce(t.known, o.i);
          }
        }
      }
    }
    for (const t of alive) {
      if (t.acted_public) {
        for (const o of this.teams) {
          if (o.i !== t.i && (o.path === t.path || overlaps(o.needs, t.needs))) addOnce(o.known, t.i);
        }
      }
    }
  }

  // shocks
  step_shocks(ctx: RoundCtx): void {
    const { P, rng } = this;
    const r = ctx.r;
    const alive = this.alive(ctx);
    const newly: string[] = [];
    for (const [n, v] of Object.entries(this.rules.needs)) {
      if (n in this.landed) continue;
      let o = v.odds[r - 1] + this.band[n] + (ctx.odds_mod[n] ?? 0);
      o = Math.max(0, Math.min(6, o));
      const die = rng.randint(1, 6);
      ctx.dice[n] = { odds: o, die };
      if (die <= o) {
        this.landed[n] = r;
        newly.push(n);
      }
    }
    ctx.newly = newly;
    for (const n of newly) this.payout_surge(n, r);
    for (const [n, lr] of Object.entries(this.landed)) {
      if (lr === r - 1) this.payout_late(n, r);
    }
    // platform pathway earns when anything lands
    if (newly.length) {
      const customers = alive.filter((o) => !o.platform && this.complete(o, r)).length;
      for (const t of alive) {
        if (t.platform && this.complete(t, r) && customers) {
          const amt = P.platform_landing * customers * capture(t, P);
          t.income += amt;
          this.book(t, amt, "revenue", "platform");
          t.ready_at_landing.platform = "served";
        }
      }
    }
  }

  // upkeep
  step_upkeep(ctx: RoundCtx): void {
    const P = this.P;
    const r = ctx.r;
    const alive = this.alive(ctx);
    const crop_users = alive.filter((t) => t.crop && this.has_S(t, r) && !cfg(this.rules, t).feed_exempt);
    const crowd = crop_users.length >= P.crowd_threshold;
    for (const t of alive) {
      if (t.comp.S === "own" && t.s_loc !== null) {
        if (t.s_state === "idle") this.pay(t, P.carry_idle, "opex", "carry_idle");
        else if (t.s_state === "dayjob") this.book(t, this.rules.pathways[t.path].dayjob, "revenue", "dayjob");
        else if (t.s_state === "warm") this.pay(t, P.carry_warm, "opex", "carry_warm"); // v0.2: a warm plant earns no day job and carries its cost
      }
      for (const n of Object.keys(t.contract)) {
        if (!(n in this.landed) || this.landed[n] > r) this.book(t, P.contract_fee, "revenue", "contract_fee");
      }
      if (crop_users.includes(t)) {
        if (crowd) this.pay(t, P.crowd_cost, "opex", "crowd");
        if ("food" in this.landed && this.landed.food <= r) this.pay(t, P.food_spike, "opex", "food_spike");
      }
      if (t.kind === "inc") {
        this.book(t, P.legacy_income[r - 1] * t.legacy, "revenue", "legacy");
        if ((cfg(this.rules, t).legacy_exp ?? []).includes("foodland") && ctx.newly.includes("food")) {
          this.pay(t, P.soy_hit * t.legacy, "opex", "event:soy");
        }
      }
    }
  }

  // grants arrive at the end of the round after they were raised
  step_grants(ctx: RoundCtx): void {
    const r = ctx.r;
    for (const t of this.alive(ctx)) {
      if (t.grant_pending && t.raises.includes("grant") && !t.log[r - 1].includes("Position(grant)")) {
        this.book(t, t.grant_pending, "financing", "raise:grant");
        t.grant_pending = 0;
      }
    }
  }

  // strings and bankruptcy
  step_strings(ctx: RoundCtx): void {
    const P = this.P;
    const r = ctx.r;
    for (const t of this.alive(ctx)) {
      if (r === 2 && t.vc && !this.has_S(t, r)) {
        if (P.hard_fail) {
          t.failed = true;
          t.why = "VC took control";
        } else {
          t.vc = "control";
        }
      }
      if (t.tokens < 0 && P.hard_fail) {
        t.failed = true;
        t.why = "Ran out of cash";
      }
    }
  }

  build_cost(t: Team, k: Key): number {
    const P = this.P;
    const c0 = cfg(this.rules, t);
    let c = P.cost_build[k];
    if (k === "S") {
      c = c0.s_cost ?? c;
      if (t.kind === "inc" && t.brownfield > 0) c -= 1;
    }
    if (k === "A") {
      c = c0.a_cost?.[t.path] ?? c;
      const std = this.standard[t.path];
      if (std !== undefined && std !== t.i) c += P.arch_std_penalty;
    }
    if (k === "C" && t.stance === "DIS") c -= P.dis_c_discount;
    return Math.max(0, c);
  }

  // ---------------------------------------------------------------- payouts
  units_for(n: string, pred: (t: Team) => boolean): [Team, Team | null][] {
    const seen = new Set<number>(), units: [Team, Team | null][] = [];
    for (const t of this.teams) {
      if (t.failed || !t.needs.includes(n) || seen.has(t.i)) continue;
      if (pred(t)) {
        seen.add(t.i);
        if (t.ally !== null && this.teams[t.ally].needs.includes(n)) {
          seen.add(t.ally);
          units.push([t, this.teams[t.ally]]);
        } else {
          units.push([t, null]);
        }
      }
    }
    return units;
  }

  weight(unit: [Team, Team | null], n: string, same_path_count: Record<string, number>): number {
    const P = this.P;
    const [a, b] = unit;
    let w = n in a.contract || (b !== null && n in b.contract) ? P.contract_weight : 1;
    if (a.stance === "IP" && a.inventor && (same_path_count[a.path] ?? 0) > 1) w *= P.ip_weight;
    return w;
  }

  distribute(n: string, pool: number, units: [Team, Team | null][], tag: string): void {
    const P = this.P;
    if (!units.length || pool <= 0) return;
    const cnt: Record<string, number> = {};
    for (const [a] of units) cnt[a.path] = (cnt[a.path] ?? 0) + 1;
    const ws = units.map((u) => this.weight(u, n, cnt));
    const tot = ws.reduce((s, w) => s + w, 0);
    units.forEach(([a, b], i) => {
      const share = pool * ws[i] / tot;
      const members = b === null ? [a] : [a, b];
      for (const m of members) {
        let s = share / members.length * capture(m, P);
        if (m.n_served > 0 && m.needs.length > 1) s *= P.multi_factor;
        if (this.rules.pathways[m.path].pull_only && !(n in m.contract)) s *= P.pull_open_factor;
        this.book(m, s, "revenue", "payout:" + n + ":" + tag);
        m.income += s;
        m.ready_at_landing[n] = tag;
        m.n_served += 1;
      }
    });
  }

  /** A made market is a bigger market, for every team that serves it, not only its maker. */
  pool(n: string): number {
    const D = this.rules.needs[n].D;
    return this.created.includes(n) ? D * (1 + this.P.mm_pool_growth) : D;
  }

  payout_surge(n: string, r: number): void {
    const units = this.units_for(n, (t) => this.complete(t, r) && this.s_ready_now(t, r));
    this.landing_log.push([n, r, units.length]);
    this.distribute(n, this.pool(n), units, "surge");
  }

  payout_late(n: string, r: number): void {
    const units = this.units_for(n, (t) => this.complete(t, r) && !(n in t.ready_at_landing));
    this.distribute(n, this.pool(n) * this.P.late_share, units, "late");
  }

  reckoning(): void {
    const P = this.P;
    const r = 4;
    this.reckoned = true;
    const alive = this.teams.filter((t) => !t.failed);
    for (const t of alive) {
      if (t.grant_pending) {
        this.book(t, t.grant_pending, "financing", "raise:grant");
        t.grant_pending = 0;
      }
    }
    for (const [n, lr] of Object.entries(this.landed)) {
      if (lr === 3) this.payout_late(n, r);
    }
    for (const n of Object.keys(this.rules.needs)) {
      if (!(n in this.landed)) {
        const units = this.units_for(n, (t) => this.complete(t, r));
        this.landing_log.push([n, 4, units.length]);
        this.distribute(n, this.pool(n) * P.final_share, units, "final");
        this.landed[n] = 4;
      }
    }
    for (const t of alive) {
      const served_early = Object.values(t.ready_at_landing).some((v) => v === "surge" || v === "late" || v === "served");
      if (this.complete(t, r) && (served_early || !P.market_income_needs_service)) {
        const inc = P.market_income * capture(t, P);
        this.book(t, inc, "revenue", "market_income");
        t.income += inc;
      }
      this.pay(t, P.strand * t.legacy, "opex", "strand");
    }
    for (const t of this.teams) {
      // owed to investors: no token moves during play, but it is a 2040 outflow, so the ledger sums to the value
      if (t.charge) t.ledger.push([4, "financing", "repay", -t.charge]);
    }
  }

  results() {
    const P = this.P;
    return this.teams.map((t) => {
      const value = t.tokens - t.start - t.charge;
      const ok = !t.failed && value >= P.success_T && Object.keys(t.ready_at_landing).length > 0;
      return {
        co: t.co,
        path: t.path,
        stance: t.stance,
        value,
        ok,
        failed: t.failed,
        why: t.why,
        log: t.log,
        ready: { ...t.ready_at_landing },
        pol: this.pols[t.i].key,
        ledger: t.ledger,
      };
    });
  }
}
