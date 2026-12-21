// The Constellation console's logic, apart from the page so the tests can run it.
// Everything here is a pure function of a snapshot from the `constellation`
// function (schema constellation.snapshot.v2; v1 is still read, as US GAAP in
// dollars) and the reader's inputs. No network, no DOM.

export const SCHEMA = "constellation.snapshot.v2";
const READS = new Set(["constellation.snapshot.v1", SCHEMA]);

// Table codes as the model cites them: [IS FY2025 Net sales], [M FY2025 ROIC].
export const TABLES = {
  IS: { key: "income", title: "Income statement" },
  BS: { key: "balance", title: "Balance sheet, at fiscal year end" },
  CF: { key: "cash_flow", title: "Statement of cash flows" },
  IC: { key: "invested_capital", title: "Invested capital, derived" },
};

// ── formatting ──────────────────────────────────────────────────────────────
const MINUS = "\u2212";
// Figures are in the snapshot's reporting currency; checkSnapshot sets it.
const SYMBOLS = { USD: "$", EUR: "\u20ac", GBP: "\u00a3", JPY: "\u00a5" };
let CURRENCY = "USD";
export const currencySymbol = (c = CURRENCY) => SYMBOLS[c] ?? c;
export const currency = () => CURRENCY;
export function setCurrency(c) { CURRENCY = /^[A-Z]{3}$/.test(c ?? "") ? c : "USD"; }
const money = (body) => { const sym = currencySymbol(); return sym.length > 1 ? `${sym}\u00a0${body}` : sym + body; };
const num = (v, dp = 0) => Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });

/** Millions of the reporting currency, as in the statements: 716,924 · −94,549 · (356,414) for an expense. */
export function fmtM(v, expense = false) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "\u2013";
  const m = Math.round(v / 1e6);
  if (expense) return m > 0 ? `(${num(m)})` : num(m); // a negative expense is a credit: shown as added back
  return (m < 0 ? MINUS : "") + num(m);
}
/** $716.9B · −$7.4B · $950M · €36.8B · DKK 309.1B */
export function fmtB(v, dp = 1) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "\u2013";
  const s = v < 0 ? MINUS : "";
  const a = Math.abs(v);
  if (a >= 1e12) return s + money(`${(a / 1e12).toFixed(2)}T`);
  if (a === 0) return money("0");
  if (a >= 1e9) return s + money(`${(a / 1e9).toFixed(dp)}B`);
  return s + money(`${Math.round(a / 1e6).toLocaleString("en-US")}M`);
}
export function pct(v, dp = 1) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "\u2013";
  return (v < 0 ? MINUS : "") + (Math.abs(v) * 100).toFixed(dp) + "%";
}
export function times(v, dp = 2) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "\u2013";
  return (v < 0 ? MINUS : "") + Math.abs(v).toFixed(dp) + "\u00d7";
}
export const fy = (y) => "FY" + y;
export const fyShort = (y) => "FY" + String(y).slice(-2);
/** A statement cell: EPS per share, everything else in millions. */
export function fmtCell(line, v) {
  if (line.key === "eps_diluted") return v === null || v === undefined ? "\u2013" : (v < 0 ? MINUS : "") + Math.abs(v).toFixed(2);
  return fmtM(v, !!line.expense);
}

// ── reading a snapshot ──────────────────────────────────────────────────────
export function checkSnapshot(s) {
  if (!s || !READS.has(s.schema)) throw new Error("This page reads " + SCHEMA + "; the server sent " + (s && s.schema));
  setCurrency(s.currency ?? "USD");
  return s;
}
/** All statement lines by key, each with its table code.
 * @returns {Record<string, {key: string, label: string, code: string, values: Record<string, number|null>, tags: Record<string, string|null>, expense?: boolean, total?: boolean, derived?: boolean}>} */
export function linesByKey(s) {
  const out = {};
  for (const [code, t] of Object.entries(TABLES)) for (const l of s.statements[t.key]) out[l.key] = { ...l, code };
  return out;
}
const val = (L, key, y) => (L[key] ? L[key].values[y] ?? null : null);
const sum = (...xs) => (xs.every((x) => x === null) ? null : xs.reduce((a, x) => a + (x ?? 0), 0));
export const latest = (s) => s.years[s.years.length - 1];
export const previous = (s) => s.years[s.years.length - 2];

export function debtOf(L, y) { return sum(val(L, "debt_current", y), val(L, "debt_noncurrent", y), val(L, "short_borrowings", y)); }
export function leasesOf(L, y) { return sum(val(L, "op_lease_liab", y), val(L, "fin_lease_liab", y)); }
export function cashOf(L, y) { return sum(val(L, "cash", y), val(L, "st_securities", y)); }
export function grossProfit(L, y) {
  const r = val(L, "revenue", y), c = val(L, "cost_of_sales", y);
  return r === null || c === null ? null : r - c;
}
const growth = (a, b) => (a === null || b === null || b === 0 ? null : a / b - 1);

/** The four tiles stage 1 carries forward. */
export function headline(s) {
  const L = linesByKey(s), y = latest(s), p = previous(s);
  const rev = val(L, "revenue", y), ebit = val(L, "ebit", y), ic = val(L, "ic", y), cfo = val(L, "cfo", y), capex = val(L, "capex", y);
  return [
    { label: "Sales", value: fmtB(rev), sub: p ? `${signed(growth(rev, val(L, "revenue", p)))} on ${fy(p)}` : "" },
    { label: "EBIT", value: fmtB(ebit), sub: rev ? `${pct(ebit / rev)} of sales` : "" },
    { label: "Invested capital, year end", value: fmtB(ic), sub: p ? `${signed(growth(ic, val(L, "ic", p)))} on ${fy(p)}` : "" },
    { label: "Cash from operations", value: fmtB(cfo), sub: capex !== null && cfo !== null ? `${fmtB(cfo - capex)} left after ${fmtB(capex)} capex` : "" },
  ];
}
const signed = (g) => (g === null ? "\u2013" : (g >= 0 ? "+" : MINUS) + (Math.abs(g) * 100).toFixed(1) + "%");

