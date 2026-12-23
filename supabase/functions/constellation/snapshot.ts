// From SEC companyfacts to the snapshot the console shows: three statements,
// invested capital on two routes, the gates, and the measures.
// Pure: no network, no Supabase, so the tests run it on a saved filing.
//
// Annual facts come from 10-K and 20-F filings (and their amendments). For each
// fiscal period end, the latest filing wins, so restatements override. A line
// lists XBRL tags in order of preference, one list for US GAAP and one for IFRS;
// each year takes the first tag that has a value for that period, and the
// snapshot records which tag it used.
//
// A company is read in one taxonomy (us-gaap, else ifrs-full) and in its own
// reporting currency: the currency its annual net income is filed in.

export const SCHEMA = "constellation.snapshot.v3";

export type Taxonomy = "us-gaap" | "ifrs-full";

export type Conventions = {
  tax_rate: number; wacc: number; tax: string; invested_capital: string;
  leases: string; excess_cash: string; wacc_note: string;
};

const BASE_CONVENTIONS = {
  tax_rate: 0.21,
  wacc: 0.09,
  tax: "21% statutory on EBIT",
  invested_capital: "Operating route: operating working capital + property and equipment + operating-lease assets + goodwill, averaged over opening and closing",
  leases: "Capitalised, in invested capital and in debt",
  excess_cash: "Cash and current marketable securities",
  wacc_note: "9.0%, set by the curator",
};
export const CONVENTIONS: Record<Taxonomy, Conventions> = {
  "us-gaap": BASE_CONVENTIONS,
  "ifrs-full": {
    ...BASE_CONVENTIONS,
    invested_capital: "Operating route: operating working capital + property, plant and equipment + right-of-use assets + goodwill, averaged over opening and closing",
    leases: "All leases on the balance sheet under IFRS 16, in invested capital and in debt; lease costs sit in depreciation and finance costs",
  },
};

const SYMBOLS: Record<string, string> = { USD: "$", EUR: "\u20ac", GBP: "\u00a3", JPY: "\u00a5" };
export const currencySymbol = (c: string) => SYMBOLS[c] ?? c;

type Fact = { val: number; start?: string; end: string; filed: string; form: string; fp?: string };
export type CompanyFacts = {
  cik: number;
  entityName: string;
  facts: Record<string, Record<string, { units: Record<string, Fact[]> }>>;
};

type Kind = "duration" | "instant";
export type LineDef = {
  key: string;
  label: string;
  kind: Kind;
  tags: string[];          // us-gaap
  ifrs?: string[];         // ifrs-full; a line without them is not read for IFRS filers
  ifrsLabel?: string;
  tagLabels?: Record<string, string>; // a label that follows the tag filed in the latest year
  perShare?: boolean;      // unit is currency per share, not currency
  expense?: boolean;       // shown in parentheses
  total?: boolean;         // shown bold
};

const d = (key: string, label: string, tags: string[], o: Partial<LineDef> = {}): LineDef => ({ key, label, kind: "duration", tags, ...o });
const i = (key: string, label: string, tags: string[], o: Partial<LineDef> = {}): LineDef => ({ key, label, kind: "instant", tags, ...o });

export const INCOME: LineDef[] = [
  d("revenue", "Net sales", ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet", "RevenueFromContractWithCustomerIncludingAssessedTax"],
    { total: true, ifrs: ["Revenue", "RevenueFromContractsWithCustomers", "RevenueFromSaleOfGoods"], ifrsLabel: "Revenue", tagLabels: { RevenueFromSaleOfGoods: "Net sales of goods" } }),
  d("cost_of_sales", "Cost of sales", ["CostOfGoodsAndServicesSold", "CostOfRevenue", "CostOfGoodsSold"], { expense: true, ifrs: ["CostOfSales"] }),
  d("rnd", "Research and development", ["ResearchAndDevelopmentExpense"], { expense: true, ifrs: ["ResearchAndDevelopmentExpense"] }),
  d("sales_marketing", "Sales and marketing", ["SellingAndMarketingExpense", "MarketingExpense", "SellingExpense"], {
    expense: true, ifrs: ["SalesAndMarketingExpense", "SellingExpense", "DistributionCosts"],
    tagLabels: { SellingExpense: "Selling expenses", DistributionCosts: "Distribution costs" },
  }),
  d("g_and_a", "General and administrative", ["GeneralAndAdministrativeExpense"], {
    expense: true, ifrs: ["AdministrativeExpense", "GeneralAndAdministrativeExpense", "SellingGeneralAndAdministrativeExpense"],
    tagLabels: { AdministrativeExpense: "Administrative expenses", SellingGeneralAndAdministrativeExpense: "Selling, general and administrative" },
  }),
  d("ebit", "Operating income (EBIT)", ["OperatingIncomeLoss"], { total: true, ifrs: ["ProfitLossFromOperatingActivities"], ifrsLabel: "Operating profit (EBIT)" }),
  d("interest_income", "Interest income", ["InvestmentIncomeInterest", "InvestmentIncomeInterestAndDividend", "InterestIncomeOther"],
    { ifrs: ["FinanceIncome"], ifrsLabel: "Finance income" }),
  d("interest_expense", "Interest expense", ["InterestExpenseNonoperating", "InterestExpense", "InterestExpenseDebt"],
    { expense: true, ifrs: ["FinanceCosts", "InterestExpense", "InterestExpenseOnBorrowings"], ifrsLabel: "Finance costs",
      tagLabels: { InterestExpense: "Interest expense", InterestExpenseOnBorrowings: "Interest on borrowings" } }),
  d("other_income", "Other income (expense), net", ["OtherNonoperatingIncomeExpense"]),
  d("pretax", "Income before taxes", [
    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
  ], { total: true, ifrs: ["ProfitLossBeforeTax"], ifrsLabel: "Profit before tax" }),
  d("tax", "Provision for income taxes", ["IncomeTaxExpenseBenefit"], { expense: true, ifrs: ["IncomeTaxExpenseContinuingOperations"], ifrsLabel: "Income tax expense" }),
  d("equity_method", "Equity-method investment activity", ["IncomeLossFromEquityMethodInvestments"],
    { ifrs: ["ShareOfProfitLossOfAssociatesAndJointVenturesAccountedForUsingEquityMethod"], ifrsLabel: "Share of associates and joint ventures" }),
  d("net_income", "Net income", ["NetIncomeLoss", "ProfitLoss"], { total: true, ifrs: ["ProfitLossAttributableToOwnersOfParent", "ProfitLoss"] }),
  d("eps_diluted", "Diluted EPS", ["EarningsPerShareDiluted"], { perShare: true, ifrs: ["DilutedEarningsLossPerShare", "DilutedEarningsLossPerShareFromContinuingOperations"] }),
  d("da", "Memo: depreciation and amortization", ["DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization"], {
    ifrs: ["DepreciationAndAmortisationExpense", "DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss"],
    tagLabels: { DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss: "Memo: depreciation, amortisation and impairment" },
  }),
];

