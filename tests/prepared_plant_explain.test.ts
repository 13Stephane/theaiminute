// The phone's explanations (supabase/functions/prepared-plant/explain.ts):
// what a stance is said to rule out is what the engine refuses, and every
// number moves with the rules.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { type Action, World } from "../supabase/functions/prepared-plant/engine.ts";
import { allyNote, bidNote, leanNote, pathwayNote, plantNotes, stanceNote } from "../supabase/functions/prepared-plant/explain.ts";
import { NEED_SHORT, wallView } from "../supabase/functions/prepared-plant/game.ts";
import { RULES } from "../supabase/functions/prepared-plant/handler.ts";

Deno.test("stances: each line names exactly what the engine refuses", () => {
  const refuses = (stance: string) => {
    const legal = (a: unknown[]) => World.prototype.legal.call({}, { stance, pivoted: false, found: false } as never, a as Action);
    return [["Build", "P"], ["Build", "S"], ["Build", "A"], ["Build", "C"], ["Rent", "S"], ["Rent", "C"], ["Ally", "P"], ["Ally", "S"], ["Ally", "A"], ["Ally", "C"], ["Ally", 1]]
      .filter((a) => !legal(a)).map((a) => a.join(" "));
  };
  const all = ["Ally P", "Ally S", "Ally A", "Ally C", "Ally 1"];
  const said: Record<string, [string, string[]]> = {
    IP: ["Build a plant or a channel, or use a board partner for the product", ["Build S", "Build C", "Ally P"]],
    VCH: ["Rent a plant, or use a board partner for one", ["Rent S", "Ally S"]],
    DIS: ["Use the Ally card", all],
    ARC: ["Rent, or use the Ally card", ["Rent S", "Rent C", ...all]],
  };
  for (const s of RULES.stances) assertEquals([stanceNote(RULES, "Halvoy", ["P3"], s).cant, refuses(s)], said[s]);
  const none = (co: string, paths: string[], s: string) => stanceNote(RULES, co, paths, s).gain.startsWith("No gain");
  assertEquals([none("Halvoy", ["P3"], "IP"), none("Kaldvik", ["P7", "P8"], "IP"), none("Nodula", ["P3"], "IP"), none("Switchyard", ["P4"], "IP")], [true, true, false, true]);
  assertEquals([none("Halvoy", ["P3"], "DIS"), none("Kaldvik", ["P7", "P8"], "DIS"), none("Nodula", ["P3"], "DIS"), none("Switchyard", ["P4"], "DIS")], [true, true, false, false]);
});

Deno.test("every number follows the rules, and the wall tells the size of the lean but never its direction", () => {
  const t = { stance: "VCH", inventor: false, corp: false } as never;
  const lines = (R: typeof RULES) => [allyNote(R, t), bidNote(R, true), JSON.stringify(plantNotes(R, "P3")), pathwayNote(R, "Halvoy", "P3", NEED_SHORT), stanceNote(R, "Nodula", ["P3"], "IP").gain, stanceNote(R, "Nodula", ["P3"], "ARC").gain, stanceNote(R, "Nodula", ["P3"], "DIS").gain, leanNote(R)];
  const other = structuredClone(RULES);
  Object.assign(other.params, { ally_cut: 0.22, contract_fee: 7, carry_idle: 6, drought_hit: 8, ally_cut_ip: 0.09, arch_std_penalty: 9, dis_c_discount: 4, band: 5 });
  const a = lines(RULES), b = lines(other);
  a.forEach((x, i) => assert(x !== b[i], x));
  for (const [i, n] of ["22%", "7", "6", "8", "9%", "9", "4", "5 in 6"].entries()) assert(b[i].includes(n), b[i]);
  for (const co of Object.keys(RULES.companies)) for (const p of RULES.companies[co].nat) assert(pathwayNote(RULES, co, p, NEED_SHORT).length > 20);
  // the wall, before and after the lean is drawn: the same sentence whatever the seed
  const wall = (seed: number) => wallView(RULES, { room: { id: "w", name: "w", seed, salt: "", phase: "plan", round: 1, applied: 0, plan_minutes: 8, version: 1, created_at: "" }, teams: [], seats: [], rounds: [], submissions: [], estimates: [], taps: [], memos: [], tabled: [], log: [] } as never);
  for (const s of [1, 2, 3, 4]) assertEquals([wall(s).lean, "band" in wall(s)], [leanNote(RULES), false]);
});
