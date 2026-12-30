// The Prepared Plant: a room as data, and what each role may see of it.
// Pure: no database, no HTTP. The handler loads a room's rows into a Bundle,
// replays the engine from seed + seals + submissions + overrides, and answers
// with one of the three views below. The engine state is never trusted from
// storage: every answer is recomputed, so any round can be replayed and must
// come out the same.

import { teamRecap, wallRecap } from "./recap.ts";
import { companyOf, raiseTerms } from "./company.ts";
import { finalOf, wallFinal } from "./story.ts";
import { allianceNote, allyNote, bidNote, leanNote, leanSize, pathwayNote, plantNotes, stanceNote } from "./explain.ts";
import { type Action, eventOddsMod, type Key, type Policy, rentSlots, type RoundCtx, type Rules, STEPS, type Team, World } from "./engine.ts";
import { Bot, type BotKind, genesFor } from "./bots.ts";
import { CHARACTER_NAMES, isCharacter, lineFor, publicMoves } from "./characters.ts";
import { Mulberry32 } from "./prng.ts";

export const YEARS = [2029, 2033, 2037, 2040]; // R1, R2, R3, the reckoning
export const SEATS4 = ["tech", "ops", "market", "finance"] as const;
export const SEAT_NAMES: Record<string, string> = { tech: "Technology", ops: "Operations", market: "Market and policy", finance: "Finance" };
export const BOARD = ["P", "S", "A", "C"];
export const SOURCES = ["vc", "corp", "grant", "found"];

// 3-player teams merge Finance into Market.
export function seatsFor(size: number): string[] {
  return size === 3 ? SEATS4.slice(0, 3) : [...SEATS4];
}

// The lead rotates each round, in seat order.
export function leadFor(size: number, round: number): string {
  const s = seatsFor(size);
  return s[(Math.max(1, round) - 1) % s.length];
}

// Who tables which card. Each seat holds one family of decisions; a 3-player
// team's Market and policy seat also holds Finance's. Cards use the engine's
// action names: Position is Retire for an incumbent, Raise for a spin-out.
export const SEAT_CARDS: Record<string, string[]> = {
  tech: ["Test", "Scout", "Pivot"],
  ops: ["Build", "Rent", "Ready"],
  market: ["Bid", "Ally", "Market"],
  finance: ["Position"],
};

export function cardOwner(size: number, card: string): string {
  const s = Object.keys(SEAT_CARDS).find((k) => SEAT_CARDS[k].includes(card)) ?? "tech";
  return size === 3 && s === "finance" ? "market" : s;
}

// The companies as the screens name them (the rules use short keys).
export const COMPANY_NAMES: Record<string, string> = {
  Halvoy: "Halvøy Nitrogen", Kaldvik: "Kaldvik", Aldersund: "Aldersund Pharma", Fjordmark: "Fjordmark Cooperative",
  Nodula: "Nodula Bio", Grundstof: "Grundstof Bio", Methanor: "Methanor", Switchyard: "Switchyard",
};
export const STANCE_NAMES: Record<string, string> = { IP: "Intellectual property", VCH: "Value chain", DIS: "Disruption", ARC: "Architectural" };
export const COMP_NAMES: Record<string, string> = { P: "Product", S: "Plant", A: "Approval", C: "Channel" };
export const SOURCE_NAMES: Record<string, string> = { vc: "VC", corp: "Corporate", grant: "Grant", found: "Foundation" };
export const NEED_SHORT: Record<string, string> = {
  food: "Food", nitrogen: "Nitrogen", pandemic: "Pandemic", medicines: "Critical medicines", aviation: "Aviation fuel", water: "Water",
};
// Who buys under a mandate, as the wall names them.
export const MANDATE_HOLDERS: Record<string, string> = { pandemic: "health agency", medicines: "medicines agency", aviation: "fuel suppliers" };
export const FAMILY: Record<string, string> = {
  Build: "build", Rent: "build", Test: "learn", Scout: "learn", Bid: "deal", Ally: "deal", Market: "deal",
  Ready: "steer", Position: "steer", Pivot: "pivot",
};

// The event of the round in one or two sentences, with the numbers from the rules.
// `here` is the companies in the room: the text names only those.
export function eventText(rules: Rules, ev: string, here: string[]): { title: string; text: string } {
  const P = rules.params;
  const hit = (exp: string) => here.filter((k) => (rules.companies[k].legacy_exp ?? []).includes(exp)).map((k) => COMPANY_NAMES[k] ?? k);
  const who = (exp: string) => {
    const xs = hit(exp);
    return xs.length ? `${xs.join(" and ")} ${xs.length > 1 ? "lose" : "loses"}` : "No company here loses";
  };
  switch (ev) {
    case "abroad":
      return { title: "A plant abroad", text: `A team without a plant may take one abroad for ${P.foreign_cost}, unless it raised a grant. ${who("abroad")} ${P.legacy_event_hit} per legacy unit.` };
    case "export":
      return { title: "Export controls", text: "Plants abroad are lost." };
    case "gas":
      return { title: "Gas price shock", text: `Nitrogen odds +1 this round. ${who("gas")} ${P.legacy_event_hit} per legacy unit.` };
    case "carbon":
      return { title: "Carbon price", text: `${who("carbon")} ${P.legacy_event_hit} per legacy unit.` };
    case "drought":
      return { title: "Drought", text: `Food odds +1 this round. Crop-fed plants pay ${P.drought_hit}.` };
    case "regdelay":
      return { title: "Regulatory delay", text: "An approval filed this round arrives a round later, unless the team has tested." };
    case "us":
      return { title: "A US offer", text: `An EU plant may move to the US for +${P.us_offer}, unless it raised a grant. It loses its contracts.` };
    case "window":
      return { title: "Funding window", text: `A grant raised this round pays ${P.funding_window_bonus} more.` };
  }
  return { title: ev, text: "" };
}

// ------------------------------------------------------------------ rows

export type Phase = "setup" | "plan" | "locked" | "resolving" | "resolved" | "done";

