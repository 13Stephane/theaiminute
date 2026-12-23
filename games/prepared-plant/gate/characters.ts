// The Prepared Plant: finding and measuring the genes of the four characters
// (supabase/functions/prepared-plant/characters.json).
//
//   deno run --allow-read games/prepared-plant/gate/characters.ts search <company>
//       the genes each character could play for a company: its traits are fixed,
//       the rest is drawn at random. Keeps those that win 42% to 68% of games in
//       both rooms below, then the four that differ most from each other.
//   deno run --allow-read games/prepared-plant/gate/characters.ts measure <company>
//       the genes in characters.json on fresh games, as one JSON object.
//   deno run --allow-read games/prepared-plant/gate/characters.ts together
//       success with a different character at each ELPIS table, all 24 seatings.
//
// Halvoy and Nodula both serve nitrogen, so their characters meet in one pool.
// Their genes had a second search, not kept here: 28 candidates per character
// that hold against novices and show their trait, every Halvoy candidate played
// against every Nodula one, and the eight kept that stay furthest inside 35% to
// 75% in every pairing while sending different cards from each other.
//
// Two rooms. "six": the company in seat 0 and five novice tables from other
// companies, as bots.json was measured. "four": Halvoy, Kaldvik, Nodula and
// Switchyard, as at ELPIS, the other three novice (a company outside the four
// takes the place of the first of its kind). Search and measure never share a seed.

import { type Action, type Rules, World } from "../../../supabase/functions/prepared-plant/engine.ts";
import { Bot, type Genes, genesFor, randomGenes } from "../../../supabase/functions/prepared-plant/bots.ts";
import { wallMoves } from "../../../supabase/functions/prepared-plant/game.ts";
import type { TeamRow } from "../../../supabase/functions/prepared-plant/game.ts";
import { memoPaths } from "../../../supabase/functions/prepared-plant/memos.ts";
import { Mulberry32 } from "../../../supabase/functions/prepared-plant/prng.ts";

const ROOT = new URL("../../../", import.meta.url);
const read = (p: string) => JSON.parse(Deno.readTextFileSync(new URL(p, ROOT)));
const RULES: Rules = read("supabase/functions/prepared-plant/rules.json");
const kind = (co: string) => RULES.companies[co].kind;
const ALL = Object.keys(RULES.companies);
export const WHO = ["vera", "magnus", "sofia", "otto"] as const;
type Who = typeof WHO[number];

// ---- the traits that make each character who they are; null: cannot be, draw again
function trait(who: Who, co: string, g: Genes, rng: Mulberry32): Genes | null {
  const inc = kind(co) === "inc", needs = RULES.pathways[g.path].needs;
  const own = RULES.companies[co].own[g.path] ?? "", lacks = (k: string) => !own.includes(k);
  if (who === "vera") { // cautious tester: learns before spending, owns no plant before knowing
    Object.assign(g, { test: true, scout: true, timing: rng.choice([2, 3]), warm: false, sstate: "dayjob", allyteam: false, foreign: false, us: false });
    g.bid = Math.min(g.bid, 1);
    if (g.raise.some((x) => x === "vc")) return null;
  } else if (who === "magnus") { // early builder: owns the chain, plant in 2029, tests nothing
    if (g.stance === "IP" || g.mode.S !== "build" || g.mode.A !== "build") return null;
    if (lacks("P") && g.mode.P !== "ally") return null; // one Build card a round: 2029's is the plant's
    Object.assign(g, { test: false, scout: false, timing: 1, allyteam: false, pivot: false });
  } else if (who === "sofia") { // dealmaker: partners on the board and at other tables
    if (g.stance !== "IP" && g.stance !== "VCH") return null;
    if ((["P", "S", "A", "C"] as const).filter((k) => lacks(k) && g.mode[k] === "ally").length < 1) return null;
    Object.assign(g, { allyteam: true, scout: true, test: false });
    if (g.raise.includes("corp")) return null; // corporate money rules out an alliance
  } else { // bargain hunter: rents, or builds where it is cheaper; never bids more than 1, never pays for a partner table
    // a rented plant or channel, or a plant on the site of a legacy unit closed for free in 2029
    if (!(["S", "C"] as const).some((k) => lacks(k) && g.mode[k] === "rent") && !(inc && g.mode.S === "build")) return null;
    if (g.mode.S === "ally") return null; // a bid needs a plant of one's own or a rented one
    Object.assign(g, { bid: 1, dealfirst: true, allyteam: false, scout: false, test: false });
    if (!RULES.needs[needs[0]]?.mandate) g.market = true; // no buyer yet: a market costs 1 token
    if (inc && !g.retire.includes(1)) g.retire = [1, ...g.retire]; // closing a legacy unit is free in 2029
  }
  if (inc) g.raise = [null, null, null];
  else g.retire = [];
  return g;
}