export const BALANCE: LineDef[] = [
  i("cash", "Cash and cash equivalents", ["CashAndCashEquivalentsAtCarryingValue"], { ifrs: ["CashAndCashEquivalents"] }),
  i("st_securities", "Marketable securities", ["MarketableSecuritiesCurrent", "ShortTermInvestments", "AvailableForSaleSecuritiesDebtSecuritiesCurrent"],
    { ifrs: ["CurrentInvestments", "ShorttermDepositsNotClassifiedAsCashEquivalents"], ifrsLabel: "Current investments" }),
  i("inventory", "Inventories", ["InventoryNet"], { ifrs: ["Inventories"] }),
  i("receivables", "Accounts receivable, net and other", ["AccountsReceivableNetCurrent"],
    { ifrs: ["TradeAndOtherCurrentReceivables", "CurrentTradeReceivables"], ifrsLabel: "Trade and other receivables" }),
  i("current_assets", "Total current assets", ["AssetsCurrent"], { total: true, ifrs: ["CurrentAssets"] }),
  i("ppe", "Property and equipment, net", ["PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization", "PropertyPlantAndEquipmentNet"],
    { ifrs: ["PropertyPlantAndEquipment", "PropertyPlantAndEquipmentIncludingRightofuseAssets"], ifrsLabel: "Property, plant and equipment" }),
  i("op_lease_rou", "Operating leases", ["OperatingLeaseRightOfUseAsset"], { ifrs: ["RightofuseAssets"], ifrsLabel: "Right-of-use assets" }),
  i("goodwill", "Goodwill", ["Goodwill"], { ifrs: ["Goodwill"] }),
  i("other_assets", "Other assets", ["OtherAssetsNoncurrent"]),
  i("total_assets", "Total assets", ["Assets"], { total: true, ifrs: ["Assets"] }),
  i("payables", "Accounts payable", ["AccountsPayableCurrent"], { ifrs: ["TradeAndOtherCurrentPayables", "CurrentTradePayables"], ifrsLabel: "Trade and other payables" }),
  i("accrued", "Accrued expenses and other", ["AccruedLiabilitiesCurrent"]),
  i("unearned", "Unearned revenue", ["ContractWithCustomerLiabilityCurrent"], { ifrs: ["CurrentContractLiabilities"], ifrsLabel: "Contract liabilities" }),
  i("current_liabilities", "Total current liabilities", ["LiabilitiesCurrent"], { total: true, ifrs: ["CurrentLiabilities"] }),
  i("debt_current", "Current portion of long-term debt", ["LongTermDebtCurrent"],
    { ifrs: ["CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings", "CurrentPortionOfLongtermBorrowings"], ifrsLabel: "Current borrowings",
      tagLabels: { CurrentPortionOfLongtermBorrowings: "Current portion of long-term borrowings" } }),
  i("short_borrowings", "Short-term borrowings", ["ShortTermBorrowings", "CommercialPaper"], { ifrs: ["ShorttermBorrowings"] }),
  i("debt_noncurrent", "Long-term debt", ["LongTermDebtNoncurrent"],
    { ifrs: ["NoncurrentPortionOfNoncurrentBorrowings", "LongtermBorrowings"], ifrsLabel: "Non-current borrowings" }),
  i("op_lease_liab", "Operating lease liabilities", ["OperatingLeaseLiability"], { ifrs: ["LeaseLiabilities"], ifrsLabel: "Lease liabilities" }),
  i("op_lease_liab_current", "Operating lease liabilities, current", ["OperatingLeaseLiabilityCurrent"], { ifrs: ["CurrentLeaseLiabilities"], ifrsLabel: "Lease liabilities, current" }),
  i("op_lease_liab_noncurrent", "Operating lease liabilities, non-current", ["OperatingLeaseLiabilityNoncurrent"], { ifrs: ["NoncurrentLeaseLiabilities"], ifrsLabel: "Lease liabilities, non-current" }),
  i("fin_lease_liab", "Finance lease liabilities", ["FinanceLeaseLiability"]),
  i("fin_lease_liab_current", "Finance lease liabilities, current", ["FinanceLeaseLiabilityCurrent"]),
  i("fin_lease_liab_noncurrent", "Finance lease liabilities, non-current", ["FinanceLeaseLiabilityNoncurrent"]),
  i("other_lt_liab", "Other long-term liabilities", ["OtherLiabilitiesNoncurrent"]),
  i("equity", "Stockholders' equity", ["StockholdersEquity"], { total: true, ifrs: ["EquityAttributableToOwnersOfParent"], ifrsLabel: "Equity attributable to owners" }),
  i("equity_incl_nci", "Equity including non-controlling interest", ["StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"], { ifrs: ["Equity"] }),
  i("total_le", "Total liabilities and equity", ["LiabilitiesAndStockholdersEquity"], { total: true, ifrs: ["EquityAndLiabilities"], ifrsLabel: "Total equity and liabilities" }),
];