export type RoomRow = {
  id: string;
  name: string;
  seed: number;
  salt: string;
  phase: Phase;
  round: number; // 0 in setup, then 1..3
  applied: number; // steps of `round` applied, 0..STEPS.length
  plan_minutes: number;
  version: number;
  created_at: string;
};
export type TeamRow = {
  room_id: string;
  id: string;
  name: string;
  company: string;
  size: number;
  ord: number;
  paths?: string[] | null; // the pathways this room offers the team; none set: all of the company's
  path: string | null;
  stance: string | null;
  sealed_at: string | null;
  bot?: BotKind | null; // a bot table: it seals at create and plays inside the replay
};
export type SeatRow = { room_id: string; team_id: string; seat: string; device: string; joined_at: string };
export type RoundRow = {
  room_id: string;
  round: number;
  opened_at: string;
  deadline: string;
  locked_at: string | null;
  steps: Snapshot[]; // the engine's state after each applied step, as the console applied it
};
// One card as a seat tables it. target: complement, need, money source, pathway or team id.
export type Card = { seat: string; card: string; target?: string; amount?: number };
export type SubmissionRow = {
  room_id: string;
  team_id: string;
  round: number;
  cards: Card[];
  plant_state: "idle" | "dayjob";
  foreign: boolean; // take the event's foreign plant offer
  us: boolean; // take the event's US offer
  allies: string[]; // teams this team accepts an alliance from, this round
  by: string; // the seat that sent it, or "facilitator"
  at: string;
};
export type EstimateRow = { room_id: string; team_id: string; round: number; seat: string; value: number; facts: string[]; at: string };
export type TapRow = { room_id: string; team_id: string; round: number; seat: string; said: boolean; asked: boolean; agree: boolean; at: string };
// The cards a seat has put on the table for its lead this round.
export type TabledRow = { room_id: string; team_id: string; round: number; seat: string; cards: string[]; at: string };
export type MemoRow = { room_id: string; team_id: string; round: number; seat: string; memo_key: string; text: string; facts: { id: string; text: string; key?: boolean }[] };
export type LogRow = { id?: number; room_id: string; at: string; actor: string; kind: string; data: Record<string, unknown> };
// A facilitator's correction, replayed after step `after` (1..STEPS.length) of `round`.
export type Override = { round: number; after: number; team: string; tokens: number; reason: string };

export type Bundle = {
  room: RoomRow;
  teams: TeamRow[];
  seats: SeatRow[];
  rounds: RoundRow[];
  submissions: SubmissionRow[];
  estimates: EstimateRow[];
  taps: TapRow[];
  memos: MemoRow[];
  tabled: TabledRow[];
  log: LogRow[];
};

export function overridesOf(b: Bundle): Override[] {
  return b.log.filter((l) => l.kind === "override").map((l) => l.data as unknown as Override);
}

// ------------------------------------------------------------------ validation

export type Problem = { error: string };

// A submission's cards as engine actions, or the reason it cannot be one.
// With owners, each card must come from the seat that holds it.
export function toActions(rules: Rules, teams: TeamRow[], me: TeamRow, cards: unknown, owners = false): Action[] | Problem {
  if (!Array.isArray(cards)) return { error: "Cards must be a list." };
  if (cards.length > 3) return { error: "At most three actions a round." };
  const seats = seatsFor(me.size), seen = new Set<string>(), out: Action[] = [];
  for (const c of cards as Card[]) {
    if (!c || typeof c !== "object") return { error: "Bad card." };
    if (!seats.includes(c.seat)) return { error: `No seat ${c.seat} on this team.` };
    if (!rules.actions.includes(c.card)) return { error: `No card ${c.card}.` };
    if (seen.has(c.card)) return { error: `${c.card} is tabled twice.` };
    if (owners && cardOwner(me.size, c.card) !== c.seat) return { error: `${c.card} belongs to ${SEAT_NAMES[cardOwner(me.size, c.card)]}.` };
    seen.add(c.card);
    const t = c.target;
    switch (c.card) {
      case "Build":
        if (!BOARD.includes(t ?? "")) return { error: "Build needs a complement: P, S, A or C." };
        out.push(["Build", t!]);
        break;
      case "Rent":
        if (t !== "S" && t !== "C") return { error: "Rent needs S or C." };
        out.push(["Rent", t]);
        break;
      case "Ally": {
        if (BOARD.includes(t ?? "")) {
          out.push(["Ally", t!]);
          break;
        }
        const j = teams.findIndex((x) => x.id === t);
        if (j < 0 || teams[j].id === me.id) return { error: "Ally needs a complement or another team." };
        out.push(["Ally", j]);
        break;
      }
      case "Bid":
        if (!(t && t in rules.needs)) return { error: "Bid needs a need." };
        if (!Number.isInteger(c.amount) || c.amount! < 0 || c.amount! > 99) return { error: "Bid needs a whole amount." };
        out.push(["Bid", t, c.amount!]);
        break;
      case "Market":
        if (!(t && t in rules.needs)) return { error: "Market needs a need." };
        out.push(["Market", t]);
        break;
      case "Position": {
        const kind = rules.companies[me.company].kind;
        if (kind === "inc" ? t !== "retire" : !SOURCES.includes(t ?? "")) {
          return { error: kind === "inc" ? "Position for an incumbent retires a legacy unit." : "Position needs a money source: vc, corp, grant or found." };
        }
        out.push(["Position", t!]);
        break;
      }
      case "Pivot":
        if (!(t && rules.companies[me.company].nat.includes(t))) return { error: "Pivot needs one of the company's pathways." };
        out.push(["Pivot", t]);
        break;
      default:
        out.push([c.card]);
    }
  }
  return out;
}

// ------------------------------------------------------------------ replay

// The policy a live team plays: what its lead sent for the round.
class LivePolicy implements Policy {
  key = "live";
  round = 1;
  constructor(
    readonly path: string,
    readonly stance: string,
    private readonly actionsBy: Record<number, Action[]>,
    private readonly subs: Record<number, SubmissionRow | undefined>,
    private readonly ids: string[],
  ) {}
  get accept_foreign() {
    return this.subs[this.round]?.foreign ?? false;
  }
  get accept_us() {
    return this.subs[this.round]?.us ?? false;
  }
  choose(_w: World, _t: Team, r: number): Action[] {
    return (this.actionsBy[r] ?? []).map((a) => [...a] as Action);
  }
  scale_state(): string {
    return this.subs[this.round]?.plant_state ?? "idle";
  }
  accept_ally(_w: World, _me: Team, other: Team): boolean {
    return (this.subs[this.round]?.allies ?? []).includes(this.ids[other.i]);
  }
}

export type Progress = { round: number; applied: number; reckoned: boolean };

export function progressOf(room: RoomRow): Progress {
  return { round: room.round, applied: room.applied, reckoned: room.phase === "done" };
}

export type Replay = { world: World | null; ctx: RoundCtx | null; snapshots: Snapshot[] };