export function candidate(who: Who, co: string, rng: Mulberry32): Genes {
  const paths = memoPaths(RULES, co);
  for (;;) {
    const g = randomGenes(RULES, co, rng);
    if (!paths.includes(g.path)) continue;
    const out = trait(who, co, g, rng);
    if (out) return out;
  }
}

// ---- rooms
const FOUR = ["Halvoy", "Kaldvik", "Nodula", "Switchyard"];
type Room = "six" | "four";
function lineup(room: Room, co: string, s: number): string[] {
  if (room === "four") {
    const rest = FOUR.includes(co) ? FOUR.filter((c) => c !== co) : FOUR.filter((c) => c !== FOUR.find((x) => kind(x) === kind(co)));
    return [co, ...rest];
  }
  const rng = new Mulberry32((s ^ 0x5eed) >>> 0), others = (k: string, n: number) => rng.sample(ALL.filter((c) => c !== co && kind(c) === k), n);
  return [co, ...others("inc", kind(co) === "inc" ? 2 : 3), ...others("spin", kind(co) === "inc" ? 3 : 2)];
}

export type Play = { ok: boolean; value: number; acts: Action[][]; wall: string[][]; bot: Bot; w: World };
export function play(room: Room, co: string, genes: Genes, s: number, seen = false): Play {
  const cos = lineup(room, co, s), specs = () => cos.map((c, i) => [c, i ? new Bot(c, randomGenes(RULES, c, new Mulberry32((s * 8 + i) >>> 0))) : new Bot(c, genes)] as [string, Bot]);
  const sp = specs(), w = new World(sp, RULES, new Mulberry32(s)), wall: string[][] = [];
  const teams = cos.map((c, i) => ({ id: "t" + i, name: i ? "T" + i : "ME", company: c }) as TeamRow);
  for (const r of [1, 2, 3]) {
    const before = seen ? { ...w, teams: structuredClone(w.teams), created: [...w.created] } as unknown as World : null;
    w.round = r;
    w.do_round(r);
    if (before) wall.push(wallMoves(RULES, teams, before, w, r).filter((m) => m.includes("ME")).map((m) => m.replace(/T\d/g, "T")));
  }
  w.reckoning();
  const x = w.results()[0];
  return { ok: x.ok, value: x.value, acts: [1, 2, 3].map((r) => sp[0][1].sent[r] ?? []), wall, bot: sp[0][1], w };
}
export const rate = (room: Room, co: string, g: Genes, from: number, n: number) => {
  let k = 0;
  for (let s = 0; s < n; s++) if (play(room, co, g, from + s).ok) k++;
  return k / n;
};

const key = (xs: unknown[][]) => xs.map((x) => JSON.stringify([...x].map((a) => JSON.stringify(a)).sort()));
/** The share of rounds in which two players, dealt the same games, did not do the same. */
const differ = (a: string[][], b: string[][]) => a.reduce((n, x, i) => n + x.filter((m, r) => m !== b[i][r]).length, 0) / (a.length * 3);
/** Of the cards the two played in a round between them, the share only one of them played. */
const apart = (a: Action[][][], b: Action[][][]) => {
  let sum = 0, n = 0;
  a.forEach((x, i) => x.forEach((m, r) => {
    const p = new Set(m.map((c) => JSON.stringify(c))), q = new Set(b[i][r].map((c) => JSON.stringify(c))), all = new Set([...p, ...q]);
    if (!all.size) return;
    sum += [...all].filter((c) => !(p.has(c) && q.has(c))).length / all.size;
    n++;
  }));
  return n ? sum / n : 0;
};

// What the room should notice about each: the share of games in which it shows.
export const SHOWS: Record<Who, (p: Play) => boolean> = {
  vera: (p) => p.acts[0].some((a) => a[0] === "Test") && !p.acts[0].some((a) => a[1] === "S"), // tests, and commits to no plant, in 2029
  magnus: (p) => p.w.teams[0].log[0].includes("Build(S)"), // builds its plant in 2029
  sofia: (p) => p.w.teams[0].n_ally_cut > 0 || p.w.teams[0].ally !== null, // ends with a partner, on the board or at a table
  otto: (p) => p.acts.flat().every((a) => a[0] !== "Bid" || a[2] === 1) && p.acts.flat().some((a) => a[0] === "Bid" || a[0] === "Market"), // goes for a contract, for 1 token
};

const allied = (ps: Play[]) => ps.filter((p) => p.w.teams[0].ally !== null).length / ps.length;
const partners = (ps: Play[]) => ps.reduce((n, p) => n + p.w.teams[0].n_ally_cut, 0) / ps.length;

