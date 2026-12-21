// From SEC companyfacts to the snapshot the console shows: three statements,
// invested capital on two routes, the gates, and the measures.
// Pure: no network, no Supabase, so the tests run it on a saved filing.
//
// Annual facts come from 10-K and 20-F filings (and their amendments). For each
// fiscal period end, the latest filing wins, so restatements override. A line
// lists XBRL tags in order of preference; each year takes the first tag that has
// a value for that period, and the snapshot records which tag it used.

export const SCHEMA = "constellation.snapshot.v1";

export const CONVENTIONS = {
  tax_rate: 0.21,
  wacc: 0.09,
  tax: "21% statutory on EBIT",
  invested_capital: "Operating route: operating working capital + property and equipment + operating-lease assets + goodwill, averaged over opening and closing",
  leases: "Capitalised, in invested capital and in debt",
  excess_cash: "Cash and current marketable securities",
  wacc_note: "9.0%, set by the curator",
} as const;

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
  tags: string[];
  unit?: string;          // default USD
  expense?: boolean;      // shown in parentheses
  total?: boolean;        // shown bold
};

const d = (key: string, label: string, tags: string[], o: Partial<LineDef> = {}): LineDef => ({ key, label, kind: "duration", tags, ...o });
const i = (key: string, label: string, tags: string[], o: Partial<LineDef> = {}): LineDef => ({ key, label, kind: "instant", tags, ...o });