// Seed + seals + submissions + overrides, played up to `upto`. Returns the
// world, the current round's context, and a snapshot after every step of the
// last round played.
// `fresh` throws new dice from the start of round `from`: what came before stays.
export function replay(rules: Rules, b: Bundle, upto: Progress, keep = true, fresh?: { from: number; seed: number }): Replay {
  if (upto.round < 1) return { world: null, ctx: null, snapshots: [] };
  const teams = [...b.teams].sort((x, y) => x.ord - y.ord);
  const ids = teams.map((t) => t.id);
  const overrides = overridesOf(b);
  const pols = teams.map((t) => {
    const subs: Record<number, SubmissionRow | undefined> = {}, acts: Record<number, Action[]> = {};
    for (const s of b.submissions.filter((s) => s.team_id === t.id)) {
      subs[s.round] = s;
      const a = toActions(rules, teams, t, s.cards);
      acts[s.round] = Array.isArray(a) ? a : [];
    }
    return t.bot ? new Bot(t.company, { ...genesFor(rules, t.company, t.bot, b.room.seed, t.ord), path: t.path! }, "bot-" + t.bot) : new LivePolicy(t.path!, t.stance!, acts, subs, ids);
  });
  const w = new World(teams.map((t, i) => [t.company, pols[i]]), rules, new Mulberry32(b.room.seed));
  const adjust = (round: number, after: number) => {
    for (const o of overrides) {
      if (o.round === round && o.after === after) {
        const i = ids.indexOf(o.team);
        if (i >= 0) w.book(w.teams[i], o.tokens, "adjustment", "correction");
      }
    }
  };
  let ctx: RoundCtx | null = null, snapshots: Snapshot[] = [];
  for (let r = 1; r <= Math.min(3, upto.round); r++) {
    w.round = r;
    if (fresh && fresh.from === r) w.rng = new Mulberry32(fresh.seed);
    pols.forEach((p) => {
      if (p instanceof LivePolicy) p.round = r;
    });
    ctx = w.beginRound(r);
    snapshots = [];
    const n = r < upto.round ? STEPS.length : upto.applied;
    for (let k = 0; k < n; k++) {
      w.applyStep(ctx);
      adjust(r, k + 1);
      if (keep) snapshots.push(snapshot(w));
    }
  }
  if (upto.reckoned) {
    w.reckoning();
    adjust(4, 1);
    snapshots = keep ? [snapshot(w)] : [];
  }
  return { world: w, ctx, snapshots };
}

// What the bot tables sent, as submission rows (by "bot"), from a world
// replayed past their choose steps. Ally targets come back as team ids.
export function botSubmissions(b: Bundle, w: World | null): SubmissionRow[] {
  if (!w) return [];
  const teams = [...b.teams].sort((x, y) => x.ord - y.ord);
  const out: SubmissionRow[] = [];
  teams.forEach((t, i) => {
    const p = w.pols[i];
    if (!t.bot || !(p instanceof Bot)) return;
    for (const [r, acts] of Object.entries(p.sent)) {
      const cards = acts.map((a) => {
        const [card, x, y] = a;
        const target = card === "Ally" && typeof x === "number" ? teams[x].id : x === undefined ? undefined : String(x);
        return { card, seat: cardOwner(t.size, card), ...(target !== undefined ? { target } : {}), ...(card === "Bid" ? { amount: y as number } : {}) } as Card;
      });
      out.push({ room_id: b.room.id, team_id: t.id, round: Number(r), cards, plant_state: "idle", foreign: p.accept_foreign, us: p.accept_us, allies: [], by: "bot", at: "" });
    }
  });
  return out;
}

// The bundle with the bot tables' actions in it, for the console and the debrief.
export function withBots(rules: Rules, b: Bundle): Bundle {
  if (!b.teams.some((t) => t.bot)) return b;
  const { world } = replay(rules, b, progressOf(b.room), false);
  return { ...b, submissions: [...b.submissions.filter((s) => !b.teams.find((t) => t.id === s.team_id)?.bot), ...botSubmissions(b, world)] };
}

export type Snapshot = ReturnType<typeof snapshot>;

// The engine's whole state, as JSON. Only the facilitator ever sees one.
export function snapshot(w: World) {
  return JSON.parse(JSON.stringify({
    round: w.round,
    rng: w.rng.a,
    band: w.band,
    landed: w.landed,
    holders: w.holders,
    created: w.created,
    events: w.events,
    standard: w.standard,
    landing_log: w.landing_log,
    teams: w.teams,
  }));
}

// ------------------------------------------------------------------ views

const rentActive = (t: Team, k: "S" | "C", r: number) => t.comp[k] === "rent" && (t.rent_exp[k] ?? 0) >= r;

/** Token amounts as people read them: 18, 16.5, never 16.500000001. */
export const num = (x: number): number => Math.round(x * 100) / 100;

const NUM = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];
const andList = (xs: string[]) => xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1];

// What the room saw happen between two states of one round, in plain
// sentences, from what changed rather than from what was tabled (a tabled
// card can fail). Starting a market is counted, never named; a won bid names
// the buyer, not the team. Tests, scouts, rentals, P and C builds, lost bids
// and pathways never show.
export function wallMoves(rules: Rules, teams: TeamRow[], a: World, b: World, r: number): string[] {
  const out: string[] = [];
  const name = (i: number) => teams[i].name;
  const retire: string[] = [], plant: string[] = [], approval: string[] = [], pivot: string[] = [];
  const starts: Record<string, number> = {};
  b.teams.forEach((y, i) => {
    const x = a.teams[i];
    if (y.legacy < x.legacy) retire.push(name(i));
    if (y.pivoted && !x.pivoted) pivot.push(name(i));
    if (x.s_loc === null && y.s_loc === "eu") plant.push(name(i));
    if (x.s_loc === null && y.s_loc === "foreign") out.push(`${name(i)} takes a plant abroad`);
    if (x.s_loc === "foreign" && y.s_loc === null) out.push(`${name(i)} loses its plant abroad`);
    if (x.s_loc === "eu" && y.s_loc === "us") out.push(`${name(i)} moves its plant to the US`);
    if (!(y.pivoted && !x.pivoted) && x.comp.A !== "own" && y.comp.A === "own") approval.push(name(i));
    for (const src of y.raises.slice(x.raises.length)) out.push(`${name(i)} raises money: ${src === "vc" ? "VC" : SOURCE_NAMES[src].toLowerCase()}`);
    for (const [n, rr] of Object.entries(y.mm_start)) if (rr === r && x.mm_start[n] !== r) starts[n] = (starts[n] ?? 0) + 1;
    if (y.ally !== null && y.ally !== x.ally && i < y.ally) out.push(`${name(i)} and ${name(y.ally)} ally`);
  });
  if (retire.length) out.unshift(`${andList(retire)} ${retire.length > 1 ? "close" : "closes"} a legacy unit`);
  for (const p of plant) out.push(`${p} builds a plant`);
  for (const p of approval) out.push(`${p} files for approval`);
  for (const [n, k] of Object.entries(starts)) out.push(`${k === 1 ? "A team starts" : NUM[k] + " teams start"} a ${NEED_SHORT[n].toLowerCase()} market`);
  for (const n of b.created.filter((n) => !a.created.includes(n))) {
    const maker = b.teams.find((t) => t.log[r - 1].includes("MarketMade") && t.log[r - 1].includes(`Market(${n})`));
    out.push(`${maker ? name(maker.i) : "A team"} makes the ${NEED_SHORT[n].toLowerCase()} market. Its pool grows from ${num(rules.needs[n].D)} to ${num(b.pool(n))}`);
  }
  for (const n of Object.keys(rules.needs)) {
    if (b.created.includes(n) && !a.created.includes(n)) continue;
    if (b.teams.some((y, i) => y.contract[n] === r && a.teams[i].contract[n] === undefined)) {
      const h = MANDATE_HOLDERS[n] ?? NEED_SHORT[n].toLowerCase() + " buyers";
      out.push(`The ${h} ${h.endsWith("s") ? "award" : "awards"} a contract`);
    }
  }
  for (const p of pivot) out.push(`${p} pivots`);
  return out;
}