// ── measures, labelled exactly as the packet the model reads ────────────────
export const MEASURE_ROWS = [
  { label: "NOPAT", get: (m) => m.nopat, fmt: (v) => fmtM(v) },
  { label: "Average invested capital", get: (m) => m.avg_ic, fmt: (v) => fmtM(v) },
  { label: "After-tax margin", get: (m) => m.after_tax_margin, fmt: (v) => pct(v) },
  { label: "Capital turns", get: (m) => m.turns, fmt: (v) => times(v) },
  { label: "ROIC", get: (m) => m.roic, fmt: (v) => pct(v), key: true },
  { label: "Economic profit", get: (m) => m.ep, fmt: (v) => fmtM(v), key: true },
  { label: "EBITDA", get: (m) => m.ebitda, fmt: (v) => fmtM(v) },
  { label: "Interest coverage", get: (m) => m.icr, fmt: (v) => times(v, 1), key: true },
  { label: "Debt to EBITDA, debt only", get: (m) => m.debt_ebitda, fmt: (v) => times(v) },
  { label: "Debt to EBITDA, with leases", get: (m) => m.lease_adj_debt_ebitda, fmt: (v) => times(v), key: true },
  { label: "Net of cash, with leases", get: (m) => m.net_debt_ebitda, fmt: (v) => times(v) },
  { label: "Free cash flow, CFO less gross capex", get: (m) => m.fcf, fmt: (v) => fmtM(v) },
  { label: "Free cash flow after leases", get: (m) => m.fcf_after_leases ?? null, fmt: (v) => fmtM(v) },
  { label: "Capex as a share of CFO", get: (m) => m.capex_share_cfo, fmt: (v) => pct(v) },
];

/** Interest coverage bands, curator-set. */
export function icrBand(v) {
  if (v === null || v === undefined) return { band: "n/a", text: "No interest expense filed" };
  if (v < 3) return { band: "weak", text: "Weak, under 3\u00d7" };
  if (v < 8) return { band: "adequate", text: "Adequate, 3\u00d7 to 8\u00d7" };
  return { band: "strong", text: "Strong, above 8\u00d7" };
}

/** The stage 3 read for the latest year, in words built from the figures. */
export function measureRead(s) {
  if (!s.measurable) return null;
  const y = latest(s), p = previous(s), m = s.measures[y], mp = p ? s.measures[p] : null;
  const L = linesByKey(s), w = s.conventions.wacc, t = s.conventions.tax_rate;
  const roicPts = mp && m.roic !== null && mp.roic !== null ? (m.roic - mp.roic) * 100 : null;
  const negYears = s.years.filter((yy) => s.measures[yy] && s.measures[yy].ep !== null && s.measures[yy].ep < 0);
  const icrs = s.years.map((yy) => s.measures[yy]?.icr).filter((v) => v !== null && v !== undefined);
  const debt = debtOf(L, y), leases = leasesOf(L, y);
  return {
    year: y,
    roic: {
      value: pct(m.roic),
      delta: roicPts === null ? "" : `${roicPts >= 0 ? "+" : MINUS}${Math.abs(roicPts).toFixed(1)} pts on ${fy(p)}`,
      text: `EBIT \u00d7 (1 \u2212 ${Math.round(t * 100)}%) \u00f7 average invested capital = ${fmtM(m.nopat)} \u00f7 ${fmtM(m.avg_ic)}. That is an after-tax margin of ${pct(m.after_tax_margin)} times ${m.turns === null ? "\u2013" : m.turns.toFixed(2)} turns of capital.` +
        (mp ? ` Margin ${m.after_tax_margin >= mp.after_tax_margin ? "rose" : "fell"} from ${pct(mp.after_tax_margin)}; turns ${m.turns >= mp.turns ? "rose" : "fell"} from ${times(mp.turns)}.` : ""),
    },
    ep: {
      value: fmtB(m.ep),
      delta: mp && mp.ep !== null ? `${m.ep - mp.ep >= 0 ? "+" : MINUS}${fmtB(Math.abs(m.ep - mp.ep)).replace(MINUS, "")} on ${fy(p)}` : "",
      text: `(ROIC \u2212 WACC) \u00d7 average invested capital = (${pct(m.roic)} \u2212 ${pct(w)}) \u00d7 ${fmtM(m.avg_ic)}. ` +
        (negYears.length === 0 ? `Capital earned more than it cost in all ${s.years.length} years.`
          : `Value was destroyed in ${negYears.length} year${negYears.length > 1 ? "s" : ""} of ${s.years.length}: ${negYears.map(fy).join(", ")}, when ROIC fell below the cost of capital.`),
    },
    icr: {
      value: times(m.icr, 1),
      band: icrBand(m.icr),
      text: m.icr === null ? "No interest expense is filed for this year, so coverage is not defined."
        : `EBIT \u00f7 interest expense = ${fmtM(val(L, "ebit", y))} \u00f7 ${fmtM(val(L, "interest_expense", y))}.` +
          (icrs.length > 1 ? ` The low point in the window was ${times(Math.min(...icrs), 1)}.` : "") +
          " Bands are curator-set: under 3\u00d7 weak, 3\u00d7 to 8\u00d7 adequate, above 8\u00d7 strong.",
    },
    leverage: {
      value: times(m.lease_adj_debt_ebitda) + " with leases",
      sub: `${times(m.debt_ebitda)} on debt alone \u00b7 ${times(m.net_debt_ebitda)} net of cash`,
      text: m.ebitda === null ? "EBITDA is blank: no depreciation and amortization line is filed, so leverage is not computed."
        : `(Debt ${fmtM(debt)} + leases ${fmtM(leases)}) \u00f7 EBITDA ${fmtM(m.ebitda)}.` +
          (leases !== null && debt !== null && leases > debt ? " Leases are larger than the borrowings, which is why they count here by convention." : ""),
    },
  };
}

