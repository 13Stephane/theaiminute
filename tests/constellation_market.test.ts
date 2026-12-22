// What the market expects: the reverse DCF and the typed analyst views.
import { assert, assertAlmostEquals, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { analystAction, AnalystInputError } from "../supabase/functions/admin/analyst.ts";
import * as C from "../constellation/lib.js";
import { MemAnalyst } from "./constellation_analystdb.ts";

const o = { wacc: 0.09, ronic: 0.3, terminal: 0.025, years: 10 };

Deno.test("implied growth: the value at a known growth solves back to it", () => {
  const nopat = 100;
  // flat for ever, with no later growth, is NOPAT over the cost of capital
  assertAlmostEquals(C.dcfValue(nopat, 0, { ...o, terminal: 0 }), nopat / 0.09, 1e-6);
  const s = {
    years: [2024, 2025], conventions: { wacc: 0.09 }, statements: { income: [], balance: [], cash_flow: [], invested_capital: [] },
    measures: { 2024: { nopat: 80, roic: 0.5 }, 2025: { nopat: 100, roic: 0.5 } },
  };
  const x = C.impliedExpectations(s, C.dcfValue(nopat, 0.07, o), o) as { status: string; g: number; history: number };
  assertEquals(x.status, "ok");
  assertAlmostEquals(x.g, 0.07, 1e-6);
  assertAlmostEquals(x.history, 0.25, 1e-9);
});

Deno.test("implied growth: refuses what it cannot solve", () => {
  const s = { years: [2025], conventions: { wacc: 0.09 }, statements: { income: [], balance: [], cash_flow: [], invested_capital: [] }, measures: { 2025: { nopat: -5, roic: -0.1 } } };
  assertEquals(C.impliedExpectations(s, 1000).status, "no_profit");
  assertEquals(C.impliedExpectations(s, 0).status, "no_cap");
  const ok = { ...s, measures: { 2025: { nopat: 100, roic: 0.05 } } };
  assertEquals(C.impliedExpectations(ok, 1000).status, "bad_inputs"); // return below the cost of capital
});

Deno.test("analyst views: saved as typed, bad entries refused, text escaped", async () => {
  const m = new MemAnalyst(), now = new Date("2026-12-22T12:00:00Z");
  const row = { action: "analyst_add", ticker: "nvo", source: "<b>X</b>", rating: "Hold", target_mean: "44.76", price: "38.49", as_of: "2026-12-22", url: "https://example.com/a" };
  await analystAction(row, m.db(), "a@b.c", now);
  assertEquals([m.rows[0].ticker, m.rows[0].target_mean, m.rows[0].currency], ["NVO", 44.76, "USD"]);
  for (const over of [{ url: "javascript:alert(1)" }, { as_of: "2027-05-01" }, { rating: "", target_mean: "", forecast: "" }, { target_low: 9, target_high: 3 }, { currency: "KR" }]) {
    await assertRejects(() => analystAction({ ...row, ...over }, m.db(), "a@b.c", now), AnalystInputError);
  }
  assertEquals(m.rows.length, 1);
  const html = C.analystTable(m.publicRows("NVO"));
  assert(html.includes("&lt;b&gt;X") && html.includes("USD 44.76") && html.includes("+16.3%"));
  assert(!("created_by" in m.publicRows("NVO")[0]));
});
