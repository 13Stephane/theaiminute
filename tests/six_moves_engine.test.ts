// The Six Moves engine on the server is the page's engine: the same text, run as
// a module. Golden games pin what it does, so a change to the rules shows up here.

import { assert, assertEquals } from "jsr:@std/assert@1";
import * as E from "../supabase/functions/six-moves/engine.js";
import { engineModule, OUT, PAGE } from "./six_moves_engine_extract.ts";

const CASES: Record<string, any> = E.GAME_DATA.cases;
const GOLDEN = JSON.parse(await Deno.readTextFile(new URL("./six_moves_golden.json", import.meta.url)));

function result(rep: any) {
  const f = rep.final;
  return { rounds: rep.rounds.length, P: f.P, T: f.T, R: f.R, tok: f.tok, ended: f.ended, total: rep.score.total, verdict: rep.score.verdict,
    checks: rep.score.checks.map((c: any) => c.status), lines: rep.rounds.map((R: any) => R.lines.length) };
}

Deno.test("engine.js is the page's engine block, byte for byte (rerun tests/six_moves_engine_extract.ts after changing the page)", async () => {
  assertEquals(await Deno.readTextFile(OUT), engineModule(await Deno.readTextFile(PAGE)));
});

Deno.test("31 golden games replay on the server exactly as the page scored them, the traced team at 82", () => {
  assertEquals(GOLDEN.games.length, 31);
  const cases = new Set(GOLDEN.games.map((g: any) => g.case + ":" + g.draw.fav));
  assertEquals(cases.size, 6, "three cases, both worlds");
  for (const g of GOLDEN.games) {
    const rep = E.replay(CASES[g.case], g.team, { draws: { [g.case]: g.draw } });
    assertEquals(result(rep), g.expect, g.name);
  }
  assertEquals(GOLDEN.games[0].expect.total, 82);
  assertEquals(GOLDEN.games[0].expect.verdict, "Won the market, lost the room");
});

Deno.test("a one-number change to the rules fails at least one golden game", () => {
  let failed = 0;
  for (const g of GOLDEN.games) {
    const cs = structuredClone(CASES[g.case]);
    cs.start.tok += 1;
    const rep = E.replay(cs, g.team, { draws: { [g.case]: g.draw } });
    if (JSON.stringify(result(rep)) !== JSON.stringify(g.expect)) failed++;
  }
  assert(failed > 0);
});
