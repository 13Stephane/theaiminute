// The snapshot engine on Amazon's filed 10-K facts (tests/fixtures/amzn_companyfacts.json,
// SEC companyfacts trimmed to the tags the engine reads). The expected figures
// are the ones the console mockup shows, computed independently in Python.

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "jsr:@std/assert@1";
import { buildSnapshot, type CompanyFacts, fyLabel, SnapshotError } from "../supabase/functions/constellation/snapshot.ts";
import { INSTRUCTIONS, renderPacket } from "../supabase/functions/constellation/packet.ts";

const AMZN = JSON.parse(Deno.readTextFileSync(new URL("./fixtures/amzn_companyfacts.json", import.meta.url))) as CompanyFacts;
const s = buildSnapshot(AMZN, "AMZN", 5, new Date("2026-12-21T12:00:00Z"));
const M = (v: number | null | undefined) => (v == null ? null : Math.round(v / 1e6));
const line = (group: keyof typeof s.statements, key: string) => s.statements[group].find((l) => l.key === key)!;

Deno.test("five fiscal years, all gates pass", () => {
  assertEquals(s.years, [2021, 2022, 2023, 2024, 2025]);
  assertEquals(s.period_end["2025"], "2025-12-31");
  assertEquals(s.cik, "0001018724");
  assertEquals(s.gates.map((g) => [g.id, g.pass]), [["lines", true], ["balances", true], ["ic_reconciles", true]]);
  assert(s.measurable);
});

Deno.test("income statement ties to the filing", () => {
  const y = 2025;
  assertEquals(M(line("income", "revenue").values[y]), 716_924);
  assertEquals(M(line("income", "ebit").values[y]), 79_975);
  assertEquals(M(line("income", "pretax").values[y]), 97_311);
  assertEquals(M(line("income", "net_income").values[y]), 77_670);
  // Fulfillment and technology are company tags the API does not serve: derived as the residual.
  assertEquals(s.statements.income.find((l) => l.key === "other_opex")!.derived, true);
  assertEquals(s.years.map((y) => M(line("income", "other_opex").values[y])), [131_225, 158_775, 177_008, 187_812, 222_234]);
  assertEquals(line("income", "revenue").tags[y], "RevenueFromContractWithCustomerExcludingAssessedTax");
  // EBIT + interest income − interest expense + other = pretax
  const v = (k: string) => line("income", k).values[y]!;
  assertEquals(M(v("ebit") + v("interest_income") - v("interest_expense") + v("other_income")), 97_311);
});

Deno.test("invested capital on both routes", () => {
  const ic = (k: string) => s.years.map((y) => M(line("invested_capital", k).values[y]));
  assertEquals(ic("ic"), [170_922, 209_352, 239_225, 279_203, 371_803]);
  assertEquals(ic("other_net"), [3_592, 21_637, 30_573, 53_554, 86_622]);
  assertEquals(ic("financing"), [174_514, 230_989, 269_798, 332_757, 458_425]);
  assertEquals(ic("owc"), [-60_812, -63_774, -60_254, -72_677, -94_549]);
});

Deno.test("measures match the mockup", () => {
  const m = (y: number) => s.measures[y]!;
  const roic = s.years.map((y) => Number((m(y).roic! * 100).toFixed(1)));
  assertEquals(roic, [14.3, 5.1, 13.0, 20.9, 19.4]);
  assertEquals(s.years.map((y) => M(m(y).ep)), [7_294, -7_436, 8_927, 30_859, 33_885]);
  assertEquals(s.years.map((y) => Number(m(y).icr!.toFixed(1))), [13.8, 5.2, 11.6, 28.5, 35.2]);
  assertEquals(s.years.map((y) => Number(m(y).debt_ebitda!.toFixed(2))), [0.85, 1.30, 0.78, 0.48, 0.47]);
  assertEquals(s.years.map((y) => Number(m(y).lease_adj_debt_ebitda!.toFixed(2))), [2.23, 2.86, 1.81, 1.22, 1.17]);
  assertEquals(s.years.map((y) => M(m(y).fcf)), [-14_726, -16_893, 32_217, 32_878, 7_695]);
  assertEquals(s.years.map((y) => M(m(y).nopat)), [19_654, 9_676, 29_113, 54_188, 63_180]);
  // The mockup rounded the opening and closing balances to $M before averaging; this does not.
  assertAlmostEquals(m(2021).avg_ic! / 1e6, 137_336, 1);
  assertAlmostEquals(m(2025).net_debt_ebitda!, 0.33, 0.006);
  // ROIC is after-tax margin times capital turns
  assertAlmostEquals(m(2025).roic!, m(2025).after_tax_margin * m(2025).turns!, 1e-12);
});