export const CASH_FLOW: LineDef[] = [
  d("cf_net_income", "Net income", ["NetIncomeLoss", "ProfitLoss"], { ifrs: ["ProfitLoss"], ifrsLabel: "Profit for the year" }),
  d("cf_da", "Depreciation and amortization", ["DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization"], {
    ifrs: ["AdjustmentsForDepreciationAndAmortisationExpense", "AdjustmentsForDepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss"],
    tagLabels: { AdjustmentsForDepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss: "Depreciation, amortisation and impairment" },
  }),
  d("sbc", "Stock-based compensation", ["ShareBasedCompensation", "AllocatedShareBasedCompensationExpense"],
    { ifrs: ["AdjustmentsForSharebasedPayments", "ExpenseFromSharebasedPaymentTransactionsWithEmployees"], ifrsLabel: "Share-based payments" }),
  d("cfo", "Cash from operations", ["NetCashProvidedByUsedInOperatingActivities"], { total: true, ifrs: ["CashFlowsFromUsedInOperatingActivities", "CashFlowsFromUsedInOperatingActivitiesContinuingOperations"] }),
  d("capex", "Purchases of property and equipment", ["PaymentsToAcquireProductiveAssets", "PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireOtherPropertyPlantAndEquipment"], {
    expense: true,
    ifrs: ["PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities", "PurchaseOfPropertyPlantAndEquipment",
      "PurchaseOfPropertyPlantAndEquipmentIntangibleAssetsOtherThanGoodwillInvestmentPropertyAndOtherNoncurrentAssets"],
    ifrsLabel: "Purchases of property, plant and equipment",
    tagLabels: { PurchaseOfPropertyPlantAndEquipmentIntangibleAssetsOtherThanGoodwillInvestmentPropertyAndOtherNoncurrentAssets: "Purchases of property, plant, equipment and intangibles" },
  }),
  d("cfi", "Cash from investing", ["NetCashProvidedByUsedInInvestingActivities"], { total: true, ifrs: ["CashFlowsFromUsedInInvestingActivities", "CashFlowsFromUsedInInvestingActivitiesContinuingOperations"] }),
  d("debt_issued", "Long-term debt issued", ["ProceedsFromIssuanceOfLongTermDebt"],
    { ifrs: ["ProceedsFromBorrowingsClassifiedAsFinancingActivities", "ProceedsFromNoncurrentBorrowings", "ProceedsFromIssueOfBondsNotesAndDebentures"], ifrsLabel: "Borrowings raised" }),
  d("debt_repaid", "Long-term debt repaid", ["RepaymentsOfLongTermDebt"], {
    expense: true, ifrs: ["RepaymentsOfBorrowingsClassifiedAsFinancingActivities", "RepaymentsOfNoncurrentBorrowings", "RepaymentsOfBondsNotesAndDebentures"], ifrsLabel: "Borrowings repaid",
  }),
  d("fin_lease_principal", "Finance-lease principal repaid", ["FinanceLeasePrincipalPayments"],
    { expense: true, ifrs: ["PaymentsOfLeaseLiabilitiesClassifiedAsFinancingActivities", "PaymentsOfLeaseLiabilities"], ifrsLabel: "Lease principal repaid" }),
  d("interest_paid_fin", "Interest paid, in financing", [], { expense: true, ifrs: ["InterestPaidClassifiedAsFinancingActivities"] }),
  d("cff", "Cash from financing", ["NetCashProvidedByUsedInFinancingActivities"], { total: true, ifrs: ["CashFlowsFromUsedInFinancingActivities", "CashFlowsFromUsedInFinancingActivitiesContinuingOperations"] }),
];

// IFRS tags read only for checks and fallbacks, never shown as lines.
const IFRS_EXTRA = {
  borrowings: "Borrowings",
  ppeInclRou: "PropertyPlantAndEquipmentIncludingRightofuseAssets",
  noncurrentAssets: "NoncurrentAssets",
  liabilities: "Liabilities",
  noncurrentLiabilities: "NoncurrentLiabilities",
  depPpe: "DepreciationPropertyPlantAndEquipment",
  depRou: "DepreciationRightofuseAssets",
  amortisation: "AmortisationIntangibleAssetsOtherThanGoodwill",
  cfDepreciation: "AdjustmentsForDepreciationExpense",
  cfAmortisation: "AdjustmentsForAmortisationExpense",
  equity: "Equity",
};

export const ALL_LINES = [...INCOME, ...BALANCE, ...CASH_FLOW];
// US GAAP parts summed when a filer states no depreciation and amortization total.
const US_EXTRA = { depreciation: "Depreciation", amortisation: "AmortizationOfIntangibleAssets" } as const;

export const ALL_TAGS = [...new Set([...ALL_LINES.flatMap((l) => l.tags), ...Object.values(US_EXTRA)])];
export const ALL_IFRS_TAGS = [...new Set([...ALL_LINES.flatMap((l) => l.ifrs ?? []), ...Object.values(IFRS_EXTRA)])];

const ANNUAL_FORMS = new Set(["10-K", "10-K/A", "20-F", "20-F/A", "10-KT"]);
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5;

