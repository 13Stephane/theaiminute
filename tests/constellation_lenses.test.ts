// The Bet and Peers lenses: computed in the page from the snapshot alone.
// Figures tie to the measures the snapshot already carries.

import { assert, assertAlmostEquals, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { buildSnapshot, type CompanyFacts } from "../supabase/functions/constellation/snapshot.ts";
import * as C from "../constellation/lib.js";

const snap = (t: string) => buildSnapshot(
  JSON.parse(Deno.readTextFileSync(new URL(`./fixtures/${t}_companyfacts.json`, import.meta.url))) as CompanyFacts,
  t.toUpperCase(), 5, new Date("2026-12-21T12:00:00Z"));

Deno.test("bet: Amazon's window ties to the measures, and reads as building", () => {
  const s = snap("amzn");
  C.setCurrency(s.currency);
  try {
    const b = C.betLens(s)!;
    const m21 = s.measures[2021]!, m25 = s.measures[2025]!;
    assertEquals([b.window.from, b.window.to], [2021, 2025]);
    assertAlmostEquals(b.window.new_capital, m25.avg_ic! - m21.avg_ic!, 1);
    assertAlmostEquals(b.window.roiic!, (m25.nopat - m21.nopat) / (m25.avg_ic! - m21.avg_ic!), 1e-12);
    assertAlmostEquals(b.window.roiic!, 0.2313, 1e-4);
    assertAlmostEquals(b.window.capex_da!, 1.6104, 1e-4);
    assertMatch(b.read[0], /spent \$392\.2B on capex, 1\.6× its depreciation .*building well beyond what wears out/);
    assertMatch(b.read[2], /23\.1% .* above the 19\.4% the whole base earns/);
    // The first year has no prior year to compare with.
    assertEquals(b.rows[0].roiic, null);
  } finally { C.setCurrency("USD"); }
});

Deno.test("bet: stress cushions are the distance to each threshold", () => {
  const s = snap("amzn"), m = s.measures[2025]!, b = C.betLens(s)!;
  const [roic, icr, lev] = b.stress;
  assertAlmostEquals(roic.cushion!, 1 - s.conventions.wacc / m.roic!, 1e-12);
  assertAlmostEquals(roic.cushion!, 0.536, 1e-3);                    // operating profit can fall 54% before ROIC meets WACC
  assertAlmostEquals(icr.cushion!, 1 - C.STRESS.icr / m.icr!, 1e-12);
  assertAlmostEquals(lev.cushion!, 1 - m.lease_adj_debt_ebitda! / C.STRESS.lev, 1e-12);
});

Deno.test("bet: capital that shrank or barely grew gets no return on new capital, and says why", () => {
  const sap = C.betLens(snap("sap"))!;
  assertEquals(sap.window.roiic, null);
  assert(sap.read.some((l) => l.startsWith("Capital did not grow")));
  const asml = C.betLens(snap("asml"))!;      // +11%, under the 20% floor
  assertEquals(asml.window.roiic, null);
  assert(asml.read.some((l) => l.includes("came from the capital already in place")));
  // A year carries a return on new capital only when capital grew a tenth or more that year.
  const a = snap("asml");
  asml.rows.forEach((r: { year: number; roiic: number | null; new_capital: number | null }, k: number) => {
    if (r.roiic === null || k === 0) return;
    assert(r.new_capital! >= C.ROIIC_MIN_YEAR * a.measures[asml.rows[k - 1].year]!.avg_ic!);
  });
  const deo = C.betLens(snap("deo"))!;        // profit fell while capital grew
  assert(deo.window.roiic! < 0);
  assert(deo.read.some((l) => l.startsWith("After-tax operating profit fell while capital grew")));
  assertEquals(deo.window.capex_da, null);      // Diageo files no standard capex tag
});

Deno.test("bet: withheld when a gate failed", () => {
  const s = snap("amzn");
  assertEquals(C.betLens({ ...s, measurable: false }), null);
});

Deno.test("peers: one row per company in its own latest year, ratios only", () => {
  const rows = ["amzn", "sap", "nvo", "asml", "ul", "deo"].map((t) => C.peerRow(snap(t)));
  const amzn = rows[0], s = snap("amzn"), m = s.measures[2025]!;
  assertEquals([amzn.ticker, amzn.year, amzn.currency], ["AMZN", 2025, "USD"]);
  assertEquals(amzn.roic, m.roic);
  assertEquals(amzn.lev, m.lease_adj_debt_ebitda);
  assertAlmostEquals(amzn.gross_margin!, 0.503, 1e-3);
  assertEquals(rows[1].currency, "EUR");
  assertEquals(rows[5].capex_rev, null);         // Diageo: no capex tag
  assertEquals(C.peerRank(rows, "roic", "SAP"), "4th of 6");
  assertEquals(C.peerRank(rows, "lev", "SAP"), "2nd of 6");          // lower is better
  assertEquals(C.peerRank(rows, "capex_rev", "SAP"), "5th highest of 5"); // no better direction; Diageo has no value
  assertEquals(C.peerRank(rows.slice(0, 1), "roic", "AMZN"), null);
  // A company whose gates failed keeps its margins but no ROIC.
  const failed = C.peerRow({ ...s, measurable: false });
  assertEquals([failed.roic, failed.fcf_margin, failed.lev], [null, null, null]);
  assertAlmostEquals(failed.ebit_margin!, amzn.ebit_margin!, 1e-12);
});

Deno.test("peers: the set from a link or storage is clean", () => {
  assertEquals(C.parsePeers("wmt, cost;TGT  WMT amzn bad$ x", "AMZN"), ["WMT", "COST", "TGT", "X"]);
  assertEquals(C.parsePeers("A,B,C,D,E,F,G,H,I,J").length, 8);
  assertEquals(C.parsePeers(null), []);
});

Deno.test("charts: the dot strip labels the focus company; the cushion bar is empty when crossed", () => {
  const rows = ["amzn", "sap", "nvo"].map((t) => C.peerRow(snap(t)));
  const svg = C.dotStrip({ rows, key: "roic", fmt: (v: number) => C.pct(v), focus: "SAP", label: "ROIC" });
  assertMatch(svg, /SAP 24\.4%/);
  assertEquals((svg.match(/<circle/g) ?? []).length, 3);
  assertMatch(C.dotStrip({ rows: rows.map((r) => ({ ...r, roic: null })), key: "roic", fmt: String, focus: "SAP", label: "x" }), /No company/);
  const crossed = C.cushionBar({ label: "x", cushion: 0, of: "EBIT" });
  assertEquals((crossed.match(/<rect/g) ?? []).length, 1);
});