Deno.test("an unbalanced balance sheet withholds every measure", () => {
  const bad = structuredClone(AMZN);
  const le = bad.facts["us-gaap"].LiabilitiesAndStockholdersEquity.units.USD;
  for (const f of le) if (f.end === "2023-12-31") f.val += 5e9;
  const b = buildSnapshot(bad, "AMZN");
  const g = Object.fromEntries(b.gates.map((x) => [x.id, x]));
  assertEquals(g.balances.pass, false);
  assertEquals(g.balances.years["2023"], false);
  assertEquals(b.measurable, false);
  assert(Object.values(b.measures).every((m) => m === null));
  assert(renderPacket(b).includes("Measures withheld"));
});

Deno.test("a missing required line fails its gate and names the line", () => {
  const bad = structuredClone(AMZN);
  delete bad.facts["us-gaap"].AssetsCurrent;
  const b = buildSnapshot(bad, "AMZN");
  const lines = b.gates.find((x) => x.id === "lines")!;
  assertEquals(lines.pass, false);
  assert(lines.detail.includes("current_assets"));
  assertEquals(b.measurable, false);
});

Deno.test("too little history is refused, not guessed", () => {
  const thin = { cik: 1, entityName: "X", facts: { "us-gaap": {} } } as CompanyFacts;
  assertThrows(() => buildSnapshot(thin, "X"), SnapshotError);
});

Deno.test("fiscal-year labels for 52/53-week years", () => {
  assertEquals(fyLabel("2025-12-31"), 2025);
  assertEquals(fyLabel("2025-06-30"), 2025);
  assertEquals(fyLabel("2027-01-02"), 2026);
  assertEquals(fyLabel("2026-01-31"), 2026);
});

Deno.test("the packet is stable and cites by table code", () => {
  const again = buildSnapshot(AMZN, "AMZN", 5, new Date("2026-12-22T09:00:00Z"));
  assertEquals(renderPacket(again), renderPacket(s)); // the fetch time is not in the cached prefix
  const p = renderPacket(s);
  for (const code of ["[IS]", "[BS]", "[CF]", "[IC]", "[M]"]) assert(p.includes(code), code);
  assert(p.includes("Net sales | 469,822 | 513,983 | 574,785 | 637,959 | 716,924"));
  assert(p.includes("ROIC | 14.3% | 5.1% | 13.0% | 20.9% | 19.4%"));
  assert(p.includes("Economic profit | 7,294 | (7,436) | 8,927 | 30,859 | 33,885"));
  assert(INSTRUCTIONS.includes("[IS FY2025 Net sales]"));
  assert(!/\d{4}-\d{2}-\d{2}T/.test(INSTRUCTIONS + p), "no timestamps in the cached prefix");
});

Deno.test("a lease split filed as total and non-current only still reconciles (Microsoft's pattern)", () => {
  const msftLike = structuredClone(AMZN);
  delete msftLike.facts["us-gaap"].OperatingLeaseLiabilityCurrent;
  const b = buildSnapshot(msftLike, "AMZN");
  assertEquals(b.gates.find((g) => g.id === "ic_reconciles")!.pass, true);
  assertEquals(M(b.statements.invested_capital.find((l) => l.key === "ic")!.values[2025]), 371_803);
});

