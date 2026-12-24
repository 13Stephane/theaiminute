// Bot tables (supabase/functions/prepared-plant/bots.ts) against the Python
// heuristic player (games/prepared-plant/reference/policy.py). golden.py drew
// each golden team's genes with random_genes and recorded what Policy chose;
// the TypeScript Bot, given the same draws, must choose the same, round by
// round, in all 40 games.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { type Rules, World } from "../supabase/functions/prepared-plant/engine.ts";
import { Bot, genesFor, LEVELS, randomGenes } from "../supabase/functions/prepared-plant/bots.ts";
import { Mulberry32 } from "../supabase/functions/prepared-plant/prng.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const read = (p: string) => JSON.parse(Deno.readTextFileSync(ROOT + p));
const RULES: Rules = read("supabase/functions/prepared-plant/rules.json");
const GOLDEN = read("games/prepared-plant/golden_games.json");
const INC = Object.keys(RULES.companies).filter((c) => RULES.companies[c].kind === "inc");
const SPIN = Object.keys(RULES.companies).filter((c) => RULES.companies[c].kind === "spin");

Deno.test("bots: the TypeScript player chooses what the Python player chose in all 40 golden games", () => {
  GOLDEN.games.forEach((game: { seed: number; scripts: { company: string; path: string; stance: string; actions: Record<string, unknown[]>; plant_states: string[]; ally_answers: boolean[]; accept_foreign: boolean; accept_us: boolean }[]; expected: { results: { value: number; ok: boolean }[] } }, g: number) => {
    const rng = new Mulberry32(1000 + g), k = g < 30 ? 3 : 2; // the last ten are four-table rooms
    const cos = [...rng.sample(INC, k), ...rng.sample(SPIN, k)];
    const bots = cos.map((co) => new Bot(co, randomGenes(RULES, co, rng)));
    assertEquals(cos, game.scripts.map((s) => s.company), `game ${g}: companies`);
    const w = new World(cos.map((co, i) => [co, bots[i]]), RULES, new Mulberry32(game.seed));
    w.play();
    bots.forEach((b, i) => {
      const s = game.scripts[i];
      assertEquals([b.path, b.stance, b.accept_foreign, b.accept_us], [s.path, s.stance, s.accept_foreign, s.accept_us], `game ${g} team ${i}: seal`);
      for (const r of [1, 2, 3]) assertEquals(b.sent[r] ?? [], s.actions[String(r)] ?? [], `game ${g} team ${i} round ${r}`);
      assertEquals(b.states, s.plant_states, `game ${g} team ${i}: plant states`);
      assertEquals(b.answers, s.ally_answers, `game ${g} team ${i}: ally answers`);
    });
    w.results().forEach((x, i) => {
      assert(Math.abs(x.value - game.expected.results[i].value) < 1e-6, `game ${g} team ${i}: value`);
      assertEquals(x.ok, game.expected.results[i].ok);
    });
  });
});

Deno.test("bots: every company has solid and strong genes its stance allows, and novice genes follow the room", () => {
  for (const co of Object.keys(RULES.companies)) {
    for (const level of LEVELS) {
      const g = genesFor(RULES, co, level, 42, 0);
      assert(RULES.companies[co].nat.includes(g.path), `${co} ${level}: path`);
      assert(RULES.stances.includes(g.stance), `${co} ${level}: stance`);
    }
  }
  assertEquals(genesFor(RULES, "Halvoy", "novice", 42, 1), genesFor(RULES, "Halvoy", "novice", 42, 1));
  assert(JSON.stringify(genesFor(RULES, "Halvoy", "novice", 42, 1)) !== JSON.stringify(genesFor(RULES, "Halvoy", "novice", 43, 1)));
});

Deno.test("bots: the levels are ordered, strong above solid above novice, over many rooms", () => {
  const wins = { novice: 0, solid: 0, strong: 0 }, N = 300;
  for (let s = 0; s < N; s++) {
    const rng = new Mulberry32(777 + s);
    const cos = [...rng.sample(INC, 3), ...rng.sample(SPIN, 3)];
    for (const level of LEVELS) {
      // the table in seat 0 plays at `level`, the other five are novices
      const pols = cos.map((co, i) => new Bot(co, i === 0 ? genesFor(RULES, co, level, s, 0) : randomGenes(RULES, co, new Mulberry32(s * 6 + i))));
      const w = new World(cos.map((co, i) => [co, pols[i]]), RULES, new Mulberry32(s));
      w.play();
      if (w.results()[0].ok) wins[level]++;
    }
  }
  assert(wins.strong > wins.solid && wins.solid > wins.novice, JSON.stringify(wins));
});

// ---- bot tables through the server

