// Filers outside US GAAP in dollars: ASML (US GAAP in euros), SAP (IFRS, euros),
// Novo Nordisk (IFRS, Danish kroner), Unilever (IFRS, euros) and Diageo (IFRS,
// moved from pounds to dollars in FY2024). Fixtures are SEC companyfacts trimmed
// to the tags the engine reads. Expected figures tie to the facts as filed.

import { assert, assertAlmostEquals, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { buildSnapshot, type CompanyFacts, readingBasis, type Snapshot } from "../supabase/functions/constellation/snapshot.ts";
import { renderPacket } from "../supabase/functions/constellation/packet.ts";
import * as C from "../constellation/lib.js";

const load = (t: string) => JSON.parse(Deno.readTextFileSync(new URL(`./fixtures/${t}_companyfacts.json`, import.meta.url))) as CompanyFacts;
const snap = (t: string) => buildSnapshot(load(t), t.toUpperCase(), 5, new Date("2026-12-21T12:00:00Z"));
const M = (v: number | null | undefined) => (v == null ? null : Math.round(v / 1e6));
const at = (s: Snapshot, key: string, y = s.years[s.years.length - 1]) => {
  const l = Object.values(s.statements).flat().find((x) => x.key === key);
  return l ? { v: M(l.values[y]), tag: l.tags[y], label: l.label } : null;
};
const has = (s: Snapshot, re: RegExp) => s.notes.some((n) => re.test(n));

const ASML = snap("asml"), SAP = snap("sap"), NVO = snap("nvo"), UL = snap("ul"), DEO = snap("deo");

Deno.test("each filer is read in its own taxonomy and reporting currency, and passes its gates", () => {
  const got = [ASML, SAP, NVO, UL, DEO].map((s) => [s.ticker, s.taxonomy, s.currency, s.measurable]);
  assertEquals(got, [
    ["ASML", "us-gaap", "EUR", true],
    ["SAP", "ifrs-full", "EUR", true],
    ["NVO", "ifrs-full", "DKK", true],
    ["UL", "ifrs-full", "EUR", true],
    ["DEO", "ifrs-full", "USD", true],
  ]);
  assertEquals(SAP.schema, "constellation.snapshot.v2");
  assertEquals(at(ASML, "eps_diluted")!.label, "Diluted EPS, \u20ac");
  assertEquals(at(NVO, "eps_diluted")!.label, "Diluted EPS, DKK");
  assert(has(SAP, /in EUR millions/));
  assert(!has(DEO, /millions, as filed/), "dollar figures need no currency note");
});

Deno.test("a filer that changed reporting currency is read in the new one; a dollar translation does not win", () => {
  // Diageo filed in pounds to FY2023, then in dollars with restated comparatives.
  assertEquals(DEO.years, [2022, 2023, 2024, 2025]);
  assertEquals(at(DEO, "revenue")!.v, 27_964);
  // A synthetic filer: old US GAAP facts, current IFRS facts.
  const fact = (end: string, val: number) => ({ val, start: `${Number(end.slice(0, 4)) - 1}${end.slice(4, 8)}${String(Number(end.slice(8)) + 1).padStart(2, "0")}`, end, filed: end, form: "20-F" });
  const moved = {
    cik: 1, entityName: "Moved",
    facts: {
      "us-gaap": { NetIncomeLoss: { units: { EUR: [fact("2018-12-31", 1), fact("2019-12-31", 2)] } } },
      "ifrs-full": { ProfitLoss: { units: { USD: [fact("2023-12-31", 3), fact("2024-12-31", 4)], EUR: [fact("2024-12-31", 4)] } } },
    },
  } as unknown as CompanyFacts;
  assertEquals(readingBasis(moved), { taxonomy: "ifrs-full", currency: "USD", niTag: "ProfitLoss" });
});

Deno.test("SAP: figures tie to the filing, and IFRS cash flows are made comparable", () => {
  assertEquals(SAP.years, [2021, 2022, 2023, 2024, 2025]);
  assertEquals(at(SAP, "revenue"), { v: 36_800, tag: "Revenue", label: "Revenue" });
  assertEquals(at(SAP, "ebit")!.v, 9_617);
  assertEquals(at(SAP, "interest_expense")!.tag, "FinanceCosts");
  // Debt is current plus non-current borrowings, which equals the filed Borrowings total of 6,150.
  assertEquals([at(SAP, "debt_current")!.v, at(SAP, "debt_noncurrent")!.v], [1_600, 4_550]);
  assertEquals(at(SAP, "op_lease_liab")!.v, 1_684);
  assert(!has(SAP, /borrowings total differs/));
  // SAP presents right-of-use assets inside property, plant and equipment: counted once.
  assertEquals(at(SAP, "ppe")!.tag, "PropertyPlantAndEquipmentIncludingRightofuseAssets");
  assertEquals(at(SAP, "ic_rou")!.v, 0);
  assert(has(SAP, /includes the right-of-use assets/));
  // Free cash flow after leases deducts lease principal (299) and interest paid in financing (574).
  const m = SAP.measures[2025]!;
  assertEquals([M(m.fcf), M(m.fcf_after_leases)], [8_417, 8_417 - 299 - 574]);
  assertAlmostEquals(m.roic!, 0.2436, 1e-4);
  assert(has(SAP, /IFRS 16/) && has(SAP, /finance costs, which include lease interest/) && has(SAP, /Interest paid is classified in financing/));
});

Deno.test("Novo Nordisk: one figure tagged as both short-term and current portion is counted once", () => {
  assertEquals(at(NVO, "debt_current"), { v: 12_017, tag: "CurrentPortionOfLongtermBorrowings", label: "Current portion of long-term borrowings" });
  assertEquals(at(NVO, "short_borrowings"), null); // dropped: the same figure, already counted
  // 12,017 + 118,941 = 130,958, the filed Borrowings total.
  assertEquals(at(NVO, "debt_current")!.v! + at(NVO, "debt_noncurrent")!.v!, 130_958);
  // No lease repayment under a standard tag: the measure says what it misses.
  const m = NVO.measures[2025]!;
  assertEquals(M(m.fcf_after_leases), M(m.fcf));
  assert(has(NVO, /no repayment is filed under a standard tag/));
});

Deno.test("Unilever: sales and marketing inside SG&A is shown once; a borrowings total with no split is non-current", () => {
  assertEquals(at(UL, "g_and_a")!.label, "Selling, general and administrative");
  assertEquals(at(UL, "sales_marketing"), null); // inside SG&A in every year, so not shown
  assertEquals(at(UL, "other_opex")!.v, 212); // 50,503 − 26,794 − 836 − 13,624 − 9,037
  assert(has(UL, /filed inside selling, general and administrative/));
  assertEquals(at(UL, "debt_noncurrent"), { v: 26_038, tag: "Borrowings \u2212 current borrowings", label: "Non-current borrowings" });
  assert(has(UL, /Borrowings are filed as a total with no current part/));
  // Unilever shows right-of-use assets apart from PP&E: they enter invested capital.
  assertEquals(at(UL, "ic_rou")!.v, 1_166);
});

Deno.test("ASML: US GAAP in euros reads as before, only the currency changes", () => {
  assertEquals(at(ASML, "revenue")!.v, 32_667);
  assertEquals(at(ASML, "revenue")!.tag, "RevenueFromContractWithCustomerExcludingAssessedTax");
  assert(!has(ASML, /IFRS 16/));
  assertEquals(ASML.conventions.leases, "Capitalised, in invested capital and in debt");
});

Deno.test("the packet names the basis and currency, and carries the new measure", () => {
  const p = renderPacket(SAP);
  assertMatch(p, /annual 10-K and 20-F facts in IFRS/);
  assertMatch(p, /UNITS: EUR millions except EPS \(\u20ac per share\)/);
  assertMatch(p, /\nFree cash flow after leases \| /);
  assertMatch(renderPacket(NVO), /UNITS: DKK millions/);
});

Deno.test("the page formats in the reporting currency and still reads a v1 snapshot as dollars", () => {
  try {
    C.checkSnapshot(SAP);
    assertEquals(C.fmtB(36_800e6), "\u20ac36.8B");
    C.checkSnapshot(NVO);
    assertEquals(C.fmtB(-309_064e6), "\u2212DKK\u00a0309.1B");
    assertEquals(C.fmtB(0), "DKK\u00a00");
    C.checkSnapshot({ ...SAP, schema: "constellation.snapshot.v1", currency: undefined });
    assertEquals(C.fmtB(5e9), "$5.0B");
    // Every line an IFRS packet shows can be cited and found on the page.
    C.checkSnapshot(SAP);
    let n = 0;
    for (const block of renderPacket(SAP).split("\n\n")) {
      const code = block.match(/^\[(IS|BS|CF|IC|M)\]/)?.[1];
      if (!code) continue;
      for (const row of block.split("\n").slice(2)) {
        const label = row.split(" | ")[0];
        const parts = C.parseCitations(`See [${code} FY2025 ${label}].`);
        assert(C.resolveCitation(SAP, parts[1]), `${code} ${label} resolves`);
        n++;
      }
    }
    assert(n > 50, "checked " + n + " lines");
  } finally {
    C.setCurrency("USD");
  }
});