// Value per period end for one tag, latest filing wins.
function annualSeries(facts: CompanyFacts, taxonomy: Taxonomy, tag: string, unit: string, kind: Kind): Map<string, { val: number; filed: string }> {
  const out = new Map<string, { val: number; filed: string }>();
  const list = facts.facts[taxonomy]?.[tag]?.units?.[unit] ?? [];
  for (const f of list) {
    if (!ANNUAL_FORMS.has(f.form)) continue;
    if (kind === "duration") {
      if (!f.start) continue;
      const n = days(f.start, f.end);
      if (n < 350 || n > 380) continue;
    } else if (f.start) continue;
    const prev = out.get(f.end);
    if (!prev || f.filed > prev.filed) out.set(f.end, { val: f.val, filed: f.filed });
  }
  return out;
}

// Which taxonomy and currency to read: the ones the latest annual net income is
// filed in, with at least two years of it. A filer that changed its reporting
// currency is read in the new one; a convenience translation into dollars
// covers the same latest year but fewer years, so the reporting currency wins.
export function readingBasis(facts: CompanyFacts): { taxonomy: Taxonomy; currency: string; niTag: string } | null {
  const candidates: [Taxonomy, string[]][] = [["us-gaap", ["NetIncomeLoss", "ProfitLoss"]], ["ifrs-full", ["ProfitLoss", "ProfitLossAttributableToOwnersOfParent"]]];
  // A filer that moved between taxonomies is read in the one it files now.
  let chosen: { taxonomy: Taxonomy; currency: string; niTag: string; last: string } | null = null;
  for (const [taxonomy, tags] of candidates) {
    for (const tag of tags) {
      const units = facts.facts[taxonomy]?.[tag]?.units ?? {};
      let best: { currency: string; n: number; last: string } | null = null;
      for (const unit of Object.keys(units)) {
        if (!/^[A-Z]{3}$/.test(unit)) continue;
        const ends = [...annualSeries(facts, taxonomy, tag, unit, "duration").keys()].sort();
        if (ends.length < 2) continue;
        const cand = { currency: unit, n: ends.length, last: ends[ends.length - 1] };
        if (!best || cand.last > best.last || (cand.last === best.last && cand.n > best.n)) best = cand;
      }
      if (best) {
        if (!chosen || best.last > chosen.last) chosen = { taxonomy, currency: best.currency, niTag: tag, last: best.last };
        break;
      }
    }
  }
  return chosen && { taxonomy: chosen.taxonomy, currency: chosen.currency, niTag: chosen.niTag };
}

export const EBIT_DERIVED = "derived: pre-tax income + interest expense";

// Fiscal-year label: the year of the period end, except a 52/53-week year that
// spills into the first days of January belongs to the year before.
export function fyLabel(end: string): number {
  const y = Number(end.slice(0, 4)), m = Number(end.slice(5, 7)), day = Number(end.slice(8, 10));
  return m === 1 && day <= 10 ? y - 1 : y;
}

export type Line = { key: string; label: string; expense?: boolean; total?: boolean; derived?: boolean; values: Record<string, number | null>; tags: Record<string, string | null> };
export type Gate = { id: string; label: string; pass: boolean; detail: string; years: Record<string, boolean> };
export type Measures = {
  nopat: number; avg_ic: number | null; roic: number | null; ep: number | null;
  ebitda: number | null; icr: number | null;
  debt_ebitda: number | null; lease_adj_debt_ebitda: number | null; net_debt_ebitda: number | null;
  ebit_margin: number; after_tax_margin: number; turns: number | null;
  fcf: number | null; fcf_after_leases: number | null; capex_share_cfo: number | null;
};
export type Snapshot = {
  schema: string;
  ticker: string;
  cik: string;
  name: string;
  taxonomy: Taxonomy;
  currency: string;        // ISO code of the reporting currency; figures are in it
  fetched_at: string;
  filed_through: string | null;
  years: number[];
  period_end: Record<string, string>;
  conventions: Conventions;
  statements: { income: Line[]; balance: Line[]; cash_flow: Line[]; invested_capital: Line[] };
  gates: Gate[];
  measurable: boolean;
  measures: Record<string, Measures | null>;
  notes: string[];
};

export class SnapshotError extends Error {}

