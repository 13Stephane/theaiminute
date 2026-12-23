// VC control: a spin-out with VC money and no plant at the end of 2033 loses 30%
// of what it earns, for good. Raising VC again must not cancel that.

import { assertAlmostEquals, assertEquals } from "jsr:@std/assert@1";
import { capture, STEPS } from "../supabase/functions/prepared-plant/engine.ts";
import { type Bundle, replay } from "../supabase/functions/prepared-plant/game.ts";
import { RULES } from "../supabase/functions/prepared-plant/handler.ts";

type Move = [card: string, target: string];
function nodula(rounds: Move[][]) {
  const team = (id: string, ord: number, company: string, size: number) => ({ room_id: "x", id, name: id, company, size, ord, path: "P3", stance: "VCH", sealed_at: "x", bot: null });
  const b = {
    room: { id: "x", name: "x", seed: 5, salt: "", phase: "plan", round: 1, applied: 0, plan_minutes: 8, version: 1, created_at: "" },
    teams: [team("t1", 0, "Nodula", 3), team("t2", 1, "Halvoy", 4)],
    submissions: rounds.map((ms, k) => ({ room_id: "x", team_id: "t1", round: k + 1, cards: ms.map(([card, target]) => ({ seat: "market", card, target })), allies: [], plant_state: "idle", foreign: false, us: false, by: "tech", at: "" })),
    seats: [], rounds: [], estimates: [], taps: [], memos: [], tabled: [], log: [],
  } as unknown as Bundle;
  const w = replay(RULES, b, { round: 3, applied: STEPS.length, reckoned: true }, false).world!;
  return { t: w.teams[0], keep: capture(w.teams[0], RULES.params) };
}
const VC: Move = ["Position", "vc"], PLANT: Move = ["Build", "S"];

Deno.test("VC control lasts: raising VC again in 2037 still leaves investors their cut, and still brings the money", () => {
  const once = nodula([[VC], [], []]), again = nodula([[VC], [], [VC]]);
  assertEquals([once.t.vc, again.t.vc], ["control", "control"]);
  assertAlmostEquals(once.keep, 1 - RULES.params.vc_control_cut);
  assertAlmostEquals(again.keep, once.keep);
  assertAlmostEquals(again.t.tokens - once.t.tokens, RULES.params.raise_amt.vc);
  assertAlmostEquals(again.t.charge, 2 * once.t.charge);
});

Deno.test("VC control needs both the money and the missing plant at the end of 2033", () => {
  assertEquals(nodula([[VC], [PLANT], []]).t.vc, true); // a plant in time
  assertEquals(nodula([[VC], [PLANT], [VC]]).t.vc, true); // and raising again costs no control
  assertEquals(nodula([[], [], [VC]]).t.vc, true); // first raised after the check
  assertEquals(nodula([[], [], []]).t.vc, false);
});