import { STEPS } from "../supabase/functions/prepared-plant/engine.ts";
import { leadFor } from "../supabase/functions/prepared-plant/game.ts";
import { setup } from "./prepared_plant_play.ts";

Deno.test("a room of one team and three bots plays three rounds, the reckoning and the debrief", async () => {
  const { db, send } = setup();
  assertEquals((await send("POST", "/api/room/create", { id: "x", teams: [{ id: "a", name: "A", company: "Halvoy", size: 4, bot: "genius" }] })).status, 400);
  const c = await send("POST", "/api/room/create", {
    id: "room-b", seed: 11, teams: [
      { id: "us", name: "Us", company: "Halvoy", size: 4 },
      { id: "nov", name: "Novice", company: "Nodula", size: 4, bot: "novice" },
      { id: "sol", name: "Solid", company: "Fjordmark", size: 4, bot: "solid" },
      { id: "str", name: "Strong", company: "Grundstof", size: 4, bot: "strong" },
    ],
  });
  assertEquals(c.status, 200, JSON.stringify(c.json));
  const room = "room-b", code = c.json.codes.room, us = { code, team: c.json.codes.teams.us }, bot = { code, team: c.json.codes.teams.str };

  // the bots sealed at create, with the genes of their level; nobody can play for them
  const bots = db.tables.teams.filter((t) => t.bot);
  assertEquals(bots.map((t) => [t.id, t.bot, !!t.sealed_at]), [["nov", "novice", true], ["sol", "solid", true], ["str", "strong", true]]);
  assertEquals((bots[2].path as string), genesFor(RULES, "Grundstof", "strong", 11, 3).path);
  assertEquals((await send("POST", "/api/room/join", { seat: "tech", device: "d" }, bot)).status, 409);
  assertEquals((await send("POST", "/api/round/open", { room })).status, 409, "the people's table has not sealed");
  assertEquals((await send("POST", "/api/team/seal", { path: "P3", stance: "VCH" }, us)).status, 200);

  for (const r of [1, 2, 3]) {
    assertEquals((await send("POST", "/api/round/open", { room })).status, 200);
    assert(db.tables.memo_deals.filter((m) => m.round === r).every((m) => m.team_id === "us"), "memos go to people only");
    const wall = (await send("GET", "/api/state", undefined, { code })).json;
    assertEquals(wall.teams.map((t: { bot: string | null; submitted: boolean }) => [t.bot, t.submitted]), [[null, false], ["novice", true], ["solid", true], ["strong", true]]);
    assertEquals((await send("POST", "/api/round/submit", { room, round: r, team: "str", cards: [] })).status, 409, "the facilitator cannot send for a bot");
    if (r === 1) {
      await send("POST", "/api/round/table", { round: 1, seat: "ops", cards: ["Build"] }, us);
      const sub = { round: 1, seat: leadFor(4, 1), cards: [{ seat: "ops", card: "Build", target: "S" }], plant_state: "idle", foreign: false, us: false, allies: [] };
      assertEquals((await send("POST", "/api/round/submit", sub, us)).status, 200);
    }
    assertEquals((await send("POST", "/api/round/lock", { room, round: r })).status, 200);
    for (const [k, name] of STEPS.entries()) {
      const res = await send("POST", name === "shocks" ? "/api/console/roll" : "/api/console/step", { room, expect: `${r}.${k}` });
      assertEquals(res.status, 200, JSON.stringify(res.json));
      if (name === "choose") {
        // after the choose step the console shows what each bot sent this round
        const st = (await send("GET", "/api/state?room=" + room)).json;
        const sent = st.submissions.filter((s: { round: number; by: string }) => s.round === r && s.by === "bot");
        assertEquals(sent.map((s: { team_id: string }) => s.team_id).sort(), ["nov", "sol", "str"]);
        assert(sent.every((s: { cards: unknown[] }) => s.cards.length <= 3));
        const wall2 = JSON.stringify((await send("GET", "/api/state", undefined, { code })).json);
        assert(!wall2.includes('"cards"'), "the wall never shows a table's cards");
      }
    }
  }
  assertEquals((await send("POST", "/api/console/step", { room, expect: "3.12" })).json.step, "reckoning");
  const a = (await send("GET", "/api/state?room=" + room)).json, b = (await send("GET", "/api/state?room=" + room)).json;
  assertEquals(a.results, b.results, "a bot room replays the same every time");
  assertEquals(db.tables.submissions.map((s) => s.team_id), ["us"], "no rows are stored for bots");
  const d = await send("GET", `/api/debrief?room=${room}&runs=50`);
  assertEquals(d.status, 200, JSON.stringify(d.json));
  assertEquals(d.json.quality.map((q: { bot: string | null }) => q.bot), [null, "novice", "solid", "strong"]);
});
