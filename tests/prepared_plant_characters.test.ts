// The four characters a bot table can play: their genes, and a line that can
// only repeat what the wall already names their team for.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { type Rules, World } from "../supabase/functions/prepared-plant/engine.ts";
import { Bot, genesFor, randomGenes } from "../supabase/functions/prepared-plant/bots.ts";
import { CHARACTERS, KINDS, lineFor, LINES, publicMoves } from "../supabase/functions/prepared-plant/characters.ts";
import { STANCE_NAMES, type TeamRow, wallMoves } from "../supabase/functions/prepared-plant/game.ts";
import { memoPaths } from "../supabase/functions/prepared-plant/memos.ts";
import { Mulberry32 } from "../supabase/functions/prepared-plant/prng.ts";
import { setup } from "./prepared_plant_play.ts";

const RULES: Rules = JSON.parse(Deno.readTextFileSync(new URL("../supabase/functions/prepared-plant/rules.json", import.meta.url)));
const FOUR = ["Halvoy", "Kaldvik", "Nodula", "Switchyard"];
const game = (s: number, who: (i: number) => typeof CHARACTERS[number] | null) =>
  new World(FOUR.map((co, i) => [co, new Bot(co, who(i) ? genesFor(RULES, co, who(i)!, s, i) : randomGenes(RULES, co, new Mulberry32(s * 8 + i)))]), RULES, new Mulberry32(s));

Deno.test("characters: genes for every company, on a pathway with memos, that win between 35% and 75%", () => {
  for (const co of Object.keys(RULES.companies)) for (const c of CHARACTERS) assert(memoPaths(RULES, co).includes(genesFor(RULES, co, c, 1, 0).path), `${co} ${c}`);
  FOUR.forEach((co, i) => {
    for (const c of CHARACTERS) {
      let won = 0;
      for (let s = 0; s < 400; s++) {
        const w = game(50_000 + s, (j) => j === i ? c : null);
        w.play();
        if (w.results()[i].ok) won++;
      }
      assert(won >= 140 && won <= 300, `${co} ${c}: ${won / 400}`);
    }
  });
});

Deno.test("characters: with a different one at each table, nobody wins below 35% or above 75%, however they are seated", () => {
  const orders = (a: string[]): string[][] => a.length < 2 ? [a] : a.flatMap((x) => orders(a.filter((y) => y !== x)).map((p) => [x, ...p]));
  for (const seat of orders([...CHARACTERS])) {
    const won = [0, 0, 0, 0], N = 400;
    for (let s = 0; s < N; s++) {
      const w = game(80_000 + s, (i) => seat[i] as typeof CHARACTERS[number]);
      w.play();
      w.results().forEach((x, i) => { if (x.ok) won[i]++; });
    }
    won.forEach((n, i) => assert(n >= 0.35 * N && n <= 0.75 * N, `${FOUR[i]} ${seat[i]} among ${seat}: ${n / N}`));
  }
});

Deno.test("characters: a line says only what the wall names the team for, whatever is hidden", () => {
  const WALL: Record<string, RegExp> = { ally: / ally$/, market: / makes the /, pivot: / pivots$/, us: / to the US$/, abroad: / takes a plant abroad$/, lost: / loses its plant abroad$/, plant: / builds a plant$/, approval: / files for approval$/, raise: / raises money/, retire: / a legacy unit$/ };
  const names = ["Alder", "Birch", "Cedar", "Dogwood"], teams = names.map((name, i) => ({ id: "t" + i, name })) as TeamRow[], heard = new Set<string>();
  for (let s = 0; s < 400; s++) {
    const said = names.map(() => new Set<string>());
    const w = game(60_000 + s, (i) => CHARACTERS[(i + s) % 4]);
    for (const r of [1, 2, 3]) {
      const a = structuredClone({ teams: w.teams, created: w.created }) as unknown as World;
      w.round = r;
      w.do_round(r);
      const wall = wallMoves(RULES, teams, { ...a, landed: {} } as World, w, r);
      // the same public state with everything hidden changed
      const other = structuredClone({ teams: w.teams, created: w.created }) as unknown as World;
      for (const t of other.teams) Object.assign(t, { path: "P9", stance: "ARC", tokens: -99, tested: !t.tested, band_known: !t.band_known, route_slow: !t.route_slow, scouted: !t.scouted, known: [], contract: {}, mm_start: {}, s_state: "idle", needs: [] });
      names.forEach((name, i) => {
        const moves = publicMoves(a, w, i, r, (j) => names[j], (n) => n);
        for (const m of moves) assert(wall.some((x) => x.includes(name) && WALL[m.kind].test(x) || m.kind === "market" && x.startsWith(name + " makes the ")), `${name} ${m.kind}: ${wall}`);
        if (!moves.length) assert(!wall.some((x) => x.includes(name)), `${name} is on the wall: ${wall}`);
        assertEquals(publicMoves(a, other, i, r, (j) => names[j], (n) => n), moves);
        for (const c of CHARACTERS) heard.add(lineFor(c, moves, r));
        const line = lineFor(CHARACTERS[(i + s) % 4], moves, r);
        assert(!said[i].has(line), "said twice in one game: " + line);
        said[i].add(line);
      });
    }
  }
  assert(heard.size > 20, "the lines vary: " + heard.size);
});

Deno.test("characters: no template names a pathway, stance, lean, memo, test, scout, bid or contract", () => {
  const bad = new RegExp("\\b(" + ["tests?", "tested", "scout\\w*", "memos?", "lean", "early", "late", "odds", "bids?", "contracts?", "rent\\w*", "warm", "idle", "stance", "pathway", "route", "slow", ...Object.values(STANCE_NAMES), ...Object.values(RULES.pathways).map((p) => p.name)].join("|") + ")\\b", "i");
  for (const c of CHARACTERS) for (const k of KINDS) for (const x of [LINES[c][k]].flat()) assert(x && !bad.test(x) && !/—|\b(again|more|still|another|this round)\b/i.test(x), `${c} ${k}: ${x}`);
});

Deno.test("characters: a room of four plays through the server, one line each after every round", async () => {
  const { send } = setup();
  const c = await send("POST", "/api/room/create", { id: "room-c", seed: 11, fix_paths: true, teams: FOUR.map((company, i) => ({ id: "t" + i, name: "Table " + (i + 1), company, size: 4, bot: CHARACTERS[i] })) });
  assertEquals(c.status, 200, JSON.stringify(c.json));
  const wall = async () => (await send("GET", "/api/state", undefined, { code: c.json.codes.room })).json;
  for (const r of [1, 2, 3]) {
    await send("POST", "/api/round/open", { room: "room-c" });
    if (r === 1) assert((await wall()).teams.every((t: { says: unknown }) => t.says === null), "nothing done, nothing said");
    await send("POST", "/api/round/lock", { room: "room-c", round: r });
    for (let k = 0; k < 12; k++) assertEquals((await send("POST", k === 8 ? "/api/console/roll" : "/api/console/step", { room: "room-c", expect: `${r}.${k}` })).status, 200);
    const v = await wall();
    assert(v.teams.every((t: { character: string; says: { year: number; text: string } }) => t.character && t.says.text && t.says.year === [2029, 2033, 2037][r - 1]));
    assert(!/"(path|stance|genes)"/.test(JSON.stringify(v)));
  }
});