// ── flags: what in the filed figures deserves a reader's attention ──────────
// Computed from the numbers alone. They point at cells; they do not read the
// footnotes, which still need the 10-K.
export function flags(s) {
  const L = linesByKey(s), y = latest(s), p = previous(s), out = [];
  const add = (f) => out.push({ ...f, id: f.id, cells: f.cells.filter((c) => L[c.key] && L[c.key].values[c.year] !== undefined) });
  const cell = (key, year) => ({ code: L[key]?.code, key, year });

  const capex = (yy) => val(L, "capex", yy), cfo = (yy) => val(L, "cfo", yy);
  const fcf = (yy) => (capex(yy) === null || cfo(yy) === null ? null : cfo(yy) - capex(yy));
  if (p) {
    const g = growth(capex(y), capex(p));
    if (g !== null && g > 0.3) {
      const squeezed = fcf(p) !== null && fcf(y) !== null && fcf(y) < 0.5 * fcf(p);
      add({
        id: "capex_surge", level: squeezed ? "high" : "watch", title: "Capex surge",
        text: `Purchases of property and equipment rose ${pct(g)} to ${fmtB(capex(y))} in ${fy(y)}.` +
          (squeezed ? ` Free cash flow fell from ${fmtB(fcf(p))} to ${fmtB(fcf(y))}.` : "") +
          " Read the 10-K's capital expenditure discussion for what the spending buys and when it should earn.",
        cells: [cell("capex", p), cell("capex", y), cell("cfo", y)],
      });
    }
  }
  const over = s.years.filter((yy) => capex(yy) !== null && cfo(yy) !== null && capex(yy) > cfo(yy));
  if (over.length) {
    add({
      id: "capex_over_cfo", level: "watch", title: "Capex above operating cash",
      text: `Capex exceeded cash from operations in ${over.map(fy).join(", ")}, so the gap was funded from the balance sheet or new financing.`,
      cells: over.flatMap((yy) => [cell("capex", yy), cell("cfo", yy)]),
    });
  }
  const oi = val(L, "other_income", y), pre = val(L, "pretax", y);
  if (oi !== null && pre && Math.abs(oi / pre) > 0.1) {
    add({
      id: "non_operating", level: "watch", title: "Non-operating items move net income",
      text: `Other income (expense) is ${fmtB(oi)} in ${fy(y)}, ${pct(Math.abs(oi / pre))} of pre-tax income. It sits below EBIT, so ROIC ignores it and net income does not. The notes say what it is: often gains or losses on investments.`,
      cells: [cell("other_income", y), cell("pretax", y)],
    });
  }
  const debt = debtOf(L, y), leases = leasesOf(L, y);
  if (leases !== null && debt !== null && leases > debt) {
    add({
      id: "leases_over_debt", level: "note", title: "Leases are larger than the borrowings",
      text: `Lease liabilities of ${fmtB(leases)} exceed borrowings of ${fmtB(debt)} at the end of ${fy(y)}. Leverage looks very different once they count.`,
      cells: [cell("op_lease_liab", y), cell("fin_lease_liab", y), cell("debt_noncurrent", y)],
    });
  }
  const owc = val(L, "owc", y);
  if (owc !== null && owc < 0) {
    add({
      id: "negative_owc", level: "note", title: "Suppliers and customers fund the operations",
      text: `Operating working capital is ${fmtB(owc)}: payables, accrued expenses and unearned revenue exceed inventory and receivables. That float lowers invested capital and lifts ROIC; it reverses if growth stalls.`,
      cells: [cell("owc", y), cell("payables", y)],
    });
  }
  const sbc = val(L, "sbc", y);
  if (sbc !== null && cfo(y) && sbc / cfo(y) > 0.1) {
    add({
      id: "sbc", level: sbc / cfo(y) > 0.2 ? "watch" : "note", title: "Stock pay inside operating cash",
      text: `Stock-based compensation of ${fmtB(sbc)} is ${pct(sbc / cfo(y))} of cash from operations in ${fy(y)}. It is added back as non-cash, but shareholders bear it through dilution.`,
      cells: [cell("sbc", y), cell("cfo", y)],
    });
  }
  for (const l of s.statements.income.filter((l) => l.derived && l.values[y] !== null && l.values[y] !== undefined)) {
    add({
      id: "derived_" + l.key, level: "note", title: "A line derived, not filed",
      text: `${l.label.replace(/, derived$/, "")} (${fmtB(l.values[y])} in ${fy(y)}) is the gap between filed totals, because the company tags those lines with its own extensions. The split is in the 10-K's income statement.`,
      cells: s.years.map((yy) => cell(l.key, yy)),
    });
  }
  const tax = val(L, "tax", y);
  if (tax !== null && pre && pre > 0) {
    const etr = tax / pre, conv = s.conventions.tax_rate;
    if (Math.abs(etr - conv) > 0.07) {
      add({
        id: "tax_rate", level: "note", title: "Effective tax rate far from the convention",
        text: `The effective rate is ${pct(etr)} in ${fy(y)} against the ${pct(conv, 0)} used for NOPAT. The tax note explains the gap.`,
        cells: [cell("tax", y), cell("pretax", y)],
      });
    }
  }
  const negEq = s.years.filter((yy) => (val(L, "equity", yy) ?? 0) < 0);
  if (negEq.length) {
    add({
      id: "negative_equity", level: "watch", title: "Negative equity",
      text: `Stockholders' equity is negative in ${negEq.map(fy).join(", ")}, usually from buybacks above earnings. Return on equity means nothing here; ROIC still does.`,
      cells: negEq.map((yy) => cell("equity", yy)),
    });
  }
  if (p) {
    const gi = growth(val(L, "ic", y), val(L, "ic", p));
    const gn = s.measures[y] && s.measures[p] ? growth(s.measures[y].nopat, s.measures[p].nopat) : null;
    if (gi !== null && gi > 0.25 && (gn === null || gi > gn)) {
      add({
        id: "ic_jump", level: "watch", title: "Capital growing faster than profit",
        text: `Invested capital rose ${pct(gi)} in ${fy(y)}` + (gn !== null ? `, against NOPAT growth of ${pct(gn)}.` : ".") + " Turns fall until the new capital earns.",
        cells: [cell("ic", p), cell("ic", y)],
      });
    }
  }
  const gw = val(L, "goodwill", y), ic = val(L, "ic", y);
  if (gw !== null && ic && gw / ic > 0.3) {
    add({
      id: "goodwill", level: "note", title: "Acquired capital",
      text: `Goodwill is ${pct(gw / ic)} of invested capital at the end of ${fy(y)}. ROIC includes what was paid for acquisitions; the impairment note says whether that is holding.`,
      cells: [cell("goodwill", y), cell("ic", y)],
    });
  }
  const order = { high: 0, watch: 1, note: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]).map((f, i) => ({ ...f, n: i + 1 }));
}