export function buildSnapshot(facts: CompanyFacts, ticker: string, nYears = 5, now = new Date()): Snapshot {
  const basis = readingBasis(facts);
  if (!basis) throw new SnapshotError("fewer than two annual periods of net income filed in US GAAP or IFRS");
  const { taxonomy, currency } = basis;
  const ifrs = taxonomy === "ifrs-full";
  const conventions = CONVENTIONS[taxonomy];
  // Fiscal period ends, from annual net income (the most widely tagged line).
  const ni = annualSeries(facts, taxonomy, basis.niTag, currency, "duration");
  const ends = [...ni.keys()].sort();
  const byFy = new Map<number, string>();
  for (const e of ends) byFy.set(fyLabel(e), e); // a later end for the same label wins
  const fys = [...byFy.keys()].sort((a, b) => a - b);
  const shown = fys.slice(-nYears);
  const opening = fys.length > shown.length ? fys[fys.length - shown.length - 1] : null;
  const needed = opening !== null ? [opening, ...shown] : shown;
  const periodEnd: Record<string, string> = {};
  for (const y of needed) periodEnd[y] = byFy.get(y)!;

  let filedThrough: string | null = null;
  const seriesCache = new Map<string, Map<string, { val: number; filed: string }>>();
  const series = (tag: string, unit: string, kind: Kind) => {
    const k = `${tag}|${unit}|${kind}`;
    if (!seriesCache.has(k)) seriesCache.set(k, annualSeries(facts, taxonomy, tag, unit, kind));
    return seriesCache.get(k)!;
  };
  const extra = (tag: string, kind: Kind, y: number) => series(tag, currency, kind).get(periodEnd[y])?.val ?? null;

  const build = (defs: LineDef[], years: number[]): Line[] =>
    defs.map((def) => {
      const values: Record<string, number | null> = {}, tags: Record<string, string | null> = {};
      const list = ifrs ? def.ifrs ?? [] : def.tags;
      for (const y of years) {
        values[y] = null; tags[y] = null;
        for (const tag of list) {
          const v = series(tag, def.perShare ? `${currency}/shares` : currency, def.kind).get(periodEnd[y]);
          if (v) {
            values[y] = v.val; tags[y] = tag;
            if (!filedThrough || v.filed > filedThrough) filedThrough = v.filed;
            break;
          }
        }
      }
      const lastTag = [...years].reverse().map((y) => tags[y]).find((t) => t);
      const label = def.perShare ? `${def.label}, ${currencySymbol(currency)}`
        : (lastTag && def.tagLabels?.[lastTag]) || (ifrs && def.ifrsLabel) || def.label;
      return { key: def.key, label, expense: def.expense, total: def.total, values, tags };
    });

  const income = build(INCOME, shown);
  const balance = build(BALANCE, needed);
  const cashFlow = build(CASH_FLOW, shown);

  const line = (lines: Line[], key: string) => lines.find((l) => l.key === key)!;
  const notes: string[] = [];
  const fyList = (ys: number[]) => ys.map((y) => "FY" + y).join(", ");
  // Fill a missing filed value from other filed facts; the tag column says how.
  const fill = (l: Line, years: number[], how: string, f: (y: number) => number | null) => {
    const filled: number[] = [];
    for (const y of years) {
      if (l.values[y] !== null) continue;
      const v = f(y);
      if (v !== null) { l.values[y] = v; l.tags[y] = how; filled.push(y); }
    }
    return filled;
  };
  const both = (a: number | null, b: number | null, op: (a: number, b: number) => number) => (a === null || b === null ? null : op(a, b));

  // ── IFRS: totals and splits that filers often leave untagged ────────────────
  const rouInPpe = new Set<number>();
  if (ifrs) {
    const ca = fill(line(balance, "current_assets"), needed, "Assets \u2212 NoncurrentAssets",
      (y) => both(extra("Assets", "instant", y), extra(IFRS_EXTRA.noncurrentAssets, "instant", y), (a, b) => a - b));
    const cl = fill(line(balance, "current_liabilities"), needed, "Liabilities \u2212 NoncurrentLiabilities",
      (y) => both(extra(IFRS_EXTRA.liabilities, "instant", y), extra(IFRS_EXTRA.noncurrentLiabilities, "instant", y), (a, b) => a - b));
    cl.push(...fill(line(balance, "current_liabilities"), needed, "EquityAndLiabilities \u2212 Equity \u2212 NoncurrentLiabilities",
      (y) => both(both(extra("EquityAndLiabilities", "instant", y), extra(IFRS_EXTRA.equity, "instant", y), (a, b) => a - b),
        extra(IFRS_EXTRA.noncurrentLiabilities, "instant", y), (a, b) => a - b)));
    const le = fill(line(balance, "total_le"), needed, "Liabilities + Equity",
      (y) => both(extra(IFRS_EXTRA.liabilities, "instant", y), extra("Equity", "instant", y), (a, b) => a + b));
    const derivedTotals = [...(ca.length ? ["current assets"] : []), ...(cl.length ? ["current liabilities"] : []), ...(le.length ? ["equity and liabilities"] : [])];
    if (derivedTotals.length) notes.push(`Total ${derivedTotals.join(", ")} not filed as a single figure in some years: derived from the filed totals, as the tag column shows.`);

    // Current borrowings: the combined tag already holds short-term borrowings;
    // some filers tag one figure as both short-term and current portion.
    const cur = line(balance, "debt_current"), st = line(balance, "short_borrowings");
    for (const y of needed) {
      if (st.values[y] === null) continue;
      if (cur.tags[y] === "CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings" || cur.values[y] === st.values[y]) {
        st.values[y] = null; st.tags[y] = null;
      }
    }
    // Non-current borrowings from the total when only the total is filed.
    const nc = line(balance, "debt_noncurrent");
    const unsplitDebt = fill(nc, needed, "Borrowings \u2212 current borrowings", (y) => {
      const total = extra(IFRS_EXTRA.borrowings, "instant", y);
      return total === null ? null : total - (cur.values[y] ?? 0) - (st.values[y] ?? 0);
    }).filter((y) => cur.values[y] === null && st.values[y] === null);
    if (unsplitDebt.length && shown.some((y) => unsplitDebt.includes(y))) {
      notes.push(`Borrowings are filed as a total with no current part in ${fyList(shown.filter((y) => unsplitDebt.includes(y)))}: treated as non-current, so operating working capital keeps any current portion.`);
    }
    // Cross-check against the filed total, which some filers state with leases in it.
    const off: number[] = [];
    for (const y of shown) {
      const total = extra(IFRS_EXTRA.borrowings, "instant", y);
      if (total === null || unsplitDebt.includes(y)) continue;
      const debt = (cur.values[y] ?? 0) + (st.values[y] ?? 0) + (nc.values[y] ?? 0);
      const leases = line(balance, "op_lease_liab").values[y]
        ?? both(line(balance, "op_lease_liab_current").values[y], line(balance, "op_lease_liab_noncurrent").values[y], (a, b) => a + b) ?? 0;
      const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e6, Math.abs(b) * 0.01);
      if (!near(debt, total) && !near(debt + leases, total)) off.push(y);
    }
    if (off.length) {
      notes.push(`The filed borrowings total differs from current plus non-current borrowings in ${fyList(off)}: the borrowings note says what else it holds. Debt here is the sum of the parts.`);
    }

    // Right-of-use assets inside property, plant and equipment: count them once.
    const ppe = line(balance, "ppe"), rou = line(balance, "op_lease_rou");
    for (const y of needed) {
      if (!rou.values[y]) continue;
      const incl = extra(IFRS_EXTRA.ppeInclRou, "instant", y);
      if (ppe.tags[y] === IFRS_EXTRA.ppeInclRou || (incl !== null && ppe.values[y] !== null && Math.abs(ppe.values[y]! - incl) <= Math.abs(incl) * 0.005)) rouInPpe.add(y);
    }
    if (shown.some((y) => rouInPpe.has(y))) {
      notes.push(`Property, plant and equipment includes the right-of-use assets in ${fyList(shown.filter((y) => rouInPpe.has(y)))}: they are counted once in invested capital.`);
    }

    // Depreciation and amortisation from its parts when no total is filed.
    const parts = (y: number) => {
      const dep = extra(IFRS_EXTRA.depPpe, "duration", y);
      if (dep !== null) return dep + (extra(IFRS_EXTRA.depRou, "duration", y) ?? 0) + (extra(IFRS_EXTRA.amortisation, "duration", y) ?? 0);
      const cfDep = extra(IFRS_EXTRA.cfDepreciation, "duration", y);
      return cfDep === null ? null : cfDep + (extra(IFRS_EXTRA.cfAmortisation, "duration", y) ?? 0);
    };
    const daFilled = fill(line(income, "da"), shown, "depreciation + amortisation, summed", (y) =>
      line(cashFlow, "cf_da").values[y] === null ? parts(y) : null);
    // Selling, general and administrative filed as one figure contains sales
    // and marketing when that is filed too: show it once.
    const sm = line(income, "sales_marketing"), ga = line(income, "g_and_a");
    const inside = shown.filter((y) => ga.tags[y] === "SellingGeneralAndAdministrativeExpense" && sm.values[y] !== null && sm.tags[y] !== "DistributionCosts");
    for (const y of inside) { sm.values[y] = null; sm.tags[y] = null; }
    if (inside.length) notes.push(`Sales and marketing is filed inside selling, general and administrative expenses in ${fyList(inside)}: counted once.`);
    if (daFilled.length) notes.push(`No depreciation and amortisation total in ${fyList(daFilled)}: summed from depreciation of property, plant and equipment, of right-of-use assets, and amortisation of intangibles, where filed.`);
  }

  // Some filers (many drug makers) run from revenue through costs straight to
  // pre-tax income and file no operating income. EBIT is then derived from the
  // filed pre-tax income and interest; a year without both stays blank.
  const ebitLine = line(income, "ebit");
  const preTax = line(income, "pretax"), intExpense = line(income, "interest_expense"), intIncome = line(income, "interest_income");
  const netOfIncome: number[] = [], grossOfIncome: number[] = [];
  for (const y of shown) {
    if (ebitLine.values[y] !== null) continue;
    const pt = preTax.values[y], ie = intExpense.values[y], ii = intIncome.values[y];
    if (pt === null || ie === null) continue;
    ebitLine.values[y] = pt + Math.abs(ie) - (ii === null ? 0 : Math.abs(ii));
    ebitLine.tags[y] = ii === null ? EBIT_DERIVED : `${EBIT_DERIVED} \u2212 interest income`;
    (ii === null ? grossOfIncome : netOfIncome).push(y);
  }
  const derivedEbit = [...netOfIncome, ...grossOfIncome].sort((a, b) => a - b);
  if (derivedEbit.length) {
    notes.push(`No operating income is filed in ${fyList(derivedEbit)}: EBIT is derived as pre-tax income plus interest expense${netOfIncome.length ? ", less interest income" : ""}. It keeps the other gains and losses booked above pre-tax income, such as investment gains, pension items and impairments, and the derived other operating expenses line holds their net.${grossOfIncome.length && netOfIncome.length ? ` No interest income is filed in ${fyList(grossOfIncome)}, so none is taken out there.` : ""}`);
  }

  if (!ifrs) {
    const summed = fill(line(income, "da"), shown, "Depreciation + AmortizationOfIntangibleAssets", (y) => {
      const dep = extra(US_EXTRA.depreciation, "duration", y);
      return dep === null || line(cashFlow, "cf_da").values[y] !== null ? null : dep + (extra(US_EXTRA.amortisation, "duration", y) ?? 0);
    });
    if (summed.length) notes.push(`No depreciation and amortization total in ${fyList(summed)}: summed from depreciation and the amortization of intangibles.`);
  }

  const get = (lines: Line[], key: string, y: number) => lines.find((l) => l.key === key)?.values[y] ?? null;
  const is = (k: string, y: number) => get(income, k, y);
  const bs = (k: string, y: number) => get(balance, k, y);
  const cf = (k: string, y: number) => get(cashFlow, k, y);
  const z = (v: number | null) => v ?? 0;

  // Operating expenses the standard tags do not name (company extensions), derived.
  const otherOpex: Line = {
    key: "other_opex", label: "Other operating expenses, derived", expense: true, derived: true, values: {}, tags: {},
  };
  for (const y of shown) {
    const rev = is("revenue", y), ebit = is("ebit", y);
    otherOpex.values[y] = rev === null || ebit === null ? null
      : rev - z(is("cost_of_sales", y)) - z(is("rnd", y)) - z(is("sales_marketing", y)) - z(is("g_and_a", y)) - ebit;
    otherOpex.tags[y] = null;
  }
  income.splice(income.findIndex((l) => l.key === "ebit"), 0, otherOpex);
  // Lines with no value in any year are dropped from the statements but kept for the formulas above.
  const present = (lines: Line[]) => lines.filter((l) => l.derived || Object.values(l.values).some((v) => v !== null));

  // ── Invested capital, both routes ───────────────────────────────────────────
  type IcRow = {
    owc: number; ppe: number; rou: number; goodwill: number; ic: number;
    other_net: number; debt: number; leases: number; excess_cash: number; financing: number; gap: number;
  };
  const required = ["current_assets", "current_liabilities", "total_assets", "total_le", "ppe"];
  const missingBs: Record<string, string[]> = {};
  const unsplit = new Set<string>();
  const ic: Record<string, IcRow | null> = {};
  for (const y of needed) {
    const miss = required.filter((k) => bs(k, y) === null);
    if (bs("equity", y) === null && bs("equity_incl_nci", y) === null) miss.push("equity");
    missingBs[y] = miss;
    if (miss.length) { ic[y] = null; continue; }
    // Leases: a total and its current and non-current parts. Filers often tag only
    // two of the three; the third is derived. A total with no split at all is
    // treated as non-current, and a note says so.
    const lease = (total: string, cur: string, nonCur: string, name: string) => {
      const t = bs(total, y), c = bs(cur, y), n = bs(nonCur, y);
      if (t !== null && c === null && n === null && t !== 0) unsplit.add(name);
      const current = c ?? (t !== null && n !== null ? t - n : 0);
      const all = t ?? current + z(n);
      return { all, current, nonCurrent: n ?? all - current };
    };
    const op = lease("op_lease_liab", "op_lease_liab_current", "op_lease_liab_noncurrent", "Operating");
    const fin = lease("fin_lease_liab", "fin_lease_liab_current", "fin_lease_liab_noncurrent", "Finance");
    const [olc, oll, olnc] = [op.current, op.all, op.nonCurrent];
    const [flc, flTotal, flnc] = [fin.current, fin.all, fin.nonCurrent];
    const cash = z(bs("cash", y)) + z(bs("st_securities", y));
    const debtCurrent = z(bs("debt_current", y)) + z(bs("short_borrowings", y));
    const ca = bs("current_assets", y)!, cl = bs("current_liabilities", y)!;
    const owc = (ca - cash) - (cl - debtCurrent - olc - flc);
    const ppe = bs("ppe", y)!, rou = rouInPpe.has(y) ? 0 : z(bs("op_lease_rou", y)), goodwill = z(bs("goodwill", y));
    const icv = owc + ppe + rou + goodwill;
    const equity = bs("equity_incl_nci", y) ?? bs("equity", y)!;
    const debt = z(bs("debt_noncurrent", y)) + debtCurrent;
    const leases = oll + flTotal;
    // Everything non-current the operating route leaves out, net: non-current
    // assets beyond PP&E, lease assets and goodwill, less non-current liabilities
    // beyond debt and leases (anything between liabilities and equity included).
    const otherNet = (bs("total_assets", y)! - ca - ppe - rou - goodwill)
      - (bs("total_le", y)! - cl - equity - z(bs("debt_noncurrent", y)) - olnc - flnc);
    const financing = equity + debt + leases - cash;
    ic[y] = { owc, ppe, rou, goodwill, ic: icv, other_net: otherNet, debt, leases, excess_cash: cash, financing, gap: financing - (icv + otherNet) };
  }

  const icLine = (key: string, label: string, f: (r: IcRow) => number, o: Partial<Line> = {}): Line => {
    const values: Record<string, number | null> = {};
    for (const y of shown) values[y] = ic[y] ? f(ic[y]!) : null;
    return { key, label, derived: true, values, tags: {}, ...o };
  };
  const investedCapital: Line[] = [
    icLine("owc", "Operating working capital", (r) => r.owc),
    icLine("ic_ppe", "Property and equipment, net", (r) => r.ppe),
    icLine("ic_rou", "Operating-lease assets", (r) => r.rou),
    icLine("ic_goodwill", "Goodwill", (r) => r.goodwill),
    icLine("ic", "Invested capital", (r) => r.ic, { total: true }),
    icLine("other_net", "Check: plus other non-current items, net", (r) => r.other_net),
    icLine("financing", "Equals equity + debt + leases − cash", (r) => r.financing),
  ];

  // ── Gates ───────────────────────────────────────────────────────────────────
  const gateYears = (f: (y: number) => boolean) => Object.fromEntries(shown.map((y) => [y, f(y)]));
  const tol = (y: number) => Math.max(1e6, Math.abs(z(bs("total_assets", y))) * 0.001);
  const balYears = gateYears((y) => bs("total_assets", y) !== null && bs("total_le", y) !== null && Math.abs(bs("total_assets", y)! - bs("total_le", y)!) <= tol(y));
  const icYears = gateYears((y) => !!ic[y] && Math.abs(ic[y]!.gap) <= tol(y));
  const reqIs = ["revenue", "ebit"];
  const linesYears = gateYears((y) => missingBs[y].length === 0 && reqIs.every((k) => is(k, y) !== null)
    && (opening === null || y !== shown[0] || missingBs[opening].length === 0));
  const count = (r: Record<string, boolean>) => Object.values(r).filter(Boolean).length;
  const missingList = [...new Set(shown.flatMap((y) => [...missingBs[y], ...reqIs.filter((k) => is(k, y) === null)]))];
  const gates: Gate[] = [
    {
      id: "lines", label: "Required lines are filed", pass: count(linesYears) === shown.length, years: linesYears,
      detail: missingList.length ? `Missing in some years: ${missingList.join(", ")}` : `${shown.length} of ${shown.length} years`,
    },
    {
      id: "balances", label: "The balance sheet balances", pass: count(balYears) === shown.length, years: balYears,
      detail: `Assets equal liabilities plus equity, ${count(balYears)} of ${shown.length} years`,
    },
    {
      id: "ic_reconciles", label: "Invested capital reconciles", pass: count(icYears) === shown.length, years: icYears,
      detail: `Operating route plus net other non-current items equals the financing route, ${count(icYears)} of ${shown.length} years`,
    },
  ];
  const measurable = gates.every((g) => g.pass);

  // ── Measures ────────────────────────────────────────────────────────────────
  const measures: Record<string, Measures | null> = {};
  const div = (a: number | null, b: number | null) => (a === null || b === null || b === 0 ? null : a / b);
  for (const [k, y] of shown.entries()) {
    if (!measurable) { measures[y] = null; continue; }
    const prev = k === 0 ? opening : shown[k - 1];
    const rev = is("revenue", y)!, ebit = is("ebit", y)!;
    const nopat = ebit * (1 - conventions.tax_rate);
    const avgIc = prev !== null && ic[prev] && ic[y] ? (ic[prev]!.ic + ic[y]!.ic) / 2 : null;
    const roic = div(nopat, avgIc);
    const da = is("da", y) ?? cf("cf_da", y);
    const ebitda = da === null ? null : ebit + da;
    const intExp = is("interest_expense", y);
    const r = ic[y]!;
    const cfo = cf("cfo", y), capex = cf("capex", y);
    measures[y] = {
      nopat, avg_ic: avgIc, roic,
      ep: roic === null || avgIc === null ? null : (roic - conventions.wacc) * avgIc,
      ebitda,
      icr: intExp && intExp > 0 ? ebit / intExp : null,
      debt_ebitda: div(r.debt, ebitda),
      lease_adj_debt_ebitda: div(r.debt + r.leases, ebitda),
      net_debt_ebitda: div(r.debt + r.leases - r.excess_cash, ebitda),
      ebit_margin: ebit / rev,
      after_tax_margin: nopat / rev,
      turns: div(rev, avgIc),
      fcf: cfo === null || capex === null ? null : cfo - capex,
      // Comparable across US GAAP and IFRS: lease principal and interest paid
      // are deducted wherever the filer classified them outside operations.
      fcf_after_leases: cfo === null || capex === null ? null : cfo - capex - z(cf("fin_lease_principal", y)) - z(cf("interest_paid_fin", y)),
      capex_share_cfo: div(capex, cfo),
    };
  }

  if (!measurable) notes.unshift("Measures withheld: a gate failed. Read the gates before the statements.");
  if (shown.some((y) => is("interest_expense", y) === null)) notes.push("No interest expense filed in some years: interest coverage is blank there.");
  const noDa = shown.filter((y) => measures[y] && measures[y]!.ebitda === null);
  if (noDa.length) {
    notes.push(`No depreciation and amortization total under a standard tag in ${noDa.map((y) => "FY" + y).join(", ")}: EBITDA and debt to EBITDA are blank there.`);
  }
  if (unsplit.size) {
    notes.push(`${[...unsplit].join(" and ")} lease liabilities are filed as a total with no current part: treated as non-current, so operating working capital keeps any current portion.`);
  }
  const thin = shown.filter((y) => { const t = measures[y]?.turns; return t != null && (t > 10 || t < 0); });
  if (thin.length) {
    notes.push(`Invested capital is under a tenth of sales in ${thin.map((y) => "FY" + y).join(", ")}: ROIC there is very large and swings with small balance-sheet moves. Economic profit is the steadier read.`);
  }
  if (opening === null) notes.push("No opening balance sheet before the first year: its average invested capital is blank.");
  if (ifrs) {
    notes.push("IFRS 16: every lease is on the balance sheet and its cost sits in depreciation and finance costs, below EBITDA. EBITDA is higher than a US GAAP filer's would be, so debt to EBITDA with leases is the like-for-like leverage ratio.");
    if (shown.some((y) => line(income, "interest_expense").tags[y] === "FinanceCosts")) {
      notes.push("Interest coverage uses finance costs, which include lease interest and other financial items: it reads lower than coverage on borrowings alone.");
    }
    const intFin = shown.filter((y) => cf("interest_paid_fin", y));
    if (intFin.length) {
      notes.push(`Interest paid is classified in financing in ${fyList(intFin)}, so cash from operations is higher than a US GAAP filer's by that amount. Free cash flow after leases deducts it.`);
    }
    const noPrincipal = shown.filter((y) => cf("fin_lease_principal", y) === null && cf("cfo", y) !== null);
    notes.push(noPrincipal.length
      ? `Lease principal is repaid in financing, so cash from operations leaves lease payments out, and no repayment is filed under a standard tag in ${fyList(noPrincipal)}: free cash flow after leases overstates by those payments there. The lease note gives them.`
      : "Lease principal is repaid in financing, so cash from operations leaves lease payments out. Free cash flow after leases deducts them.");
  }
  if (currency !== "USD") {
    notes.push(`Figures are in ${currency} millions, as filed. The ratios do not depend on the currency; a market cap for valuation must be in ${currency} too.`);
  }

  return {
    schema: SCHEMA,
    ticker,
    cik: String(facts.cik).padStart(10, "0"),
    name: facts.entityName,
    taxonomy,
    currency,
    fetched_at: now.toISOString(),
    filed_through: filedThrough,
    years: shown,
    period_end: Object.fromEntries(shown.map((y) => [y, periodEnd[y]])),
    conventions,
    statements: {
      income: present(income),
      balance: present(balance).map((l) => ({ ...l, values: Object.fromEntries(shown.map((y) => [y, l.values[y]])), tags: Object.fromEntries(shown.map((y) => [y, l.tags[y]])) })),
      cash_flow: present(cashFlow),
      invested_capital: investedCapital,
    },
    gates,
    measurable,
    measures,
    notes,
  };
}