function stepName(room: RoomRow): string | null {
  if (room.phase === "done") return "reckoning";
  return room.applied < STEPS.length ? STEPS[room.applied] : null;
}

function header(rules: Rules, b: Bundle, w: World | null) {
  const room = b.room, round = b.rounds.find((x) => x.round === room.round);
  const ev = w && room.round >= 1 ? w.deck[room.round - 1] : null;
  return {
    room: { id: room.id, name: room.name, phase: room.phase, round: room.round, applied: room.applied, next: stepName(room), teams: b.teams.length },
    year: room.phase === "done" ? YEARS[3] : YEARS[Math.max(0, room.round - 1)],
    deadline: round && room.phase === "plan" ? round.deadline : null,
    event: ev ? { id: ev, ...eventText(rules, ev, b.teams.map((t) => t.company)) } : null,
    events: w ? w.events : [],
    steps: STEPS,
  };
}

// The pause after rounds 1 and 2: two questions each table answers aloud.
// Nothing is typed, sent or stored. It informs and never blocks: the
// facilitator can open the next round at any time. It counts from the moment
// the round's last step was applied, so every screen shows the same time.
export const PAUSE_SECONDS = 120;
export const PAUSE_QUESTIONS = ["What did one of us know that didn't reach the decision?", "What will the next lead do differently?"];
export function pauseOf(b: Bundle): { until: string; questions: string[] } | null {
  const { phase, round } = b.room;
  if (phase !== "resolved" || round >= 3) return null;
  const end = b.log.findLast((l) => l.kind === "step" && l.data.round === round && l.data.step === STEPS[STEPS.length - 1]);
  return end ? { until: new Date(new Date(end.at).getTime() + PAUSE_SECONDS * 1000).toISOString(), questions: PAUSE_QUESTIONS } : null;
}

// The wall's view. Never a hidden band, a sealed pathway, a stance, a memo, a
// slip or a submission's content.
export function wallView(rules: Rules, b: Bundle) {
  const pr = progressOf(b.room);
  const { world: w } = replay(rules, b, pr);
  const teams = [...b.teams].sort((x, y) => x.ord - y.ord);
  const r = Math.max(1, b.room.round);
  const ev = w ? w.deck[r - 1] : null, mod = ev ? eventOddsMod(ev) : {};
  const needs = Object.entries(rules.needs).map(([n, v]) => {
    const landed = w?.landed[n];
    const madeBy = w && w.created.includes(n) ? w.teams.find((t) => t.log.some((l) => l.includes("MarketMade") && l.includes(`Market(${n})`))) : undefined;
    return {
      id: n,
      name: NEED_SHORT[n] ?? v.name,
      long: v.name,
      landed: landed !== undefined && landed <= 3 ? YEARS[landed - 1] : null,
      ready: w ? w.teams.filter((t) => t.ready_at_landing[n] === "surge").length : 0,
      odds: Math.max(0, Math.min(6, v.odds[r - 1] + (mod[n] ?? 0))), // in sixths, without the hidden band
      pool: w ? num(w.pool(n)) : v.D,
      grown: !!w && w.created.includes(n),
      holder: w && w.holders.includes(n) ? (MANDATE_HOLDERS[n] ?? (madeBy ? `market made by ${teams[madeBy.i].name}` : "a market")) : null,
    };
  });
  // the round's moves so far; in Plan, last round's
  let moves: string[] = [], movesYear: number | null = null;
  if (w) {
    const mr = pr.applied > 0 || pr.reckoned ? pr.round : pr.round - 1;
    if (mr >= 1) {
      const a = replay(rules, b, { round: mr, applied: 0, reckoned: false }).world!;
      const z = mr === pr.round ? replay(rules, b, { round: mr, applied: pr.applied, reckoned: false }).world! : replay(rules, b, { round: mr, applied: STEPS.length, reckoned: false }).world!;
      moves = wallMoves(rules, teams, a, z, mr);
      movesYear = YEARS[mr - 1];
    }
  }
  // each character's one line, about the last round fully resolved
  const said = pr.reckoned || pr.applied === STEPS.length ? pr.round : pr.round - 1, says: Record<string, { year: number; text: string }> = {};
  if (said >= 1 && teams.some((t) => isCharacter(t.bot))) {
    const a = replay(rules, b, { round: said, applied: 0, reckoned: false }, false).world!, z = replay(rules, b, { round: said, applied: STEPS.length, reckoned: false }, false).world!;
    teams.forEach((t, i) => {
      if (isCharacter(t.bot)) says[t.id] = { year: YEARS[said - 1], text: lineFor(t.bot, publicMoves(a, z, i, said, (j) => teams[j].name, (n) => NEED_SHORT[n].toLowerCase()), said) };
    });
  }
  // A need is quiet while no pathway this room offers any team serves it. It never
  // follows what a team sealed. A pivot is public but where it goes is not, so
  // after one no need is quiet.
  const offered = new Set(teams.flatMap((t) => t.paths ?? rules.companies[t.company].nat).flatMap((p) => rules.pathways[p].needs));
  const moved = !!w && w.teams.some((t) => t.pivoted);
  const cropUsers = w ? w.teams.filter((t) => !t.failed && t.crop && w.has_S(t, r) && !rules.companies[t.co].feed_exempt).length : 0;
  return {
    ...header(rules, b, w),
    needs: needs.map((n) => ({ ...n, quiet: teams.length > 0 && !moved && !n.landed && !offered.has(n.id) })),
    teams: teams.map((t) => ({
      id: t.id,
      name: t.name,
      company: t.company,
      companyName: COMPANY_NAMES[t.company] ?? t.company,
      kind: rules.companies[t.company].kind,
      sealed: !!t.sealed_at,
      submitted: !!t.bot || b.submissions.some((s) => s.team_id === t.id && s.round === b.room.round),
      bot: t.bot ?? null,
      character: isCharacter(t.bot) ? CHARACTER_NAMES[t.bot] : null,
      says: says[t.id] ?? null,
    })),
    moves,
    movesYear,
    // between rounds: what the round did, with counts of teams paid and never names
    recap: w && b.room.phase === "resolved" ? wallRecap(rules, w, b.room.round) : null,
    pause: pauseOf(b),
    // after 2040 only: every result, with names
    final: w && pr.reckoned ? wallFinal(rules, w, teams.map((t) => t.name)) : null,
    lean: leanNote(rules),
    feedstock: { users: cropUsers, threshold: rules.params.crowd_threshold },
    rentals: w
      ? {
        S: { used: w.teams.filter((t) => rentActive(t, "S", r)).length, slots: w.slots_S },
        C: { used: w.teams.filter((t) => rentActive(t, "C", r)).length, slots: w.slots_C },
      }
      : { S: { used: 0, slots: rentSlots(rules.params, teams.length).S }, C: { used: 0, slots: rentSlots(rules.params, teams.length).C } },
  };
}

