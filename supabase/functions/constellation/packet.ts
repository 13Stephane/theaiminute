// The context sent with each question: fixed instructions, then the snapshot
// rendered as compact tables. Both are deterministic for a given snapshot, so
// follow-up questions hit the prompt cache (a cache is a byte-exact prefix match).

import { currencySymbol, type Line, type Snapshot } from "./snapshot.ts";

export const INSTRUCTIONS = `You answer questions about one company's financial snapshot in the Constellation console on theaiminute.blog. The reader is looking at the same tables.

Use only the figures in the snapshot below. Cite every figure you use in square brackets with its table code, fiscal year and line label, exactly as written in the tables, for example [IS FY2025 Net sales] or [M FY2025 ROIC]. Table codes: IS income statement, BS balance sheet, CF cash flow, IC invested capital, M measures. When a calculation combines figures, show it in one line.

If the snapshot does not hold what the question needs, say which line is missing and stop there. Do not bring in figures from memory or from outside the filings.

You explain the numbers. You do not give investment advice, price targets or buy and sell views, and you do not score a moat fence, weight a lens or produce a valuation: those are the curator's calls.

Answer in plain prose, at most about 250 words, with no headings.`;

const fmtM = (v: number | null) => {
  if (v === null) return "–";
  const m = Math.round(v / 1e6);
  return m < 0 ? `(${(-m).toLocaleString("en-US")})` : m.toLocaleString("en-US");
};
const pct = (v: number | null) => (v === null ? "–" : (v * 100).toFixed(1) + "%");
const times = (v: number | null, dp = 2) => (v === null ? "–" : v.toFixed(dp) + "x");

function table(code: string, title: string, lines: Line[], years: number[], fmt: (l: Line, v: number | null) => string): string {
  const head = `[${code}] ${title}\nLine | ${years.map((y) => "FY" + y).join(" | ")}`;
  const rows = lines.map((l) => `${l.label}${l.derived ? " (derived)" : ""} | ${years.map((y) => fmt(l, l.values[y])).join(" | ")}`);
  return [head, ...rows].join("\n");
}

export function renderPacket(s: Snapshot): string {
  const ys = s.years;
  const money = (l: Line, v: number | null) => (l.key === "eps_diluted" ? (v === null ? "–" : v.toFixed(2)) : fmtM(v));
  const c = s.conventions;
  const parts = [
    `COMPANY: ${s.name} (${s.ticker}, SEC CIK ${s.cik})`,
    `SOURCE: SEC EDGAR XBRL companyfacts, annual 10-K and 20-F facts in ${s.taxonomy === "ifrs-full" ? "IFRS" : "US GAAP"}, latest filing wins; filed through ${s.filed_through ?? "unknown"}`,
    `UNITS: ${s.currency} millions except EPS (${currencySymbol(s.currency)} per share); expenses shown as filed (positive). Fiscal years end ${ys.map((y) => s.period_end[y]).join(", ")}`,
    `CONVENTIONS: tax ${c.tax}. Invested capital: ${c.invested_capital}. Leases: ${c.leases}. Excess cash: ${c.excess_cash}. WACC ${c.wacc_note}.`,
    `GATES: ${s.gates.map((g) => `${g.label}: ${g.pass ? "pass" : "FAIL"} (${g.detail})`).join("; ")}`,
    ...s.notes.map((n) => "NOTE: " + n),
    "",
    table("IS", "Income statement", s.statements.income, ys, money),
    "",
    table("BS", "Balance sheet, at fiscal year end", s.statements.balance, ys, money),
    "",
    table("CF", "Statement of cash flows", s.statements.cash_flow, ys, money),
    "",
    table("IC", "Invested capital, derived", s.statements.invested_capital, ys, money),
  ];
  if (s.measurable) {
    const m = (f: (y: number) => string) => ys.map(f).join(" | ");
    const g = (y: number) => s.measures[y]!;
    parts.push(
      "",
      `[M] Measures\nLine | ${ys.map((y) => "FY" + y).join(" | ")}`,
      `NOPAT | ${m((y) => fmtM(g(y).nopat))}`,
      `Average invested capital | ${m((y) => fmtM(g(y).avg_ic))}`,
      `After-tax margin | ${m((y) => pct(g(y).after_tax_margin))}`,
      `Capital turns | ${m((y) => times(g(y).turns))}`,
      `ROIC | ${m((y) => pct(g(y).roic))}`,
      `Economic profit | ${m((y) => fmtM(g(y).ep))}`,
      `EBITDA | ${m((y) => fmtM(g(y).ebitda))}`,
      `Interest coverage | ${m((y) => times(g(y).icr, 1))}`,
      `Debt to EBITDA, debt only | ${m((y) => times(g(y).debt_ebitda))}`,
      `Debt to EBITDA, with leases | ${m((y) => times(g(y).lease_adj_debt_ebitda))}`,
      `Net of cash, with leases | ${m((y) => times(g(y).net_debt_ebitda))}`,
      `Free cash flow, CFO less gross capex | ${m((y) => fmtM(g(y).fcf))}`,
      `Free cash flow after leases | ${m((y) => fmtM(g(y).fcf_after_leases))}`,
      `Capex as a share of CFO | ${m((y) => pct(g(y).capex_share_cfo))}`,
    );
  } else {
    parts.push("", "[M] Measures withheld: a gate failed.");
  }
  return parts.join("\n");
}