// ── valuation: the price comes from outside the filings ─────────────────────
/** EV at the entered market cap, and multiples on each year's figures at that same EV. */
export function valuation(s, marketCapUsd) {
  if (!(marketCapUsd > 0)) return null;
  const L = linesByKey(s), y = latest(s);
  const debt = debtOf(L, y) ?? 0, leases = leasesOf(L, y) ?? 0, cash = cashOf(L, y) ?? 0;
  const ev = marketCapUsd + debt + leases - cash;
  const ratio = (d) => (d === null || d <= 0 ? null : ev / d);
  const rows = s.years.map((yy) => {
    const m = s.measures[yy];
    const sales = val(L, "revenue", yy), gp = grossProfit(L, yy), ebit = val(L, "ebit", yy);
    const cfo = val(L, "cfo", yy), capex = val(L, "capex", yy);
    const fcf = m ? m.fcf : cfo === null || capex === null ? null : cfo - capex;
    return {
      year: yy, sales, gp, ebit, nopat: m ? m.nopat : null, fcf,
      ev_sales: ratio(sales), ev_gp: ratio(gp), ev_ebit: ratio(ebit), ev_nopat: ratio(m ? m.nopat : null), ev_fcf: ratio(fcf),
      gross_margin: sales && gp !== null ? gp / sales : null,
    };
  });
  const last = rows[rows.length - 1], prev = rows[rows.length - 2];
  let check = null;
  if (prev) {
    const move = (a, b) => (a === null || b === null ? null : a / b);
    const gpMove = move(last.ev_gp, prev.ev_gp), fcfMove = move(last.ev_fcf, prev.ev_fcf);
    const dir = (r) => (r === null ? null : r < 1 ? "cheaper" : "dearer");
    const sensitive = gpMove !== null && (fcfMove === null || dir(gpMove) !== dir(fcfMove));
    check = {
      gpMove, fcfMove, sensitive,
      text: fcfMove === null
        ? `EV/FCF is not meaningful in ${fy(last.year)}: free cash flow is ${fmtB(last.fcf)}. EV/GP says ${dir(gpMove)} than in ${fy(prev.year)}.`
        : `At the same EV, ${fy(last.year)} figures make the company ${times(gpMove)} the ${fy(prev.year)} price on EV/GP and ${times(fcfMove)} on EV/FCF.` +
          (sensitive ? " The two disagree on direction, so any call on price is metric-sensitive." : " Both point the same way."),
    };
  }
  return { ev, marketCapUsd, debt, leases, cash, year: y, rows, check };
}

// ── citations in answers ────────────────────────────────────────────────────
const CITE_RE = /\[(IS|BS|CF|IC|M) FY(\d{4}) ([^\]]{1,80})\]/g;
/** Split an answer into text and citation pieces. */
export function parseCitations(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(CITE_RE)) {
    if (m.index > last) out.push({ type: "text", t: text.slice(last, m.index) });
    out.push({ type: "cite", code: m[1], year: Number(m[2]), label: m[3].trim(), raw: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: "text", t: text.slice(last) });
  return out;
}
/** Where a citation points: a statement cell or a measures row, or null if it names nothing on the page. */
export function resolveCitation(s, c) {
  if (!s.years.includes(c.year)) return null;
  const norm = (x) => x.toLowerCase().replace(/\s*\(derived\)$/, "").replace(/\u2019/g, "'").trim();
  if (c.code === "M") {
    const row = MEASURE_ROWS.find((r) => norm(r.label) === norm(c.label));
    return row ? { view: "measure", code: "M", label: row.label, year: c.year } : null;
  }
  const t = TABLES[c.code];
  const line = s.statements[t.key].find((l) => norm(l.label) === norm(c.label));
  return line ? { view: "snapshot", code: c.code, key: line.key, year: c.year } : null;
}

// ── the answer stream ───────────────────────────────────────────────────────
/** Server-sent events: feed decoded text in any chunking, get {event, data} back in order. */
export function sseParser(onEvent) {
  let buf = "";
  return (chunk) => {
    buf += chunk.replace(/\r\n/g, "\n");
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = "message";
      const data = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
      }
      if (!data.length) continue;
      let parsed;
      try { parsed = JSON.parse(data.join("\n")); } catch { parsed = data.join("\n"); }
      onEvent({ event, data: parsed });
    }
  };
}

/** What to tell the reader when the server refuses. */
export function refusalMessage(status, reason, error) {
  switch (reason) {
    case "origin": return "The console works only from theaiminute.blog.";
    case "off": return "Ask is switched off for now. The statements and measures still work.";
    case "cap": return "This month's budget for Ask is spent. It reopens on the 1st; the statements and measures still work.";
    case "rate": return status === 429 ? "This device has reached its limit for now: 20 questions a day, or 30 fresh filings an hour." : "Too many requests.";
    case "device": return "The page could not identify this browser. Allow local storage and reload.";
    case "inputs": return error || "The question could not be sent.";
    case "gates": return "A check failed for this ticker, so there is nothing measured to ask about.";
    case "no snapshot": return "The server's copy of this ticker has expired. Fetch it again on stage 1, then ask.";
    case "ticker": return "A ticker is letters, digits, a dot or a hyphen, for example AMZN or BRK-B.";
    case "unknown ticker": return "The SEC has no company with that ticker.";
    case "lookup query": return "Type a ticker, a company name or an ISIN.";
    case "lookup": return error ? `The search did not complete: ${error}` : "The search did not complete.";
    case "filings": return error ? `The filings could not be read: ${error}` : "The filings could not be read.";
    case "misconfigured": return "The server is not set up to call the SEC yet.";
    case "unavailable": return "The service is unavailable. Try again in a minute.";
    default: return error || `The request failed (${status}).`;
  }
}