// detail: what this choice does, shown once it is picked; group: the heading it goes under, after those with none
export type Target = { id: string; label: string; cost?: number; gain?: number; detail?: string; group?: string };
export type HandCard = {
  id: string; // Retire and Raise are both the engine's Position
  card: string;
  label: string;
  family: string;
  owner: string;
  cost: string; // as the card shows it
  note: string;
  off: string | null; // why it cannot be played now
  targets: Target[];
  pick: string | null; // what the target is: complement, need, source, pathway, team
  amount?: { max: number };
};

const costLabel = (xs: number[]) => {
  const u = [...new Set(xs)].sort((a, b) => a - b);
  if (!u.length) return "—";
  if (u.length === 1) return u[0] === 0 ? "Free" : String(u[0]);
  return `${u[0]}–${u[u.length - 1]}`;
};

const companyName = (t: TeamRow) => COMPANY_NAMES[t.company] ?? t.company;
export const teamLabel = (t: TeamRow) => `${companyName(t)} (${t.name})`;

// The team's hand at the start of the round: every card, what it costs, and
// why it cannot be played now. The engine still decides at resolution; this
// is what the screen shows before the lead sends.
export function hand(rules: Rules, w: World, i: number, teams: TeamRow[], r: number): HandCard[] {
  const P = rules.params, t = w.teams[i], me = teams[i], co = rules.companies[t.co];
  const owner = (c: string) => cardOwner(me.size, c);
  const stance = STANCE_NAMES[t.stance];
  const poor = (c: number) => t.tokens < c;
  const out: HandCard[] = [];
  const add = (c: Omit<HandCard, "family" | "owner">) => out.push({ ...c, family: FAMILY[c.card], owner: owner(c.card) });

  const builds: Target[] = BOARD.filter((k) => t.comp[k as Key] === null && w.legal(t, ["Build", k]))
    .map((k) => ({ id: k, label: COMP_NAMES[k], cost: w.build_cost(t, k as Key) }));
  const missing = BOARD.filter((k) => t.comp[k as Key] === null);
  add({
    id: "Build", card: "Build", label: "Build", cost: costLabel(builds.map((x) => x.cost!)), pick: "complement", targets: builds,
    note: [
      builds.length ? `One a round. Still to build: ${builds.map((x) => `${x.label.toLowerCase()} ${x.cost}`).join(", ")}.` : "",
      missing.length > builds.length ? `${stance} can't build ${andList(missing.filter((k) => !builds.some((x) => x.id === k)).map((k) => COMP_NAMES[k].toLowerCase()))}.` : "",
      missing.length < BOARD.length ? `You have ${andList(BOARD.filter((k) => !missing.includes(k)).map((k) => COMP_NAMES[k].toLowerCase()))}.` : "",
    ].filter(Boolean).join(" "),
    off: !missing.length ? "You hold all four complements" : !builds.length ? `${stance} does not build what is missing` : builds.every((x) => poor(x.cost!)) ? "Not enough tokens" : null,
  });

  const free = (k: "S" | "C") => (k === "S" ? w.slots_S : w.slots_C) - w.teams.filter((x) => rentActive(x, k, r)).length;
  const rents: Target[] = (["S", "C"] as const).filter((k) => w.legal(t, ["Rent", k]) && (t.comp[k] === null || t.comp[k] === "rent") && (free(k) > 0 || rentActive(t, k, r)))
    .map((k) => ({ id: k, label: COMP_NAMES[k], cost: P.rent_cost }));
  add({
    id: "Rent", card: "Rent", label: "Rent", cost: String(P.rent_cost), pick: "complement", targets: rents,
    note: `Plant slots: ${free("S")} of ${w.slots_S} left · Channel slots: ${free("C")} of ${w.slots_C} left`,
    off: !w.legal(t, ["Rent", "C"]) && !w.legal(t, ["Rent", "S"]) ? `Not open to ${stance}` : !rents.length ? "No rental slot you can use" : poor(P.rent_cost) ? "Not enough tokens" : null,
  });

  const testCost = t.kind === "spin" ? P.test_cost_spin : P.test_cost_inc;
  add({
    id: "Test", card: "Test", label: "Test", cost: testCost ? String(testCost) : "Free", pick: null, targets: [],
    note: `Is ${andList(t.needs.map((n) => NEED_SHORT[n].toLowerCase())) || "your market"} early or late? ${leanSize(rules)[0].toUpperCase() + leanSize(rules).slice(1)}. The slip comes at the end of the round.`,
    off: t.tested ? "Already tested this pathway" : poor(testCost) ? "Not enough tokens" : null,
  });
  add({
    id: "Scout", card: "Scout", label: "Scout", cost: String(P.scout_cost), pick: null, targets: [],
    note: `Who else is on ${andList(t.needs.map((n) => NEED_SHORT[n].toLowerCase())) || "your pathway"}?`,
    off: poor(P.scout_cost) ? "Not enough tokens" : null,
  });

  const bidTo: Target[] = w.holders.filter((n) => t.needs.includes(n) && !(n in w.landed)).map((n) => ({ id: n, label: `${NEED_SHORT[n]} · ${MANDATE_HOLDERS[n] ?? "market"}` }));
  const canS = builds.some((x) => x.id === "S") || rents.some((x) => x.id === "S");
  add({
    id: "Bid", card: "Bid", label: "Bid", cost: "Bid", pick: "need", targets: bidTo, amount: { max: Math.max(0, Math.floor(t.tokens)) },
    note: bidNote(rules, w.eu_S(t, r)),
    off: P.one_contract && Object.keys(t.contract).length ? "You already hold a contract" : !bidTo.length ? (t.needs.every((n) => n in w.landed) ? "What you serve has already landed" : "No buyer yet for what you serve") : !w.eu_S(t, r) && !canS ? "Needs a plant in the EU" : null,
  });

  const allyBoard: Target[] = BOARD.filter((k) => t.comp[k as Key] === null && w.legal(t, ["Ally", k])).map((k) => ({ id: k, label: `${COMP_NAMES[k]} · board partner`, cost: P.ally_board_cost }));
  const allyTeam: Target[] = w.legal(t, ["Ally", 0]) && !t.corp && t.ally === null
    ? w.teams.filter((o) => o.i !== i && !o.failed && o.ally === null && !o.corp).map((o) => ({ id: teams[o.i].id, label: teamLabel(teams[o.i]), cost: 0, detail: `This sends ${companyName(teams[o.i])} an offer. It works only if they mark you under "Accept an offer from" this round, so agree on it in the room first.` }))
    : [];
  add({
    id: "Ally", card: "Ally", label: "Ally", cost: costLabel([...allyBoard, ...allyTeam].map((x) => x.cost!)), pick: "ally", targets: [...allyBoard, ...allyTeam],
    note: t.ally !== null ? `Allied with ${teamLabel(teams[t.ally])}` : allyNote(rules, t),
    off: t.stance === "ARC" || t.stance === "DIS" ? `Not open to ${stance}` : ![...allyBoard, ...allyTeam].length ? "Nothing to ally for" : null,
  });

  const canPivot = !t.pivoted && !t.found;
  const mk: Target[] = Object.keys(rules.needs).filter((n) => !w.holders.includes(n) && !(n in w.landed))
    .sort((a, b) => Number(t.needs.includes(b)) - Number(t.needs.includes(a)))
    .map((n) => {
      const mine = t.needs.includes(n), name = NEED_SHORT[n].toLowerCase(), now = (co.mm_one ?? []).includes(n) || t.mm_start[n] === r - 1;
      const pay = now ? `Pay ${P.mm_cost} and the market is made this round.` : r < 3 ? `Pay ${P.mm_cost} now and ${P.mm_cost} again next round.` : `This takes two rounds and none is left after this one: the ${P.mm_cost} would be lost.`;
      const grows = !now && r === 3 ? "" : ` The ${name} prize then grows from ${num(rules.needs[n].D)} to ${num(rules.needs[n].D * (1 + P.mm_pool_growth))} for every team that serves it.`;
      const who = mine ? (grows ? " You serve it, so you also get its contract, unless you already hold one." : "") : ` You don't serve ${name}, so you can't be paid for it.`;
      const later = canPivot && co.nat.some((p) => rules.pathways[p].needs.includes(n));
      return { id: n, label: `${NEED_SHORT[n]} · ${mine ? "you serve it" : later ? "only if you pivot" : "you don't serve it"}`, cost: P.mm_cost, detail: pay + grows + who, ...(mine ? {} : { group: "Not your market" }) };
    });
  const noneMine = mk.some((x) => !x.group) || !t.needs.length ? "" : t.needs.every((n) => n in w.landed) ? "What you serve has already landed. " : "What you serve already has a buyer. ";
  add({
    id: "Market", card: "Market", label: "Make the market", cost: String(P.mm_cost), pick: "need", targets: mk,
    note: noneMine + "Create a buyer for a need. It takes two rounds in a row, and the prize grows for every team that serves the need",
    off: !mk.length ? "Every need has a holder" : poor(P.mm_cost) ? "Not enough tokens" : null,
  });

  const readyCost = co.ready_free ? 0 : P.ready_cost;
  add({
    id: "Ready", card: "Ready", label: "Ready", cost: String(readyCost), pick: null, targets: [],
    note: P.carry_warm
      ? `A warm plant is ready to serve the day a need lands. It gives up its day job and costs ${P.carry_warm} a round to keep warm`
      : "A warm plant is ready to serve the day a need lands",
    off: t.comp.S === "rent" ? "A rented plant is already ready" : t.comp.S === "own" && t.s_state === "warm" ? "Your plant is already warm"
      : t.comp.S === "ally" && t.ally_s_warm ? "Your partner's plant is already warm" : t.comp.S === null && !builds.some((x) => x.id === "S") ? "No plant to ready" : poor(readyCost) ? "Not enough tokens" : null,
  });

  const retireCost = P.retire_cost[r - 1] ?? 0;
  add({
    id: "Retire", card: "Position", label: "Retire", cost: retireCost ? String(retireCost) : "Free", pick: null, targets: [{ id: "retire", label: "A legacy unit" }],
    note: t.kind === "inc" ? `Close a legacy unit: ${t.legacy} left. Each one left strands ${P.strand} in 2040` : "Incumbents only",
    off: t.kind !== "inc" ? "Incumbents only" : t.legacy < 1 ? "No legacy unit left" : poor(retireCost) ? "Not enough tokens" : null,
  });
  const ev = w.deck[r - 1];
  const raise: Target[] = SOURCES.map((s) => ({ id: s, label: SOURCE_NAMES[s], gain: P.raise_amt[s] + (s === "grant" && ev === "window" ? P.funding_window_bonus : 0) }))
    .map((x) => ({ ...x, detail: `You owe ${num(x.gain * P.raise_charge[x.id])} in 2040. ${x.id === "vc" && r > 2 ? "The plant check at the end of 2033 has passed." : raiseTerms(rules, x.id)}` }));
  add({
    id: "Raise", card: "Position", label: "Raise", cost: "Free", pick: "source", targets: t.kind === "spin" ? raise : [],
    note: t.kind === "spin" ? `Money now, owed back in 2040. One raise a round, and you can raise again next round.${t.charge ? ` You already owe ${num(t.charge)}.` : ""}` : "Spin-outs only",
    off: t.kind !== "spin" ? "Spin-outs only" : null,
  });

  const piv: Target[] = co.nat.filter((p) => p !== t.path).map((p) => ({ id: p, label: rules.pathways[p].name, cost: P.pivot_cost }));
  add({
    id: "Pivot", card: "Pivot", label: "Pivot", cost: String(P.pivot_cost), pick: "pathway", targets: piv,
    note: "Once per game. You lose your contracts, alliance and rentals",
    off: t.pivoted ? "Once per game: already used" : t.found ? "Not after foundation money" : !piv.length ? "No other pathway" : poor(P.pivot_cost) ? "Not enough tokens" : null,
  });
  return out;
}

