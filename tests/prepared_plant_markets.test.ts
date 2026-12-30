// Needs no table plays in: quieter on the wall, and under their own heading on the Market card.

import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { STEPS } from "../supabase/functions/prepared-plant/engine.ts";
import { type Bundle, hand, replay, wallView } from "../supabase/functions/prepared-plant/game.ts";
import { RULES } from "../supabase/functions/prepared-plant/handler.ts";
import { memoPaths } from "../supabase/functions/prepared-plant/memos.ts";

const COS = ["Halvoy", "Kaldvik", "Nodula", "Switchyard"];
type Opts = { fixed?: boolean; pivot?: [string, string]; paths?: Record<string, string> };
function room({ fixed = true, pivot, paths = {} }: Opts = {}, applied = 0): Bundle {
  return {
    room: { id: "x", name: "x", seed: 7, salt: "", phase: "plan", round: 1, applied, plan_minutes: 8, version: 1, created_at: "" },
    teams: COS.map((company, ord) => ({ room_id: "x", id: company, name: `Table ${ord + 1}`, company, size: 4, ord, path: paths[company] ?? memoPaths(RULES, company)[0], ...(fixed ? { paths: memoPaths(RULES, company) } : {}), stance: "VCH", sealed_at: "x", bot: null })),
    submissions: pivot ? [{ room_id: "x", team_id: pivot[0], round: 1, cards: [{ seat: "tech", card: "Pivot", target: pivot[1] }], allies: [], plant_state: "idle", foreign: false, us: false, by: "tech", at: "" }] : [],
    seats: [], rounds: [], estimates: [], taps: [], memos: [], tabled: [], log: [],
  } as unknown as Bundle;
}
const quiet = (b: Bundle) => wallView(RULES, b).needs.filter((n) => n.quiet).map((n) => n.id).sort();
const market = (b: Bundle, co: string) => hand(RULES, replay(RULES, b, { round: 1, applied: b.room.applied, reckoned: false }).world!, COS.indexOf(co), b.teams, 1).find((c) => c.id === "Market")!;

Deno.test("the wall keeps all six needs, and quietens those no offered pathway serves", () => {
  assertEquals(wallView(RULES, room()).needs.length, 6);
  assertEquals(quiet(room()), ["food", "water"]);
});

Deno.test("the wall gives away neither a sealed pathway nor where a pivot went", () => {
  const a = room({ fixed: false }), b = room({ fixed: false, paths: { Halvoy: "P2", Nodula: "P2", Switchyard: "P9" } });
  assertEquals(quiet(a), quiet(b)); // same offer, different seals: same wall
  for (const pivot of [["Halvoy", "P2"], ["Halvoy", "P1"], ["Kaldvik", "P7"], ["Switchyard", "P9"]] as [string, string][]) {
    assertEquals(quiet(room({ pivot })), ["food", "water"], "a pivot not yet resolved shows nothing");
    const after = room({ pivot }, STEPS.length), w = wallView(RULES, after);
    assert(w.moves.some((m) => m.endsWith(" pivots")), String(w.moves));
    assertEquals(quiet(after), []);
  }
});

Deno.test("the Market card: your needs first, the others under their own heading, none removed", () => {
  const h = market(room(), "Halvoy"), k = market(room(), "Kaldvik"), s = market(room(), "Switchyard");
  assertEquals(h.targets.map((t) => [t.label, t.group ?? null]), [["Nitrogen · you serve it", null], ["Food · only if you pivot", "Not your market"], ["Water · you don't serve it", "Not your market"]]);
  for (const c of [k, s]) {
    assertEquals(c.targets.length, 3);
    assert(c.targets.every((t) => t.group === "Not your market"));
    assert(c.note.startsWith("What you serve already has a buyer. "));
  }
  assertFalse(h.note.includes("already has a buyer"));
  assertEquals(s.targets.find((t) => t.id === "water")!.label, "Water · only if you pivot");
  const p = market(room({ pivot: ["Halvoy", "P2"] }, STEPS.length), "Halvoy");
  assertEquals(p.targets.filter((t) => !t.group).map((t) => t.id), ["food"]);
  assertEquals(p.targets.find((t) => t.id === "nitrogen")!.label, "Nitrogen · you don't serve it");
});