/** ISO 6166: two letters, nine alphanumerics, a check digit. */
export function isIsin(q) {
  const s = String(q).trim().toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(s)) return false;
  const digits = [...s].map((c) => (/[0-9]/.test(c) ? c : String(c.charCodeAt(0) - 55))).join("");
  let sum = 0;
  for (let k = 0; k < digits.length; k++) {
    let d = Number(digits[digits.length - 1 - k]);
    if (k % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/** What the box holds: an ISIN, something shaped like a ticker (tried as one first), or a name. */
export function queryKind(raw) {
  const s = String(raw).trim();
  if (isIsin(s)) return "isin";
  if (/^[A-Za-z][A-Za-z0-9.-]{0,9}$/.test(s)) return "ticker";
  return "name";
}

/** The line shown above the matches of a name or ISIN search. */
export function lookupSummary(res, triedTicker = false) {
  const n = res.candidates.length;
  const q = res.query;
  const notCovered = "The console reads SEC filings only, so companies that do not file with the SEC are not covered yet.";
  if (res.kind === "isin") {
    if (!n) {
      return res.issuer
        ? `${q} is ${res.issuer}, which does not file with the SEC. ${notCovered}`
        : `No security with the ISIN ${q} was found.`;
    }
    const c = res.candidates[0];
    if (res.confident) return `${q} is ${c.name}. At the SEC it files as ${c.ticker}.`;
    return `${q} is ${res.issuer ?? "a security"} by OpenFIGI's record. ${n === 1 ? "This SEC filer has a similar name" : `${n} SEC filers have similar names`}: check before opening.`;
  }
  if (!n) {
    return (triedTicker ? `No SEC filer has the ticker ${q.toUpperCase()} or a name like “${q}”. ` : `No SEC filer has a name like “${q}”. `) +
      (triedTicker ? "For a European share, try its ISIN or its company name. " : "") + notCovered;
  }
  const lead = triedTicker ? `The SEC has no ticker ${q.toUpperCase()}. ` : "";
  return lead + (n === 1 ? `One SEC filer matches “${q}”.` : `${n} SEC filers match “${q}”. Pick one.`);
}

/** Three starting questions, built from the figures so they fit this company. */
export function suggestions(s) {
  const y = latest(s), p = previous(s), out = [];
  if (s.measurable && p) {
    const a = s.measures[p].roic, b = s.measures[y].roic;
    out.push(`Why did ROIC move from ${pct(a)} to ${pct(b)} between ${fy(p)} and ${fy(y)}?`);
  }
  const L = linesByKey(s);
  if (val(L, "other_income", y) !== null) out.push(`How far apart are EBIT and net income in ${fy(y)}, and why?`);
  out.push(`How much of ${fy(y)} capex did cash from operations cover?`);
  if (s.measurable) out.push(`What would economic profit be if the cost of capital were 11%?`);
  return out.slice(0, 4);
}

// ── charts: inline SVG, hover via data-tip on transparent hit areas ─────────
export const COLORS = { s1: "#0083a3", s2: "#d9682a", grid: "#e9e6df", axis: "#8a867c", ink: "#1d1c1a", muted: "#6b675e", ref: "#4f4c45" };
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function frame(years, vals, opts) {
  const W = opts.width ?? 560, H = opts.height ?? 220, pl = 48, pr = opts.padRight ?? 64, pt = 16, pb = 30;
  const finite = vals.filter((v) => v !== null && Number.isFinite(v));
  let lo = Math.min(0, ...finite, ...(opts.ref ? [opts.ref.value] : []));
  let hi = Math.max(0, ...finite, ...(opts.ref ? [opts.ref.value] : []));
  if (hi === lo) hi = lo + 1;
  const step = niceStep((hi - lo) / 3);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const span = W - pl - pr;
  const x = opts.bands
    ? (i) => pl + ((i + 0.5) * span) / years.length
    : (i) => pl + (years.length === 1 ? span / 2 : (i * span) / (years.length - 1));
  const yv = (v) => pt + ((hi - v) * (H - pt - pb)) / (hi - lo);
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.abs(v) < step / 1e6 ? 0 : v);
  return { W, H, pl, pr, pt, pb, x, y: yv, ticks, lo, hi, bands: !!opts.bands, span };
}
function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw || 1))), r = raw / p;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * p;
}
function axes(f, years, tickFmt) {
  const g = [];
  for (const t of f.ticks) {
    g.push(`<line x1="${f.pl}" x2="${f.W - f.pr + 8}" y1="${f.y(t)}" y2="${f.y(t)}" stroke="${t === 0 ? COLORS.axis : COLORS.grid}" stroke-width="1"/>`);
    g.push(`<text x="${f.pl - 8}" y="${f.y(t) + 4}" text-anchor="end" font-size="11" fill="${COLORS.muted}">${esc(tickFmt(t))}</text>`);
  }
  years.forEach((yy, i) => g.push(`<text x="${f.x(i)}" y="${f.H - 8}" text-anchor="middle" font-size="11" fill="${COLORS.muted}">${fyShort(yy)}</text>`));
  return g.join("");
}
function hits(f, years, tips) {
  const band = f.bands || years.length < 2 ? f.span / years.length : f.x(1) - f.x(0);
  return years.map((yy, i) => `<rect class="hit" x="${f.x(i) - band / 2}" y="${f.pt}" width="${band}" height="${f.H - f.pt - f.pb}" fill="transparent" data-tip="${esc(tips[i])}" data-x="${f.x(i)}"/>`).join("");
}