// After a Test: the odds of each need in the rounds still to come, before and
// after its lean. The event of the round on the table is counted; a later one is
// not known yet, and the phone says so.
export function testedOdds(rules: Rules, w: World, needs: string[], pr: Progress) {
  const from = pr.applied > STEPS.indexOf("shocks") ? pr.round + 1 : pr.round;
  return needs.filter((n) => !(n in w.landed)).map((n) => ({
    need: n,
    rounds: [1, 2, 3].filter((r) => r >= from).map((r) => {
      const open = rules.needs[n].odds[r - 1] + (r === pr.round ? eventOddsMod(w.deck[r - 1])[n] ?? 0 : 0);
      const cap = (x: number) => Math.max(0, Math.min(6, x));
      return { year: YEARS[r - 1], open: cap(open), real: cap(open + w.band[n]) };
    }),
  })).filter((x) => x.rounds.length);
}

// One team's view: the wall, plus its own private state. Slips (Test, Scout)
// are those of the last round fully resolved: they go out at the end of a round.
// The facilitator has opened the debrief since the last reckoning: teams may replay their game.
export const debriefOpened = (b: Bundle) =>
  b.room.phase === "done" && b.log.findLast((l) => l.kind === "debrief" || (l.kind === "step" && l.data.step === "reckoning"))?.kind === "debrief";