Deno.test("a lease total with no split is treated as non-current, with a note", () => {
  const unsplit = structuredClone(AMZN);
  delete unsplit.facts["us-gaap"].FinanceLeaseLiabilityNoncurrent;
  delete unsplit.facts["us-gaap"].FinanceLeaseLiabilityCurrent;
  const b = buildSnapshot(unsplit, "AMZN");
  assertEquals(b.measurable, true);
  assert(b.notes.some((n) => n.startsWith("Finance lease liabilities are filed as a total")));
});

Deno.test("tiny invested capital gets a reading note, not a gate", () => {
  assertEquals(s.notes.filter((n) => n.includes("under a tenth of sales")), []);
  const apple = structuredClone(AMZN);
  // Current liabilities up and equity down by the same amount: still balanced, working capital far below zero.
  for (const f of apple.facts["us-gaap"].LiabilitiesCurrent.units.USD) f.val += 300e9;
  for (const f of apple.facts["us-gaap"].StockholdersEquity.units.USD) f.val -= 300e9;
  const b = buildSnapshot(apple, "AMZN");
  assert(b.measurable);
  assert(b.notes.some((n) => n.includes("under a tenth of sales")));
});

// ── derived EBIT: filers with no operating income line ──────────────────────
// Amazon's facts with the filed operating income removed.
function withoutEbit(years: number[], drop: string[] = []): CompanyFacts {
  const f = structuredClone(AMZN) as unknown as { facts: { "us-gaap": Record<string, { units: Record<string, { end: string }[]> }> } };
  const tags = f.facts["us-gaap"];
  const u = tags.OperatingIncomeLoss.units;
  for (const k of Object.keys(u)) u[k] = u[k].filter((x) => !years.includes(Number(x.end.slice(0, 4))));
  for (const t of drop) delete tags[t];
  return f as unknown as CompanyFacts;
}
const all = [2019, 2020, 2021, 2022, 2023, 2024, 2025];

Deno.test("no filed operating income: EBIT is derived from pre-tax income and interest", () => {
  const d = buildSnapshot(withoutEbit(all), "AMZN", 5, new Date("2026-12-21T12:00:00Z"));
  const l = (k: string) => d.statements.income.find((x) => x.key === k)!;
  const y = 2025;
  const want = l("pretax").values[y]! + l("interest_expense").values[y]! - l("interest_income").values[y]!;
  assertEquals(l("ebit").values[y], want);
  assertEquals(l("ebit").tags[y], "derived: pre-tax income + interest expense \u2212 interest income");
  assert(d.measurable);
  assert(d.measures["2025"]!.roic !== null);
  assert(d.notes.some((n) => n.startsWith("No operating income is filed in FY2021")));
});

Deno.test("derived EBIT fills only the years with no filed figure", () => {
  const d = buildSnapshot(withoutEbit([2025]), "AMZN", 5, new Date("2026-12-21T12:00:00Z"));
  const l = d.statements.income.find((x) => x.key === "ebit")!;
  assertEquals(l.tags["2024"], "OperatingIncomeLoss");
  assert(l.tags["2025"]!.startsWith("derived:"));
});

Deno.test("with no interest income filed, only interest expense is added back", () => {
  const d = buildSnapshot(withoutEbit(all, ["InvestmentIncomeInterest", "InvestmentIncomeInterestAndDividend", "InterestIncomeOther"]), "AMZN");
  const l = (k: string) => d.statements.income.find((x) => x.key === k)!;
  assertEquals(l("ebit").values["2025"], l("pretax").values["2025"]! + l("interest_expense").values["2025"]!);
  assertEquals(l("ebit").tags["2025"], "derived: pre-tax income + interest expense");
});

Deno.test("with no interest expense filed, EBIT stays blank and the measures are withheld", () => {
  const d = buildSnapshot(withoutEbit(all, ["InterestExpenseNonoperating", "InterestExpense", "InterestExpenseDebt"]), "AMZN");
  assert(!d.measurable);
});
