// The Prepared Plant engine (supabase/functions/prepared-plant/engine.ts)
// against the Python reference: the 40 golden games in
// games/prepared-plant/golden_games.json, each six scripted teams (four in the last ten) and a seed,
// must come out exactly as engine.py played them. A failing game is a porting
// error; the rules are not changed to make it pass.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { type Action, type Policy, type Rules, STEPS, type Team, World } from "../supabase/functions/prepared-plant/engine.ts";
import { Mulberry32 } from "../supabase/functions/prepared-plant/prng.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const read = (p: string) => JSON.parse(Deno.readTextFileSync(ROOT + p));
const RULES: Rules = read("supabase/functions/prepared-plant/rules.json");
const GOLDEN = read("games/prepared-plant/golden_games.json");

type Script = {
  company: string;
  path: string;
  stance: string;
  accept_foreign: boolean;
  accept_us: boolean;
  actions: Record<string, Action[]>;
  plant_states: string[];
  ally_answers: boolean[];
};

// golden.py's Script: replays a recorded policy's choices in order.
class ScriptPolicy implements Policy {
  key = "script";
  path: string;
  stance: string;
  accept_foreign: boolean;
  accept_us: boolean;
  i = 0;
  j = 0;
  constructor(public d: Script) {
    this.path = d.path;
    this.stance = d.stance;
    this.accept_foreign = d.accept_foreign;
    this.accept_us = d.accept_us;
  }
  choose(_w: World, _t: Team, r: number): Action[] {
    return (this.d.actions[String(r)] ?? []).map((a) => [...a] as Action);
  }
  scale_state(): string {
    return this.d.plant_states[this.i++];
  }
  accept_ally(): boolean {
    return this.d.ally_answers[this.j++];
  }
}

function play(game: { seed: number; scripts: Script[] }, stepwise = false): World {
  const w = new World(game.scripts.map((s) => [s.company, new ScriptPolicy(s)]), RULES, new Mulberry32(game.seed));
  if (!stepwise) {
    w.play();
    return w;
  }
  for (const r of [1, 2, 3]) {
    w.round = r;
    const ctx = w.beginRound(r);
    for (const name of STEPS) assertEquals(w.applyStep(ctx), name);
  }
  w.reckoning();
  return w;
}

const near = (a: number, b: number, what: string) => assert(Math.abs(a - b) <= 1e-6 + 1e-12, `${what}: ${a} vs ${b}`);

function check(w: World, exp: GoldenExpected, g: number) {
  // landed: the same needs, the same rounds, in the same order (payouts walk it in order)
  assertEquals(JSON.stringify(w.landed), JSON.stringify(exp.landed), `game ${g} landed`);
  assertEquals(w.events, exp.events, `game ${g} events`);
  assertEquals(w.teams.length, exp.teams.length);
  w.teams.forEach((t, i) => {
    const e = exp.teams[i], at = `game ${g} team ${i} (${e.company})`;
    assertEquals(t.co, e.company, at);
    near(t.tokens, e.tokens, at + " tokens");
    near(t.charge, e.charge, at + " charge");
    assertEquals(t.failed, e.failed, at + " failed");
    assertEquals(JSON.stringify(t.ready_at_landing), JSON.stringify(e.served), at + " served");
    assertEquals(t.log, e.log, at + " log");
    // the ledger: the same movements, in the same order, by the same amounts
    assertEquals(t.ledger.length, e.ledger.length, at + " ledger length");
    t.ledger.forEach((x, k) => {
      assertEquals(x.slice(0, 3), e.ledger[k].slice(0, 3), `${at} ledger ${k}`);
      near(x[3], e.ledger[k][3] as number, `${at} ledger ${k} amount`);
    });
  });
  w.results().forEach((r, i) => {
    near(r.value, exp.results[i].value, `game ${g} result ${i} value`);
    near(r.ledger.reduce((sum, x) => sum + x[3], 0), r.value, `game ${g} result ${i} ledger sums to value`);
    assertEquals(r.ok, exp.results[i].ok, `game ${g} result ${i} ok`);
  });
}

type GoldenExpected = {
  landed: Record<string, number>;
  events: string[];
  teams: { company: string; tokens: number; charge: number; failed: boolean; served: Record<string, string>; log: string[][]; ledger: [number, string, string, number][] }[];
  results: { value: number; ok: boolean }[];
};

Deno.test("rules.json: the function's copy is the handoff's, and the golden games were played under it", () => {
  assertEquals(RULES, read("games/prepared-plant/rules.json"));
  assertEquals(GOLDEN.rules, RULES.params);
});

Deno.test("golden games: 30 with six tables, 10 with four, and a rental is refused in some of the small rooms", () => {
  assertEquals(GOLDEN.games.map((g: { scripts: Script[] }) => g.scripts.length), [...Array(30).fill(6), ...Array(10).fill(4)]);
  assert(GOLDEN.games.slice(30).some((g: unknown) => JSON.stringify(g).includes("RentFailed")));
});

GOLDEN.games.forEach((game: { seed: number; scripts: Script[]; expected: GoldenExpected }, g: number) => {
  Deno.test(`golden game ${g} (seed ${game.seed}) matches engine.py`, () => {
    check(play(game), game.expected, g);
  });
});

Deno.test("golden games: applying the steps one at a time is the same game", () => {
  GOLDEN.games.forEach((game: { seed: number; scripts: Script[]; expected: GoldenExpected }, g: number) => {
    check(play(game, true), game.expected, g);
  });
});

Deno.test("a team's state is plain data: it survives a JSON round trip", () => {
  const w = play(GOLDEN.games[0]);
  for (const t of w.teams) assertEquals(JSON.parse(JSON.stringify(t)), { ...t });
});