export function teamView(rules: Rules, b: Bundle, teamId: string, seat: string | null = null) {
  const teams = [...b.teams].sort((x, y) => x.ord - y.ord);
  const i = teams.findIndex((t) => t.id === teamId), me = teams[i];
  const pr = progressOf(b.room);
  const { world: w } = replay(rules, b, pr);
  const slipAt: Progress = pr.reckoned || pr.applied === STEPS.length ? pr : { round: pr.round - 1, applied: STEPS.length, reckoned: false };
  const ws = slipAt.round === pr.round && slipAt.applied === pr.applied ? w : replay(rules, b, slipAt).world;
  const t = w?.teams[i] ?? null, ts = ws?.teams[i] ?? null;
  const r = b.room.round;
  const memoOpen = b.room.phase === "plan";
  const own = <T extends { team_id: string; round: number }>(xs: T[]) => xs.filter((x) => x.team_id === teamId && x.round === r);
  const pw = me.path ? rules.pathways[me.path] : null;
  return {
    ...wallView(rules, b),
    me: {
      id: me.id,
      name: me.name,
      company: me.company,
      companyName: COMPANY_NAMES[me.company] ?? me.company,
      kind: rules.companies[me.company].kind,
      size: me.size,
      seats: seatsFor(me.size),
      lead: leadFor(me.size, r),
      nextLead: r >= 1 && r < 3 ? leadFor(me.size, r + 1) : null,
      joined: b.seats.filter((s) => s.team_id === teamId).map((s) => s.seat),
      sealed: !!me.sealed_at,
      path: t?.path ?? me.path,
      pathway: (t ? rules.pathways[t.path] : pw)?.name ?? null,
      needs: t?.needs ?? pw?.needs ?? [],
      stance: me.stance,
      state: t
        ? {
          tokens: t.tokens,
          charge: t.charge,
          comp: t.comp,
          rent_exp: t.rent_exp,
          a_ready: t.a_ready,
          plant: { state: t.s_state, loc: t.s_loc },
          ally_s_warm: t.ally_s_warm,
          contract: t.contract,
          ally: t.ally !== null ? teams[t.ally].id : null,
          legacy: t.legacy,
          brownfield: t.brownfield,
          raises: t.raises,
          vc: t.vc,
          corp: t.corp,
          found: t.found,
          pivoted: t.pivoted,
          served: t.ready_at_landing,
          log: t.log,
        }
        : null,
      finance: w && t ? companyOf(rules, w, i, pr) : null,
      slips: ts
        ? {
          odds: ts.band_known && w && !pr.reckoned ? testedOdds(rules, w, ts.needs, pr) : null,
          test: ts.band_known ? Object.fromEntries(ts.needs.map((n) => [n, ws!.band[n] > 0 ? "early" : ws!.band[n] < 0 ? "late" : "none"])) : null,
          scout: ts.known.map((j) => {
            const o = ws!.teams[j];
            const shared = o.needs.filter((n) => ts.needs.includes(n));
            return { team: teams[j].id, name: teams[j].name, company: teams[j].company, shares: shared.length ? shared : ["your pathway"] };
          }),
        }
        : null,
      // the last round fully resolved, for this team only
      recap: slipAt.round >= 1 ? teamRecap(rules, b, i, slipAt.round) : null,
      final: w && pr.reckoned ? finalOf(rules, w, i) : null,
      replay: debriefOpened(b),
      submission: own(b.submissions)[0] ?? null,
      // a phone gets its own seat's answers and the team's estimate, never a teammate's
      estimates: own(b.estimates).filter((x) => x.seat === "team" || x.seat === seat),
      taps: own(b.taps).filter((x) => x.seat === seat),
      // a 3-player team has no Finance seat: Market and policy reads Finance's memo
      // a phone gets the memos its own seat reads
      memos: memoOpen ? own(b.memos).map((m) => ({ ...m, reader: seatsFor(me.size).includes(m.seat) ? m.seat : "market" })).filter((m) => m.reader === seat) : [],
      // at lock, the lead ticks which memo facts the decision used
      facts: (b.room.phase === "locked" || b.room.phase === "resolving") && b.room.applied <= STEPS.indexOf("shocks") && seat === leadFor(me.size, r)
        ? own(b.memos).flatMap((m) => m.facts.map((f) => ({ ...f, seat: m.seat })))
        : [],
      tabled: Object.fromEntries(own(b.tabled).map((x) => [x.seat, x.cards])),
      hand: w && t && b.room.phase === "plan" ? hand(rules, w, i, teams, r) : [],
      stanceName: me.stance ? STANCE_NAMES[me.stance] : null,
      choices: {
        pathways: (me.paths ?? rules.companies[me.company].nat).map((p) => ({ id: p, name: rules.pathways[p].name, needs: rules.pathways[p].needs.map((n) => NEED_SHORT[n]), note: pathwayNote(rules, me.company, p, NEED_SHORT) })),
        stances: rules.stances.map((x) => ({ id: x, name: STANCE_NAMES[x], ...stanceNote(rules, me.company, me.paths ?? rules.companies[me.company].nat, x) })),
      },
      notes: t ? { plant: plantNotes(rules, t.path), alliance: allianceNote } : null,
      years: YEARS,
    },
  };
}