/** Lines over the years.
 * @param {{years: number[], series: {name: string, values: (number|null)[], color: string}[], fmt: (v: number) => string, tickFmt?: (v: number) => string, ref?: {value: number, label: string}, label: string}} o */
export function lineChart({ years, series, fmt, tickFmt, ref, label }) {
  const all = series.flatMap((s) => s.values);
  const f = frame(years, all, { ref, padRight: series.length > 1 ? 112 : 64 });
  const out = [`<svg viewBox="0 0 ${f.W} ${f.H}" role="img" aria-label="${esc(label)}" class="chart">`, axes(f, years, tickFmt ?? fmt)];
  if (ref) {
    out.push(`<line x1="${f.pl}" x2="${f.W - f.pr + 8}" y1="${f.y(ref.value)}" y2="${f.y(ref.value)}" stroke="${COLORS.ref}" stroke-width="1.5" stroke-dasharray="5 4"/>`);
    out.push(`<text x="${f.W - f.pr + 12}" y="${f.y(ref.value) + 4}" font-size="11" fill="${COLORS.ref}" font-weight="600">${esc(ref.label)}</text>`);
  }
  const ends = [];
  for (const s of series) {
    const pts = s.values.map((v, i) => (v === null ? null : [f.x(i), f.y(v)]));
    const segs = [];
    let cur = [];
    for (const p of pts) { if (p) cur.push(p); else if (cur.length) { segs.push(cur); cur = []; } }
    if (cur.length) segs.push(cur);
    for (const sg of segs) out.push(`<polyline points="${sg.map((p) => p.join(",")).join(" ")}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
    pts.forEach((p) => p && out.push(`<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${s.color}" stroke="#ffffff" stroke-width="2"/>`));
    const li = s.values.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0).pop();
    if (li !== undefined) ends.push({ y: f.y(s.values[li]), x: f.x(li), text: series.length > 1 ? `${fmt(s.values[li])} ${s.name}` : fmt(s.values[li]) });
    if (series.length === 1) {
      const fi = s.values.findIndex((v) => v !== null);
      if (fi >= 0 && fi !== li) out.push(`<text x="${f.x(fi)}" y="${f.y(s.values[fi]) - 10}" text-anchor="middle" font-size="11" fill="${COLORS.ink}">${esc(fmt(s.values[fi]))}</text>`);
    }
  }
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
  for (const e of ends) out.push(`<text x="${e.x + 10}" y="${e.y + 4}" font-size="11" font-weight="600" fill="${COLORS.ink}">${esc(e.text)}</text>`);
  out.push(hits(f, years, years.map((yy, i) => `${fy(yy)} · ` + series.map((s) => (series.length > 1 ? s.name + " " : "") + fmt(s.values[i])).join(" · "))));
  out.push("</svg>");
  return out.join("");
}

/** Bars over the years, negatives in the second colour and labelled.
 * @param {{years: number[], values: (number|null)[], fmt: (v: number) => string, tickFmt?: (v: number) => string, ref?: {value: number, label: string}, label: string}} o */
export function barChart({ years, values, fmt, tickFmt, ref, label }) {
  const f = frame(years, values, { ref, bands: true, padRight: ref ? 72 : 16 });
  const bw = Math.min(40, (f.span / Math.max(1, years.length)) * 0.5);
  const out = [`<svg viewBox="0 0 ${f.W} ${f.H}" role="img" aria-label="${esc(label)}" class="chart">`, axes(f, years, tickFmt ?? fmt)];
  if (ref) {
    out.push(`<line x1="${f.pl}" x2="${f.W - f.pr + 8}" y1="${f.y(ref.value)}" y2="${f.y(ref.value)}" stroke="${COLORS.ref}" stroke-width="1.5" stroke-dasharray="5 4"/>`);
    out.push(`<text x="${f.W - f.pr + 12}" y="${f.y(ref.value) + 4}" font-size="11" fill="${COLORS.ref}" font-weight="600">${esc(ref.label)}</text>`);
  }
  const lastI = values.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0).pop();
  const minI = values.reduce((m, v, i) => (v !== null && (m < 0 || v < values[m]) ? i : m), -1);
  values.forEach((v, i) => {
    if (v === null) return;
    const x0 = f.x(i) - bw / 2, y0 = f.y(0), y1 = f.y(v), h = Math.abs(y1 - y0), r = Math.min(4, h);
    const neg = v < 0, col = neg ? COLORS.s2 : COLORS.s1;
    const d = neg
      ? `M${x0},${y0} H${x0 + bw} V${y1 - r} Q${x0 + bw},${y1} ${x0 + bw - r},${y1} H${x0 + r} Q${x0},${y1} ${x0},${y1 - r} Z`
      : `M${x0},${y0} V${y1 + r} Q${x0},${y1} ${x0 + r},${y1} H${x0 + bw - r} Q${x0 + bw},${y1} ${x0 + bw},${y1 + r} V${y0} Z`;
    out.push(`<path d="${d}" fill="${col}"/>`);
    if (i === lastI || (neg && i === minI)) {
      out.push(`<text x="${f.x(i)}" y="${neg ? y1 + 14 : y1 - 6}" text-anchor="middle" font-size="11" font-weight="600" fill="${COLORS.ink}">${esc(fmt(v))}</text>`);
    }
  });
  out.push(hits(f, years, years.map((yy, i) => `${fy(yy)} · ${fmt(values[i])}`)));
  out.push("</svg>");
  return out.join("");
}

// ── lens: the bet ───────────────────────────────────────────────────────────
// What the company is putting capital into, what each new unit of capital has
// earned, and how far profit can fall before the thresholds below are crossed.
// All from the filed figures; nothing here is a judgment.
export const STRESS = { icr: 3, lev: 3 }; // coverage floor and leverage ceiling, stated on the page
export const ROIIC_MIN = 0.2, ROIIC_MIN_YEAR = 0.1;   // capital growth below which a return on new capital is not measured

