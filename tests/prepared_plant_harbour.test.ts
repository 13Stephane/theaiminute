// The wall's harbour look (artifacts/prepared-plant/harbour.js): every need has
// a building, the lights follow what the wall is told, and gold means one thing.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { RULES } from "../supabase/functions/prepared-plant/handler.ts";


const DIR = new URL("../artifacts/prepared-plant/", import.meta.url);
const code = Deno.readTextFileSync(new URL("harbour.js", DIR));
const hb = new Function("esc", "WORDS", code + "\nreturn { HB_BUILDINGS, HB_POOL, hbLit, harbourScene, harbourSays };")(
  (s: unknown) => String(s), ["No", "One", "Two", "Three", "Four", "Five", "Six"]);
const need = (id: string, landed: number | null, ready: number, pool = 20, odds = 2) => ({ id, name: id, landed, ready, pool, odds });

Deno.test("harbour: every need in the rules has a building, and no pool outgrows the scale", () => {
  const needs = RULES.needs as Record<string, { D: number }>;
  for (const [n, v] of Object.entries(needs)) {
    assert(hb.HB_BUILDINGS[n], `${n} has no building`);
    assert(v.D * (1 + RULES.params.mm_pool_growth) <= hb.HB_POOL, `${n}, grown, is larger than HB_POOL`);
  }
});

Deno.test("harbour: dark until it lands, ivory if nobody was ready, gold if a team was", () => {
  assertEquals([need("food", null, 0), need("food", 2033, 0), need("food", 2033, 2)].map(hb.hbLit), ["dark", "pale", "gold"]);
  const reflections = (svg: string) => svg.split('class="r"').length - 1;
  assertEquals(reflections(hb.harbourScene([need("food", 2033, 0), need("water", null, 0)])), 0);
  assertEquals(reflections(hb.harbourScene([need("food", 2033, 2)])), 2 * reflections(hb.harbourScene([need("food", 2033, 1)])));
});

Deno.test("harbour: gold is used only for a need a team was ready for", () => {
  const css = Deno.readTextFileSync(new URL("harbour.css", DIR)).replace(/\/\*[\s\S]*?\*\//g, "");
  for (const rule of css.match(/[^{}]+\{[^{}]*#F3BF66[^{}]*\}/gi) ?? []) assert(/\.gold|\.r\{/.test(rule), rule);
  assert(!/var\(--gold\)/.test(css));
});

Deno.test("harbour: the sentence counts the needs that landed and those the room was ready for", () => {
  const a = need("food", 2033, 0), b = need("water", 2033, 1);
  assertEquals(hb.harbourSays([]), "Nothing landed.");
  assertEquals(hb.harbourSays([a]), "One need landed. Nobody was ready.");
  assertEquals(hb.harbourSays([b]), "One need landed. The room was ready.");
  assertEquals(hb.harbourSays([a, b]), "Two needs landed. The room was ready for one.");
  assertEquals(hb.harbourSays([b, b]), "Two needs landed. The room was ready for both.");
});