const [mode, co] = Deno.args, TRIES = Number(Deno.args[2] ?? 1500);
if (import.meta.main && mode === "search") {
  const keep: Record<string, { g: Genes; six: number; four: number; t: Action[][][]; shows: number }[]> = {};
  const tried: Record<string, number> = {};
  for (const [k, who] of WHO.entries()) {
    const rng = new Mulberry32(5000 + 100 * ALL.indexOf(co) + k), seen = new Set<string>();
    keep[who] = [];
    let n = 0;
    for (; n < TRIES && keep[who].length < 30; n++) {
      const g = candidate(who, co, rng), id = JSON.stringify(g);
      if (seen.has(id)) continue;
      seen.add(id);
      if (Math.abs(rate("four", co, g, 1_000_000, 80) - 0.55) > 0.22) continue; // plainly out: no more games on it
      const four = rate("four", co, g, 1_010_000, 600), six = rate("six", co, g, 1_020_000, 600);
      if (Math.min(four, six) < 0.42 || Math.max(four, six) > 0.68) continue;
      const ps = Array.from({ length: 120 }, (_, s) => play("four", co, g, 1_030_000 + s));
      keep[who].push({ g, six, four, t: ps.map((p) => p.acts), shows: ps.filter(SHOWS[who]).length / ps.length + (who === "sofia" ? allied(ps) + partners(ps) / 10 : 0) }); // the dealmaker's alliances with tables count most
    }
    keep[who] = keep[who].sort((a, b) => b.shows - a.shows).slice(0, 12); // the dozen that show the trait most
    tried[who] = n;
  }
  // the four that differ most: the closest pair decides
  let best = -1, pick: number[] = [];
  const d = (a: Who, i: number, b: Who, j: number) => apart(keep[a][i].t, keep[b][j].t);
  const D: Record<string, number> = {};
  for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) keep[WHO[a]].forEach((_, i) => keep[WHO[b]].forEach((_, j) => D[`${a}${i}|${b}${j}`] = d(WHO[a], i, WHO[b], j)));
  const [A, B, C, E] = WHO.map((w) => keep[w].length);
  for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) for (let k = 0; k < C; k++) for (let l = 0; l < E; l++) {
    const p = [i, j, k, l];
    let m = 1;
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) m = Math.min(m, D[`${a}${p[a]}|${b}${p[b]}`]);
    if (m > best) best = m, pick = p;
  }
  console.log(JSON.stringify({
    co, closest: best, tried, kept: Object.fromEntries(WHO.map((w) => [w, keep[w].length])),
    shows: Object.fromEntries(WHO.map((w, i) => [w, pick.length ? keep[w][pick[i]].shows : null])),
    genes: Object.fromEntries(WHO.map((w, i) => [w, pick.length ? keep[w][pick[i]].g : null])),
  }));
}

if (import.meta.main && mode === "measure") {
  const N = Number(Deno.args[2] ?? 2000), DN = 500; // success; differences
  const G = read("supabase/functions/prepared-plant/characters.json").companies[co] as Record<Who, { genes: Genes }>;
  const out: Record<string, unknown> = {}, plays = {} as Record<Who, Play[]>;
  for (const w of WHO) {
    const g = G[w].genes;
    plays[w] = Array.from({ length: DN }, (_, s) => play("four", co, g, 9_000_000 + s, true));
    out[w] = { six: rate("six", co, g, 7_000_000, N), four: rate("four", co, g, 8_000_000, N), shows: plays[w].filter(SHOWS[w]).length / DN, allied: allied(plays[w]), partners: partners(plays[w]), idle: plays[w].flatMap((p) => p.acts).filter((a) => !a.length).length / DN / 3 };
  }
  const pairs = WHO.flatMap((a, i) => WHO.slice(i + 1).map((b) => {
    const x = plays[a], y = plays[b];
    return [`${a}-${b}`, {
      rounds: differ(x.map((p) => key(p.acts)), y.map((p) => key(p.acts))), // the round's cards are not the same
      cards: apart(x.map((p) => p.acts), y.map((p) => p.acts)),
      wall: differ(x.map((p) => key(p.wall)), y.map((p) => key(p.wall))), // the room could see it
    }];
  }));
  console.log(JSON.stringify({ co, characters: out, pairs: Object.fromEntries(pairs) }));
}

if (import.meta.main && mode === "together") {
  const N = 1000, got: Record<string, number[]> = {};
  const orders = (a: Who[]): Who[][] => a.length < 2 ? [a] : a.flatMap((x) => orders(a.filter((y) => y !== x)).map((p) => [x, ...p]));
  for (const seat of orders([...WHO])) {
    const won = FOUR.map(() => 0);
    for (let s = 0; s < N; s++) {
      const w = new World(FOUR.map((c, i) => [c, new Bot(c, genesFor(RULES, c, seat[i], s, i))]), RULES, new Mulberry32(20_000_000 + s));
      w.play();
      w.results().forEach((x, i) => { if (x.ok) won[i]++; });
    }
    FOUR.forEach((c, i) => (got[`${c} ${seat[i]}`] ??= []).push(won[i] / N));
  }
  console.log(JSON.stringify(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, [Math.min(...v), Math.max(...v)]]))));
}