// Moments worth raising in the debrief, as they happen.
export function flags(rules: Rules, b: Bundle, w: World | null): string[] {
  const out: string[] = [];
  const teams = [...b.teams].sort((x, y) => x.ord - y.ord);
  const name = (id: string) => teams.find((t) => t.id === id)?.name ?? id;
  const byPath: Record<string, string[]> = {};
  for (const t of teams) if (t.path) (byPath[t.path] ??= []).push(t.name);
  for (const [p, ns] of Object.entries(byPath)) if (ns.length > 1) out.push(`${ns.join(" and ")} sealed the same pathway (${rules.pathways[p].name}).`);
  for (let r = 1; r <= 3; r++) {
    const subs = b.submissions.filter((s) => s.round === r);
    const by: Record<string, Record<string, string[]>> = { Market: {}, Bid: {} };
    for (const s of subs) for (const c of s.cards) if ((c.card === "Market" || c.card === "Bid") && c.target) (by[c.card][c.target] ??= []).push(name(s.team_id));
    for (const [n, ns] of Object.entries(by.Market)) if (ns.length > 1) out.push(`Round ${r}: ${ns.join(" and ")} both tried to open the ${(NEED_SHORT[n] ?? n).toLowerCase()} market. Neither knows.`);
    for (const [n, ns] of Object.entries(by.Bid)) if (ns.length > 1) out.push(`Round ${r}: ${ns.join(" and ")} bid for the same mandate (${(NEED_SHORT[n] ?? n).toLowerCase()}).`);
  }
  if (w) {
    w.teams.forEach((t, i) => {
      t.log.forEach((l, k) => {
        if (l.includes("RentFailed")) out.push(`Round ${k + 1}: ${teams[i].name} could not rent: no slot left.`);
        if (l.some((e) => e.startsWith("Pivot"))) out.push(`Round ${k + 1}: ${teams[i].name} pivoted.`);
        if (l.includes("Allied")) out.push(`Round ${k + 1}: ${teams[i].name} allied with ${t.ally !== null ? teams[t.ally].name : "a team that later left"}.`);
      });
      if (t.vc === "control") out.push(`${teams[i].name}: the VC took control (no plant by 2033).`);
    });
  }
  return out;
}

// What still closes when the dice roll, by seat: the three answers, and from the
// lead the team estimate and the memo facts.
export function missingAnswers(b: Bundle): { team: string; seat: string; what: string[] }[] {
  const { round: r, phase, applied } = b.room;
  if ((phase !== "locked" && phase !== "resolving") || applied > STEPS.indexOf("shocks")) return [];
  const mine = <T extends { team_id: string; round: number }>(xs: T[], id: string) => xs.filter((x) => x.team_id === id && x.round === r);
  return [...b.teams].sort((x, y) => x.ord - y.ord).filter((t) => !t.bot).flatMap((t) =>
    seatsFor(t.size).map((seat) => {
      const what: string[] = [];
      if (!mine(b.taps, t.id).some((x) => x.seat === seat)) what.push("the three answers");
      if (seat === leadFor(t.size, r)) {
        const e = mine(b.estimates, t.id).find((x) => x.seat === "team");
        if (!e) what.push("the team estimate");
        if (!e?.facts.length && mine(b.memos, t.id).some((m) => m.facts.length)) what.push("the memo facts");
      }
      if (what.length && !b.seats.some((s) => s.team_id === t.id && s.seat === seat)) what.push("no phone joined");
      return { team: t.id, seat, what };
    }).filter((x) => x.what.length)
  );
}

// The facilitator's view: everything, including hidden bands, sealed
// pathways, the dice and every submission.
export function consoleView(rules: Rules, b: Bundle, codes: { room: string; teams: Record<string, string> }) {
  const pr = progressOf(b.room);
  const { world: w, ctx, snapshots } = replay(rules, b, pr);
  const r = Math.max(1, b.room.round);
  // what each applied step of this round did to each team's tokens
  const start = pr.round >= 1 && !pr.reckoned ? snapshot(replay(rules, b, { round: pr.round, applied: 0, reckoned: false }).world!) : null;
  const stepLog = start && !pr.reckoned
    ? snapshots.map((sn, k) => {
      const prev = k === 0 ? start : snapshots[k - 1];
      return {
        step: STEPS[k],
        deltas: Object.fromEntries((sn.teams as { tokens: number }[]).map((t, i) => [b.teams[i].id, Math.round((t.tokens - (prev.teams as { tokens: number }[])[i].tokens) * 1e6) / 1e6]).filter(([, d]) => d !== 0)),
        landed: Object.keys(sn.landed).filter((n) => !(n in prev.landed)),
      };
    })
    : [];
  const ev = w ? w.deck[r - 1] : null, mod = ev ? eventOddsMod(ev) : {};
  const teams = [...b.teams].sort((x, y) => x.ord - y.ord);
  return {
    ...wallView(rules, b),
    codes,
    seed: b.room.seed,
    deck: w ? w.deck : null,
    band: w ? w.band : null,
    odds: Object.fromEntries(Object.entries(rules.needs).map(([n, v]) => [n, {
      public: Math.max(0, Math.min(6, v.odds[r - 1] + (mod[n] ?? 0))),
      true: Math.max(0, Math.min(6, v.odds[r - 1] + (w ? w.band[n] : 0) + (mod[n] ?? 0))),
    }])),
    dice: ctx && ctx.r === b.room.round ? ctx.dice : {},
    waiting: w
      ? Object.entries(w.landed).filter(([, lr]) => lr === b.room.round && lr <= 3).map(([n]) => ({ need: n, pool: w.pool(n) * rules.params.late_share }))
      : [],
    world: w ? snapshot(w) : null,
    teamsFull: teams.map((t) => ({
      ...t,
      seats: seatsFor(t.size),
      lead: leadFor(t.size, b.room.round),
      joined: b.seats.filter((s) => s.team_id === t.id),
      memos: b.memos.filter((m) => m.team_id === t.id && m.round === b.room.round).map((m) => m.memo_key.split(".").slice(1).join(".")),
    })),
    submissions: b.submissions,
    estimates: b.estimates,
    taps: b.taps,
    overrides: overridesOf(b),
    flags: flags(rules, b, w),
    stepLog,
    missing: missingAnswers(b),
    names: { stances: STANCE_NAMES, comps: COMP_NAMES, needs: NEED_SHORT, sources: SOURCE_NAMES, seats: SEAT_NAMES, pathways: Object.fromEntries(Object.entries(rules.pathways).map(([k, v]) => [k, v.name])) },
    companies: Object.fromEntries(Object.entries(rules.companies).map(([k, v]) => [k, { kind: v.kind, nat: v.nat }])),
    results: w && pr.reckoned ? w.results().map((x, i) => ({ team: teams[i].id, value: x.value, ok: x.ok })) : null,
  };
}