export const INCOME: LineDef[] = [
  d("revenue", "Net sales", ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet", "RevenueFromContractWithCustomerIncludingAssessedTax"], { total: true }),
  d("cost_of_sales", "Cost of sales", ["CostOfGoodsAndServicesSold", "CostOfRevenue", "CostOfGoodsSold"], { expense: true }),
  d("rnd", "Research and development", ["ResearchAndDevelopmentExpense"], { expense: true }),
  d("sales_marketing", "Sales and marketing", ["SellingAndMarketingExpense", "MarketingExpense", "SellingExpense"], { expense: true }),
  d("g_and_a", "General and administrative", ["GeneralAndAdministrativeExpense"], { expense: true }),
  d("ebit", "Operating income (EBIT)", ["OperatingIncomeLoss"], { total: true }),
  d("interest_income", "Interest income", ["InvestmentIncomeInterest", "InvestmentIncomeInterestAndDividend", "InterestIncomeOther"]),
  d("interest_expense", "Interest expense", ["InterestExpenseNonoperating", "InterestExpense", "InterestExpenseDebt"], { expense: true }),
  d("other_income", "Other income (expense), net", ["OtherNonoperatingIncomeExpense"]),
  d("pretax", "Income before taxes", [
    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
  ], { total: true }),
  d("tax", "Provision for income taxes", ["IncomeTaxExpenseBenefit"], { expense: true }),
  d("equity_method", "Equity-method investment activity", ["IncomeLossFromEquityMethodInvestments"]),
  d("net_income", "Net income", ["NetIncomeLoss"], { total: true }),
  d("eps_diluted", "Diluted EPS, $", ["EarningsPerShareDiluted"], { unit: "USD/shares" }),
  d("da", "Memo: depreciation and amortization", ["DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization"]),
];

export const BALANCE: LineDef[] = [
  i("cash", "Cash and cash equivalents", ["CashAndCashEquivalentsAtCarryingValue"]),
  i("st_securities", "Marketable securities", ["MarketableSecuritiesCurrent", "ShortTermInvestments", "AvailableForSaleSecuritiesDebtSecuritiesCurrent"]),
  i("inventory", "Inventories", ["InventoryNet"]),
  i("receivables", "Accounts receivable, net and other", ["AccountsReceivableNetCurrent"]),
  i("current_assets", "Total current assets", ["AssetsCurrent"], { total: true }),
  i("ppe", "Property and equipment, net", ["PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization", "PropertyPlantAndEquipmentNet"]),
  i("op_lease_rou", "Operating leases", ["OperatingLeaseRightOfUseAsset"]),
  i("goodwill", "Goodwill", ["Goodwill"]),
  i("other_assets", "Other assets", ["OtherAssetsNoncurrent"]),
  i("total_assets", "Total assets", ["Assets"], { total: true }),
  i("payables", "Accounts payable", ["AccountsPayableCurrent"]),
  i("accrued", "Accrued expenses and other", ["AccruedLiabilitiesCurrent"]),
  i("unearned", "Unearned revenue", ["ContractWithCustomerLiabilityCurrent"]),
  i("current_liabilities", "Total current liabilities", ["LiabilitiesCurrent"], { total: true }),
  i("debt_current", "Current portion of long-term debt", ["LongTermDebtCurrent"]),
  i("short_borrowings", "Short-term borrowings", ["ShortTermBorrowings", "CommercialPaper"]),
  i("debt_noncurrent", "Long-term debt", ["LongTermDebtNoncurrent"]),
  i("op_lease_liab", "Operating lease liabilities", ["OperatingLeaseLiability"]),
  i("op_lease_liab_current", "Operating lease liabilities, current", ["OperatingLeaseLiabilityCurrent"]),
  i("op_lease_liab_noncurrent", "Operating lease liabilities, non-current", ["OperatingLeaseLiabilityNoncurrent"]),
  i("fin_lease_liab", "Finance lease liabilities", ["FinanceLeaseLiability"]),
  i("fin_lease_liab_current", "Finance lease liabilities, current", ["FinanceLeaseLiabilityCurrent"]),
  i("fin_lease_liab_noncurrent", "Finance lease liabilities, non-current", ["FinanceLeaseLiabilityNoncurrent"]),
  i("other_lt_liab", "Other long-term liabilities", ["OtherLiabilitiesNoncurrent"]),
  i("equity", "Stockholders' equity", ["StockholdersEquity"], { total: true }),
  i("equity_incl_nci", "Equity including non-controlling interest", ["StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"]),
  i("total_le", "Total liabilities and equity", ["LiabilitiesAndStockholdersEquity"], { total: true }),
];

export const CASH_FLOW: LineDef[] = [
  d("cf_net_income", "Net income", ["NetIncomeLoss", "ProfitLoss"]),
  d("cf_da", "Depreciation and amortization", ["DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization"]),
  d("sbc", "Stock-based compensation", ["ShareBasedCompensation", "AllocatedShareBasedCompensationExpense"]),
  d("cfo", "Cash from operations", ["NetCashProvidedByUsedInOperatingActivities"], { total: true }),
  d("capex", "Purchases of property and equipment", ["PaymentsToAcquireProductiveAssets", "PaymentsToAcquirePropertyPlantAndEquipment"], { expense: true }),
  d("cfi", "Cash from investing", ["NetCashProvidedByUsedInInvestingActivities"], { total: true }),
  d("debt_issued", "Long-term debt issued", ["ProceedsFromIssuanceOfLongTermDebt"]),
  d("debt_repaid", "Long-term debt repaid", ["RepaymentsOfLongTermDebt"], { expense: true }),
  d("fin_lease_principal", "Finance-lease principal repaid", ["FinanceLeasePrincipalPayments"], { expense: true }),
  d("cff", "Cash from financing", ["NetCashProvidedByUsedInFinancingActivities"], { total: true }),
];

export const ALL_LINES = [...INCOME, ...BALANCE, ...CASH_FLOW];
export const ALL_TAGS = [...new Set(ALL_LINES.flatMap((l) => l.tags))];

const ANNUAL_FORMS = new Set(["10-K", "10-K/A", "20-F", "20-F/A", "10-KT"]);
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5;

// Value per period end for one tag, latest filing wins.
function annualSeries(facts: CompanyFacts, tag: string, unit: string, kind: Kind): Map<string, { val: number; filed: string }> {
  const out = new Map<string, { val: number; filed: string }>();
  const list = facts.facts["us-gaap"]?.[tag]?.units?.[unit] ?? [];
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
  fcf: number | null; capex_share_cfo: number | null;
};
export type Snapshot = {
  schema: string;
  ticker: string;
  cik: string;
  name: string;
  fetched_at: string;
  filed_through: string | null;
  years: number[];
  period_end: Record<string, string>;
  conventions: typeof CONVENTIONS;
  statements: { income: Line[]; balance: Line[]; cash_flow: Line[]; invested_capital: Line[] };
  gates: Gate[];
  measurable: boolean;
  measures: Record<string, Measures | null>;
  notes: string[];
};

export class SnapshotError extends Error {}

export function buildSnapshot(facts: CompanyFacts, ticker: string, nYears = 5, now = new Date()): Snapshot {
  // Fiscal period ends, from annual net income (the most widely tagged line).
  const ni = annualSeries(facts, "NetIncomeLoss", "USD", "duration");
  const ends = [...ni.keys()].sort();
  if (ends.length < 2) throw new SnapshotError("fewer than two annual periods of net income in the filings");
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
    if (!seriesCache.has(k)) seriesCache.set(k, annualSeries(facts, tag, unit, kind));
    return seriesCache.get(k)!;
  };

  const build = (defs: LineDef[], years: number[]): Line[] =>
    defs.map((def) => {
      const values: Record<string, number | null> = {}, tags: Record<string, string | null> = {};
      for (const y of years) {
        values[y] = null; tags[y] = null;
        for (const tag of def.tags) {
          const v = series(tag, def.unit ?? "USD", def.kind).get(periodEnd[y]);
          if (v) {
            values[y] = v.val; tags[y] = tag;
            if (!filedThrough || v.filed > filedThrough) filedThrough = v.filed;
            break;
          }
        }
      }
      return { key: def.key, label: def.label, expense: def.expense, total: def.total, values, tags };
    });

  const income = build(INCOME, shown);
  const balance = build(BALANCE, needed);
  const cashFlow = build(CASH_FLOW, shown);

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
    const ppe = bs("ppe", y)!, rou = z(bs("op_lease_rou", y)), goodwill = z(bs("goodwill", y));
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
    const nopat = ebit * (1 - CONVENTIONS.tax_rate);
    const avgIc = prev !== null && ic[prev] && ic[y] ? (ic[prev]!.ic + ic[y]!.ic) / 2 : null;
    const roic = div(nopat, avgIc);
    const da = is("da", y) ?? cf("cf_da", y);
    const ebitda = da === null ? null : ebit + da;
    const intExp = is("interest_expense", y);
    const r = ic[y]!;
    const cfo = cf("cfo", y), capex = cf("capex", y);
    measures[y] = {
      nopat, avg_ic: avgIc, roic,
      ep: roic === null || avgIc === null ? null : (roic - CONVENTIONS.wacc) * avgIc,
      ebitda,
      icr: intExp && intExp > 0 ? ebit / intExp : null,
      debt_ebitda: div(r.debt, ebitda),
      lease_adj_debt_ebitda: div(r.debt + r.leases, ebitda),
      net_debt_ebitda: div(r.debt + r.leases - r.excess_cash, ebitda),
      ebit_margin: ebit / rev,
      after_tax_margin: nopat / rev,
      turns: div(rev, avgIc),
      fcf: cfo === null || capex === null ? null : cfo - capex,
      capex_share_cfo: div(capex, cfo),
    };
  }

  const notes: string[] = [];
  if (!measurable) notes.push("Measures withheld: a gate failed. Read the gates before the statements.");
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

  return {
    schema: SCHEMA,
    ticker,
    cik: String(facts.cik).padStart(10, "0"),
    name: facts.entityName,
    fetched_at: now.toISOString(),
    filed_through: filedThrough,
    years: shown,
    period_end: Object.fromEntries(shown.map((y) => [y, periodEnd[y]])),
    conventions: CONVENTIONS,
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