export function betLens(s) {
  if (!s.measurable) return null;
  const L = linesByKey(s), ys = s.years, wacc = s.conventions.wacc;
  const daOf = (y) => val(L, "da", y) ?? val(L, "cf_da", y);
  const rows = ys.map((y, k) => {
    const m = s.measures[y], pm = k ? s.measures[ys[k - 1]] : null;
    const capex = val(L, "capex", y), da = daOf(y), rev = val(L, "revenue", y);
    const newCap = pm && m.avg_ic !== null && pm.avg_ic !== null ? m.avg_ic - pm.avg_ic : null;
    return {
      year: y, capex, da, cfo: val(L, "cfo", y), revenue: rev,
      capex_da: capex !== null && da ? capex / da : null,
      capex_rev: capex !== null && rev ? capex / rev : null,
      new_capital: newCap,
      // Return on incremental capital: the change in NOPAT over the change in average invested capital.
      // Blank unless capital grew by a tenth or more: on a small change the ratio is noise.
      roiic: newCap !== null && pm && pm.avg_ic && newCap >= ROIIC_MIN_YEAR * pm.avg_ic ? (m.nopat - pm.nopat) / newCap : null,
      reinvestment: newCap !== null && m.nopat > 0 ? newCap / m.nopat : null,
    };
  });
  const withIc = ys.filter((y) => s.measures[y]?.avg_ic != null);
  const first = withIc[0], last = latest(s), mf = s.measures[first], ml = s.measures[last];
  const span = rows.filter((r) => r.year >= first);
  const capexSum = span.reduce((a, r) => a + (r.capex ?? 0), 0);
  const daSum = span.reduce((a, r) => a + (r.da ?? 0), 0);
  const newCap = ml.avg_ic - mf.avg_ic;
  const window = {
    from: first, to: last, capex: capexSum, da: daSum,
    capex_da: span.every((r) => r.capex !== null && r.da !== null) && daSum ? capexSum / daSum : null,
    new_capital: newCap,
    capital_growth: mf.avg_ic ? newCap / mf.avg_ic : null,
    nopat_growth: mf.nopat > 0 ? ml.nopat / mf.nopat - 1 : null,
    roiic: first !== last && mf.avg_ic && newCap >= ROIIC_MIN * mf.avg_ic ? (ml.nopat - mf.nopat) / newCap : null,
  };
  const stress = [
    { key: "roic", label: `ROIC falls to the cost of capital (${pct(wacc)})`, now: ml.roic, nowFmt: pct(ml.roic),
      cushion: ml.roic === null ? null : ml.roic <= wacc ? 0 : 1 - wacc / ml.roic, of: "operating profit" },
    { key: "icr", label: `Interest coverage falls to ${STRESS.icr}×`, now: ml.icr, nowFmt: ml.icr === null ? "\u2013" : times(ml.icr, 1),
      cushion: ml.icr === null ? null : ml.icr <= STRESS.icr ? 0 : 1 - STRESS.icr / ml.icr, of: "operating profit" },
    { key: "lev", label: `Debt and leases reach ${STRESS.lev}× EBITDA`, now: ml.lease_adj_debt_ebitda, nowFmt: ml.lease_adj_debt_ebitda === null ? "\u2013" : times(ml.lease_adj_debt_ebitda),
      cushion: ml.lease_adj_debt_ebitda === null ? null : Math.max(0, 1 - ml.lease_adj_debt_ebitda / STRESS.lev), of: "EBITDA" },
  ];
  return { rows, window, stress, read: betRead(s, window, ml, wacc) };
}

function betRead(s, w, ml, wacc) {
  const out = [];
  const range = `${fy(w.from)} to ${fy(w.to)}`;
  if (w.capex_da !== null) {
    const kind = w.capex_da >= 1.5 ? "building well beyond what wears out" : w.capex_da >= 1.1 ? "growing its asset base" : "close to replacing what wears out";
    out.push(`From ${range}, ${s.name} spent ${fmtB(w.capex)} on capex, ${times(w.capex_da, 1)} its depreciation and amortization: ${kind}.`);
  }
  if (w.capital_growth !== null) {
    out.push(`Average invested capital ${w.new_capital >= 0 ? "grew" : "shrank"} by ${fmtB(Math.abs(w.new_capital))}, ${pct(Math.abs(w.capital_growth))} over the period.`);
  }
  if (w.roiic !== null && w.roiic < 0) {
    out.push(`After-tax operating profit fell while capital grew: the new capital has not yet paid for itself.`);
  } else if (w.roiic !== null && ml.roic !== null) {
    const vs = w.roiic < wacc ? `below the ${pct(wacc)} cost of capital: the new capital has not yet paid for itself`
      : w.roiic < ml.roic ? `above the cost of capital but below the ${pct(ml.roic)} the whole base earns: the new money earns less than the old`
      : `above the ${pct(ml.roic)} the whole base earns: the new money earns more than the old`;
    out.push(`Each new unit of that capital added ${pct(w.roiic)} in after-tax operating profit, ${vs}.`);
  } else if (w.new_capital <= 0) {
    out.push("Capital did not grow, so there is no return on new capital to measure: the bet, if any, is not in the balance sheet.");
  } else if (w.nopat_growth !== null) {
    out.push(`Capital grew too little to measure a return on it, while after-tax operating profit ${w.nopat_growth >= 0 ? "rose" : "fell"} ${pct(Math.abs(w.nopat_growth))}: the change came from the capital already in place.`);
  }
  return out;
}

// ── lens: peers ─────────────────────────────────────────────────────────────
// The same ratios for each company in its own latest fiscal year. Ratios do not
// depend on the currency, so peers reporting in different currencies compare.
export function peerRow(s) {
  const L = linesByKey(s), y = latest(s), p = previous(s);
  const m = s.measurable ? s.measures[y] : null;
  const rev = val(L, "revenue", y), ebit = val(L, "ebit", y), gp = grossProfit(L, y), capex = val(L, "capex", y);
  return {
    ticker: s.ticker, name: s.name, year: y, currency: s.currency ?? "USD", measurable: s.measurable,
    roic: m?.roic ?? null,
    gross_margin: gp !== null && rev ? gp / rev : null,
    ebit_margin: ebit !== null && rev ? ebit / rev : null,
    growth: p ? growth(rev, val(L, "revenue", p)) : null,
    capex_rev: capex !== null && rev ? capex / rev : null,
    fcf_margin: m?.fcf != null && rev ? m.fcf / rev : null,
    lev: m?.lease_adj_debt_ebitda ?? null,
  };
}

