// Writes supabase/functions/six-moves/engine.js from the Six Moves page: the
// page's engine block, from "const GAME_DATA" to "setData(GAME_DATA);", byte for
// byte, followed by an export line. The page stays the one place the rules are
// edited; tests/six_moves_engine.test.ts fails when the two drift apart.
//
//   deno run --allow-read --allow-write tests/six_moves_engine_extract.ts

const ROOT = new URL("..", import.meta.url).pathname;
export const PAGE = ROOT + "artifacts/six-moves.html";
export const OUT = ROOT + "supabase/functions/six-moves/engine.js";

export function engineBlock(html: string): string {
  const a = html.indexOf("const GAME_DATA = ");
  const end = "setData(GAME_DATA);";
  const b = html.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error("engine block markers not found in the page");
  return html.slice(a, b + end.length);
}

export function engineModule(html: string): string {
  return "// GENERATED from artifacts/six-moves.html by tests/six_moves_engine_extract.ts. Do not edit:\n" +
    "// change the page, then run that script. The block below is the page's engine, byte for byte.\n" +
    engineBlock(html) + "\n" +
    "export { GAME_DATA, initState, checkSelection, preDue, decisionOpen, resolveRound, replay, scoreOf, getDraw, encodeDraw, cardCost, findCard, eff, COMMIT_IDS, MEASURE_IDS };\n";
}

if (import.meta.main) {
  await Deno.writeTextFile(OUT, engineModule(await Deno.readTextFile(PAGE)));
  console.log("wrote", OUT);
}