export const PEER_METRICS = [
  { key: "roic", label: "Return on invested capital", short: "ROIC", fmt: (v) => pct(v), better: "high" },
  { key: "gross_margin", label: "Gross margin", short: "Gross margin", fmt: (v) => pct(v), better: "high" },
  { key: "ebit_margin", label: "Operating margin", short: "EBIT margin", fmt: (v) => pct(v), better: "high" },
  { key: "growth", label: "Sales growth, latest year", short: "Growth", fmt: (v) => signed(v), better: "high" },
  { key: "capex_rev", label: "Capex as a share of sales", short: "Capex / sales", fmt: (v) => pct(v), better: null },
  { key: "fcf_margin", label: "Free cash flow as a share of sales", short: "FCF margin", fmt: (v) => pct(v), better: "high" },
  { key: "lev", label: "Debt and leases to EBITDA", short: "Debt / EBITDA", fmt: (v) => times(v), better: "low" },
];

/** "2nd of 5", counting only companies with a value, best first where better is set. */
export function peerRank(rows, key, ticker) {
  const m = PEER_METRICS.find((x) => x.key === key);
  const have = rows.filter((r) => r[key] !== null && Number.isFinite(r[key]));
  const me = have.find((r) => r.ticker === ticker);
  if (!me || have.length < 2) return null;
  const sorted = [...have].sort((a, b) => (m.better === "low" ? a[key] - b[key] : b[key] - a[key]));
  const n = sorted.indexOf(me) + 1;
  const ord = n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : n + "th";
  return m.better ? `${ord} of ${have.length}` : `${ord} highest of ${have.length}`;
}

/** Peer tickers from a URL parameter or storage: unique, upper case, at most 8, never the company itself. */
export function parsePeers(raw, self = "") {
  const out = [];
  for (const t of String(raw ?? "").toUpperCase().split(/[\s,;]+/)) {
    if (/^[A-Z][A-Z0-9.-]{0,9}$/.test(t) && t !== self.toUpperCase() && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 8);
}

/** One metric across the set: a dot per company on one axis, the company in focus labelled and coloured. */
export function dotStrip({ rows, key, fmt, focus, label }) {
  const pts = rows.filter((r) => r[key] !== null && Number.isFinite(r[key]));
  const W = 560, H = 84, pl = 16, pr = 16, cy = 32;
  if (!pts.length) return `<p class="p">No company in the set files what this needs.</p>`;
  let lo = Math.min(0, ...pts.map((r) => r[key])), hi = Math.max(0, ...pts.map((r) => r[key]));
  if (hi === lo) hi = lo + 1;
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const x = (v) => pl + ((v - lo) * (W - pl - pr)) / (hi - lo);
  const out = [`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}" class="chart">`];
  out.push(`<line x1="${pl}" x2="${W - pr}" y1="${cy}" y2="${cy}" stroke="${COLORS.grid}" stroke-width="2"/>`);
  if (lo < 0 && hi > 0) out.push(`<line x1="${x(0)}" x2="${x(0)}" y1="${cy - 10}" y2="${cy + 10}" stroke="${COLORS.axis}" stroke-width="1"/>`);
  // Peers first so the focus dot sits on top. Only the focus company is labelled above the line;
  // peer tickers sit below it, alternating two rows so neighbours keep clear of each other.
  const order = [...pts].filter((r) => r.ticker !== focus).sort((a, b) => a[key] - b[key]);
  const edge = (px) => (px > W - 24 ? "end" : px < 24 ? "start" : "middle");
  order.forEach((r, i) => {
    const px = x(r[key]);
    out.push(`<circle cx="${px}" cy="${cy}" r="6" fill="${COLORS.muted}" stroke="#fff" stroke-width="2"><title>${esc(`${r.ticker} · ${fmt(r[key])}`)}</title></circle>`);
    out.push(`<text x="${px}" y="${cy + (i % 2 ? 36 : 22)}" text-anchor="${edge(px)}" font-size="11" fill="${COLORS.muted}">${esc(r.ticker)}</text>`);
  });
  const me = pts.find((r) => r.ticker === focus);
  if (me) {
    out.push(`<circle cx="${x(me[key])}" cy="${cy}" r="8" fill="${COLORS.s1}" stroke="#fff" stroke-width="2"><title>${esc(`${me.ticker} · ${fmt(me[key])}`)}</title></circle>`);
    const anchor = x(me[key]) > W - 90 ? "end" : x(me[key]) < 90 ? "start" : "middle";
    out.push(`<text x="${x(me[key])}" y="${cy - 14}" text-anchor="${anchor}" font-size="12" font-weight="700" fill="${COLORS.ink}">${esc(`${me.ticker} ${fmt(me[key])}`)}</text>`);
  }
  out.push("</svg>");
  return out.join("");
}

/** A cushion as a bar: how much of the profit line can go before the threshold. */
export function cushionBar(c) {
  const W = 560, H = 26, v = c.cushion === null ? 0 : Math.max(0, Math.min(1, c.cushion));
  const col = c.cushion === null ? COLORS.grid : v < 0.25 ? COLORS.s2 : COLORS.s1;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.label)}: ${c.cushion === null ? "not measurable" : pct(c.cushion, 0) + " of " + c.of + " can go"}" class="chart">` +
    `<rect x="0" y="6" width="${W}" height="14" rx="4" fill="${COLORS.grid}"/>` +
    (v > 0 ? `<rect x="0" y="6" width="${Math.max(8, v * W)}" height="14" rx="4" fill="${col}"/>` : "") + "</svg>";
}
