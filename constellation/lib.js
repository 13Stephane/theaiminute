// The Constellation console's logic, apart from the page so the tests can run it.
// Everything here is a pure function of a snapshot from the `constellation`
// function (schema constellation.snapshot.v2; v1 is still read, as US GAAP in
// dollars) and the reader's inputs. No network, no DOM.

export const SCHEMA = "constellation.snapshot.v3";
const READS = new Set(["constellation.snapshot.v1", "constellation.snapshot.v2", SCHEMA]);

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
    ebit_derived: String(L.ebit?.tags?.[y] ?? "").startsWith("derived:"),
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
// Where a reader looks a market cap up: a link only, nothing is fetched.
export function quoteUrl(ticker) {
  return `https://finance.yahoo.com/quote/${encodeURIComponent(String(ticker).toUpperCase().replace(/\./g, "-"))}`;
}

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

// ── football field: the company valued at its peers' multiples ──────────────
// Each peer's multiple is its own EV (typed market cap + debt + leases − cash,
// in its reporting currency) over its own latest-year figure, so multiples carry
// no currency. Applied to the company's figure, a multiple gives an implied EV,
// and the company's own debt, leases and cash turn that into an implied market
// cap in the company's currency, comparable with its price.
export const FIELD_METRICS = [
  { key: "ev_sales", label: "EV / Sales", base: "sales" },
  { key: "ev_gp", label: "EV / Gross profit", base: "gp" },
  { key: "ev_ebitda", label: "EV / EBITDA", base: "ebitda" },
  { key: "ev_ebit", label: "EV / EBIT", base: "ebit" },
  { key: "ev_fcf", label: "EV / Free cash flow", base: "fcf" },
  { key: "pe", label: "Price / Earnings", base: "ni", equity: true },
];

/** The latest-year figures a multiple divides by, and the bridge from EV to market cap. */
export function fieldBases(s) {
  const L = linesByKey(s), y = latest(s), m = s.measurable ? s.measures[y] : null;
  const ebit = val(L, "ebit", y), da = val(L, "da", y) ?? val(L, "cf_da", y);
  const cfo = val(L, "cfo", y), capex = val(L, "capex", y);
  return {
    year: y, currency: s.currency ?? "USD",
    sales: val(L, "revenue", y), gp: grossProfit(L, y), ebit,
    ebitda: m?.ebitda ?? (ebit !== null && da !== null ? ebit + da : null),
    fcf: m?.fcf ?? (cfo !== null && capex !== null ? cfo - capex : null),
    ni: val(L, "net_income", y),
    netDebt: (debtOf(L, y) ?? 0) + (leasesOf(L, y) ?? 0) - (cashOf(L, y) ?? 0),
  };
}

/** One company's multiples at a market cap in its own currency (units, not billions). */
export function multiplesAt(s, mcap) {
  if (!(mcap > 0)) return null;
  const b = fieldBases(s), ev = mcap + b.netDebt;
  const r = (num, d) => (d === null || d <= 0 ? null : num / d);
  return { ev, mcap, ev_sales: r(ev, b.sales), ev_gp: r(ev, b.gp), ev_ebitda: r(ev, b.ebitda), ev_ebit: r(ev, b.ebit), ev_fcf: r(ev, b.fcf), pe: r(mcap, b.ni) };
}

const quantile = (xs, q) => {
  const a = [...xs].sort((p, n) => p - n), i = (a.length - 1) * q, lo = Math.floor(i);
  return a[lo] + (a[Math.ceil(i)] - a[lo]) * (i - lo);
};

/**
 * @param s the company's snapshot
 * @param peers [{snap, mcap}] with mcap in each peer's own currency units, or null when not typed in
 * @param ownMcap the company's market cap in its currency units, or null
 */
export function footballField(s, peers, ownMcap = null) {
  const b = fieldBases(s);
  const priced = peers.filter((p) => p.mcap > 0).map((p) => ({ ticker: p.snap.ticker, m: multiplesAt(p.snap, p.mcap) }));
  const own = ownMcap > 0 ? multiplesAt(s, ownMcap) : null;
  const toEquity = (metric, mult) => (metric.equity ? mult * b[metric.base] : mult * b[metric.base] - b.netDebt);
  const rows = FIELD_METRICS.map((metric) => {
    const base = b[metric.base];
    const pts = priced.filter((p) => p.m[metric.key] !== null).map((p) => ({ ticker: p.ticker, multiple: p.m[metric.key] }));
    const row = { ...metric, base, own: own ? own[metric.key] : null, peers: pts, reason: null };
    if (base === null) return { ...row, reason: "the company files no figure for it" };
    if (base <= 0) return { ...row, reason: "the company's figure is zero or negative" };
    if (pts.length < 2) return { ...row, reason: pts.length ? "one priced peer has a usable figure; two are needed" : "no priced peer has a usable figure" };
    const mult = pts.map((p) => p.multiple);
    const q = { low: Math.min(...mult), q1: quantile(mult, 0.25), median: quantile(mult, 0.5), q3: quantile(mult, 0.75), high: Math.max(...mult) };
    return {
      ...row, multiples: q,
      value: Object.fromEntries(Object.entries(q).map(([k, v]) => [k, toEquity(metric, v)])),
      peers: pts.map((p) => ({ ...p, value: toEquity(metric, p.multiple) })),
    };
  });
  const missing = peers.filter((p) => !(p.mcap > 0)).map((p) => p.snap.ticker);
  return { rows, bases: b, ownMcap: ownMcap > 0 ? ownMcap : null, priced: priced.length, missing };
}

/** The field as a chart: one bar per multiple, low to high across peers, the middle half darker, the median marked, the company's price as a line. */
export function fieldChart(f, label) {
  const rows = f.rows.filter((r) => r.value);
  if (!rows.length) return "";
  const vals = rows.flatMap((r) => [r.value.low, r.value.high]).concat(f.ownMcap ? [f.ownMcap] : []);
  let lo = Math.min(0, ...vals), hi = Math.max(...vals);
  const step = niceStep((hi - lo) / 4);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const W = 900, pl = 170, pr = 24, rowH = 46, pt = 30, H = pt + rows.length * rowH + 30;
  const x = (v) => pl + ((v - lo) * (W - pl - pr)) / (hi - lo);
  const out = [`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}" class="chart field">`];
  for (let v = lo; v <= hi + step / 2; v += step) {
    out.push(`<line x1="${x(v)}" x2="${x(v)}" y1="${pt - 8}" y2="${H - 26}" stroke="${COLORS.grid}"/>`);
    out.push(`<text x="${x(v)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="${COLORS.axis}">${esc(fmtB(v, 0))}</text>`);
  }
  rows.forEach((r, i) => {
    const cy = pt + i * rowH + rowH / 2, v = r.value;
    out.push(`<text x="${pl - 12}" y="${cy - 3}" text-anchor="end" font-size="13" font-weight="600" fill="${COLORS.ink}">${esc(r.label)}</text>`);
    out.push(`<text x="${pl - 12}" y="${cy + 13}" text-anchor="end" font-size="11" fill="${COLORS.muted}">${esc(`${times(r.multiples.low, 1)} to ${times(r.multiples.high, 1)}`)}</text>`);
    const x0 = x(Math.min(v.low, v.high)), x1 = x(Math.max(v.low, v.high));
    out.push(`<rect x="${x0}" y="${cy - 9}" width="${Math.max(3, x1 - x0)}" height="18" rx="4" fill="#bfdde6"><title>${esc(`${r.label}: ${fmtB(v.low)} to ${fmtB(v.high)}`)}</title></rect>`);
    const m0 = x(Math.min(v.q1, v.q3)), m1 = x(Math.max(v.q1, v.q3));
    out.push(`<rect x="${m0}" y="${cy - 9}" width="${Math.max(3, m1 - m0)}" height="18" rx="4" fill="${COLORS.s1}"><title>${esc(`middle half: ${fmtB(v.q1)} to ${fmtB(v.q3)}`)}</title></rect>`);
    out.push(`<line x1="${x(v.median)}" x2="${x(v.median)}" y1="${cy - 13}" y2="${cy + 13}" stroke="${COLORS.ink}" stroke-width="2.5"><title>${esc(`median ${times(r.multiples.median, 1)} → ${fmtB(v.median)}`)}</title></line>`);
  });
  if (f.ownMcap) {
    const px = x(f.ownMcap);
    out.push(`<line x1="${px}" x2="${px}" y1="${pt - 14}" y2="${H - 26}" stroke="${COLORS.s2}" stroke-width="2" stroke-dasharray="6 4"/>`);
    out.push(`<text x="${px}" y="${pt - 18}" text-anchor="${px > W - 120 ? "end" : "middle"}" font-size="12" font-weight="700" fill="${COLORS.s2}">${esc("Market cap " + fmtB(f.ownMcap))}</text>`);
  }
  out.push("</svg>");
  return out.join("");
}

// ── the curator's lenses (L1 to L7) ─────────────────────────────────────────
// The record is drafted from the filings, checked by a gate and approved in the
// control room; the server derives the synthesis, the position map and the
// bridge (supabase/functions/constellation/lenses.ts). The page only draws them.

export const LENS_LABEL = { l1: "L1 Industry", l2: "L2 Value vector", l3: "L3 Moat", l4: "L4 Bet", l5: "L5 Fragility", l6: "L6 People", l7: "L7 Trajectory" };
export const DIM_LABEL = {
  algorithm_ip: "Algorithm and IP", data: "Data", counter_positioning: "Counter-positioning", network: "Network",
  scale: "Scale", switching: "Switching costs", regulation: "Regulation",
};
export const STATE_LABEL = { reinforcing: "Reinforcing", neutral: "Neutral", eroding: "Eroding", structural_threat: "Structural threat", absent: "Not examined" };
export const STATE_COLOR = { reinforcing: COLORS.s1, neutral: "#b8b3a7", eroding: COLORS.s2, structural_threat: "#9a3b12", absent: "none" };
const FORCE_LABEL = { rivalry: "Rivalry", new_entrants: "New entrants", substitutes: "Substitutes", buyer_power: "Buyer power", supplier_power: "Supplier power" };
const LEVEL = { low: 1, medium: 2, high: 3 };
const CONDITION_LABEL = { fungibility: "fungibility", arbitrage: "arbitrage", free_entry: "free entry" };
const CLOCK_LABEL = { technical: "technical", commercial: "commercial", regulatory_political: "regulatory-political" };
const DOC_LABEL = { annual: "Annual report", proxy: "Proxy statement" };

export const pts = (v, dp = 0) => (v > 0 ? "+" : v < 0 ? "\u2212" : "\u00b1") + Math.abs(v).toFixed(dp);

/** A citation chip: the section on its face, the quote on hover; dashed when unverified or absent. */
export function citeChip(cite, warnings = []) {
  if (!cite || cite.doc === "none" || !cite.quote) return `<span class="cite dead" title="No passage in the filing supports this point; it is the reader's judgment.">no quote</span>`;
  const head = cite.quote.slice(0, 40);
  const unverified = warnings.some((w) => w.includes(head));
  const where = `${DOC_LABEL[cite.doc] ?? cite.doc}${cite.section ? " · " + cite.section.replace(/^Proxy statement: /, "") : ""}`;
  return `<span class="cite${unverified ? " dead" : ""}" tabindex="0" data-tip="${esc((unverified ? "Not found word for word in the filing as read. " : "") + "\u201c" + cite.quote + "\u201d")}">${esc(unverified ? where + " · unverified" : where)}</span>`;
}

/** Porter's five forces: rivalry in the middle, the four pressures around it. */
export function forcesDiagram(forces, arenaName) {
  const W = 620, H = 380, bw = 170, bh = 82;
  const pos = {
    new_entrants: [W / 2, 54], substitutes: [W / 2, H - 54], supplier_power: [100, H / 2], buyer_power: [W - 100, H / 2], rivalry: [W / 2, H / 2],
  };
  const by = Object.fromEntries((forces ?? []).map((f) => [f.force, f]));
  const box = (k) => {
    const [cx, cy] = pos[k], f = by[k], lvl = f ? LEVEL[f.intensity] ?? 0 : 0, gap = !f || f.intensity === "not_examined";
    const w = k === "rivalry" ? bw + 30 : bw;
    const segs = [1, 2, 3].map((i) => `<rect x="${cx - 39 + (i - 1) * 27}" y="${cy + 12}" width="24" height="8" rx="2" fill="${!gap && i <= lvl ? (lvl === 3 ? COLORS.s2 : COLORS.s1) : COLORS.grid}"/>`).join("");
    return `<g class="hit" data-tip="${esc(`${FORCE_LABEL[k]}: ${gap ? "not examined" : f.intensity}${f?.why ? ". " + f.why : ""}`)}">` +
      `<rect x="${cx - w / 2}" y="${cy - bh / 2}" width="${w}" height="${bh}" rx="10" fill="#fff" stroke="${gap ? COLORS.axis : COLORS.ref}" stroke-width="1.2"${gap ? ' stroke-dasharray="5 4"' : ""}/>` +
      `<text x="${cx}" y="${cy - 14}" text-anchor="middle" font-size="13" font-weight="600" fill="${COLORS.ink}">${FORCE_LABEL[k]}</text>` +
      `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" fill="${COLORS.muted}">${gap ? "not examined" : f.intensity}</text>${segs}</g>`;
  };
  const arrow = (k) => {
    const [x1, y1] = pos[k], [x2, y2] = pos.rivalry;
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
    const s = k === "new_entrants" || k === "substitutes" ? bh / 2 + 4 : bw / 2 + 4, e = k === "new_entrants" || k === "substitutes" ? bh / 2 + 8 : (bw + 30) / 2 + 8;
    return `<line x1="${x1 + ux * s}" y1="${y1 + uy * s}" x2="${x2 - ux * e}" y2="${y2 - uy * e}" stroke="${COLORS.axis}" stroke-width="1.5" marker-end="url(#ah)"/>`;
  };
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(`Five forces in ${arenaName}: ` + (forces ?? []).map((f) => `${FORCE_LABEL[f.force]} ${f.intensity.replace("_", " ")}`).join(", "))}">` +
    `<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="${COLORS.axis}"/></marker></defs>` +
    ["new_entrants", "substitutes", "supplier_power", "buyer_power"].map(arrow).join("") +
    Object.keys(pos).map(box).join("") + "</svg>";
}

/** Value migration between two layers, and whether it runs toward the company. */
export function vectorDiagram(v) {
  const W = 620, H = 120, gap = v.direction === "not_examined";
  const col = v.direction === "toward" ? COLORS.s1 : v.direction === "away" ? COLORS.s2 : COLORS.axis;
  const word = { toward: "toward the company", away: "away from the company", stable: "stable", not_examined: "not examined" }[v.direction];
  const box = (x, label) => `<rect x="${x}" y="30" width="200" height="54" rx="10" fill="#fff" stroke="${COLORS.ref}"${gap ? ' stroke-dasharray="5 4"' : ""}/>` +
    `<foreignObject x="${x + 8}" y="34" width="184" height="46"><div xmlns="http://www.w3.org/1999/xhtml" style="font:12.5px Inter,system-ui;color:${COLORS.ink};display:flex;align-items:center;justify-content:center;height:46px;text-align:center;line-height:1.25">${esc(label || "\u2013")}</div></foreignObject>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(`Value moves from ${v.from_layer} to ${v.to_layer}: ${word}`)}">` +
    `<defs><marker id="av" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0L10,5L0,10z" fill="${col}"/></marker></defs>` +
    box(10, v.from_layer) + box(W - 210, v.to_layer) +
    `<line x1="220" y1="57" x2="${W - 222}" y2="57" stroke="${col}" stroke-width="${gap ? 1.5 : 3}"${gap || v.direction === "stable" ? ' stroke-dasharray="6 5"' : ""} marker-end="url(#av)"/>` +
    `<text x="${W / 2}" y="46" text-anchor="middle" font-size="12.5" font-weight="600" fill="${col}">${esc(word)}</text>` +
    `<text x="110" y="104" text-anchor="middle" font-size="11" fill="${COLORS.muted}">from</text><text x="${W - 110}" y="104" text-anchor="middle" font-size="11" fill="${COLORS.muted}">to</text></svg>`;
}

/** The seven sub-dimensions as tiles; absent ones dashed: "no claim registered". */
export function moatTiles(dims, warnings = []) {
  return `<div class="moatgrid">${(dims ?? []).map((d) => {
    const fill = STATE_COLOR[d.state], absent = d.state === "absent";
    return `<div class="moattile ${esc(d.state)}" style="${absent ? "" : `border-left-color:${fill}`}">` +
      `<div class="mt-h"><b>${esc(DIM_LABEL[d.dim] ?? d.dim)}</b><span class="mt-s" style="${absent ? "" : `background:${fill};color:#fff`}">${esc(STATE_LABEL[d.state])}</span></div>` +
      `<p>${esc(absent ? "No claim registered: this sub-dimension was not examined." : d.why)}</p>` +
      `<div class="mt-f">${d.ai_direction !== "none" && d.ai_direction !== "not_examined" ? `<span class="small">AI ${esc(d.ai_direction)} it</span>` : ""}${absent ? "" : citeChip(d.cite, warnings)}</div></div>`;
  }).join("")}</div>`;
}

/** Appropriability against complementary assets, each the mean of its sub-dimensions' scores. */
export function positionMap(pos, name) {
  const S = 320, pad = 34, mid = pad + (S - 2 * pad) / 2, half = (S - 2 * pad) / 2;
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  const q = (label, x, y, anchor) => `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="11.5" fill="${COLORS.muted}">${label}</text>`;
  const placed = pos.assets !== null && pos.appropriability !== null;
  const px = placed ? mid + clamp(pos.assets) * half : 0, py = placed ? mid - clamp(pos.appropriability) * half : 0;
  return `<svg viewBox="0 0 ${S} ${S}" class="chart" style="max-width:${S}px" role="img" aria-label="${esc(placed ? `${name} sits in the ${pos.quadrant} quadrant` : "Not enough sub-dimensions examined to place the company")}">` +
    `<rect x="${pad}" y="${pad}" width="${S - 2 * pad}" height="${S - 2 * pad}" fill="#fff" stroke="${COLORS.grid}"/>` +
    `<rect x="${mid}" y="${pad}" width="${half}" height="${half}" fill="${COLORS.s1}" fill-opacity=".07"/>` +
    `<line x1="${mid}" x2="${mid}" y1="${pad}" y2="${S - pad}" stroke="${COLORS.axis}"/><line x1="${pad}" x2="${S - pad}" y1="${mid}" y2="${mid}" stroke="${COLORS.axis}"/>` +
    q("Inventor", pad + 8, pad + 18, "start") + q("Integrated capturer", S - pad - 8, pad + 18, "end") +
    q("Commodity", pad + 8, S - pad - 10, "start") + q("Asset-holder", S - pad - 8, S - pad - 10, "end") +
    `<text x="${S / 2}" y="${S - 8}" text-anchor="middle" font-size="11" fill="${COLORS.ink}">Complementary assets \u2192</text>` +
    `<text x="14" y="${S / 2}" text-anchor="middle" font-size="11" fill="${COLORS.ink}" transform="rotate(-90 14 ${S / 2})">Appropriability \u2192</text>` +
    (placed ? `<circle cx="${px}" cy="${py}" r="8" fill="${COLORS.s1}" stroke="#fff" stroke-width="2" class="hit" data-tip="${esc(`Assets ${pos.assets.toFixed(2)}, appropriability ${pos.appropriability.toFixed(2)}`)}"/>` +
      `<text x="${px + 12}" y="${py + 4}" font-size="12" font-weight="600" fill="${COLORS.ink}">${esc(name)}</text>` : "") + "</svg>";
}

/** The bridge: base rate, each lens's signed delta, the probability; the 65% single-source ceiling drawn. */
export function bridgeChart(b, ceiling = 65) {
  const W = 900, H = 280, pl = 44, pr = 16, pt = 20, pb = 54;
  const keys = Object.keys(LENS_LABEL);
  const steps = [{ label: "Base rate", from: 0, to: b.base_rate, kind: "end" }];
  let run = b.base_rate;
  for (const k of keys) { const d = b.deltas[k]; steps.push({ label: LENS_LABEL[k], from: run, to: run + d, kind: d >= 0 ? "up" : "down", d }); run += d; }
  steps.push({ label: "Probability", from: 0, to: b.probability, kind: "end" });
  const hi = Math.min(100, Math.ceil(Math.max(ceiling, ...steps.map((s) => Math.max(s.from, s.to))) / 10) * 10 + 10);
  const y = (v) => pt + (hi - v) * (H - pt - pb) / hi, bw = (W - pl - pr) / steps.length;
  const g = [];
  for (let t = 0; t <= hi; t += 20) g.push(`<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}" stroke="${t ? COLORS.grid : COLORS.axis}"/><text x="${pl - 6}" y="${y(t) + 4}" text-anchor="end" font-size="11" fill="${COLORS.muted}">${t}%</text>`);
  g.push(`<line x1="${pl}" x2="${W - pr}" y1="${y(ceiling)}" y2="${y(ceiling)}" stroke="${COLORS.ref}" stroke-dasharray="5 4"/><text x="${W - pr}" y="${y(ceiling) - 5}" text-anchor="end" font-size="11" fill="${COLORS.ref}">${ceiling}% single-source ceiling</text>`);
  steps.forEach((s, i) => {
    const x = pl + i * bw + bw * 0.18, w = bw * 0.64, top = y(Math.max(s.from, s.to)), h = Math.max(2, Math.abs(y(s.from) - y(s.to)));
    const col = s.kind === "end" ? COLORS.ref : s.kind === "up" ? COLORS.s1 : COLORS.s2;
    const val = s.kind === "end" ? `${s.to}%` : `${pts(s.d, Number.isInteger(s.d) ? 0 : 1)} pts`;
    g.push(`<rect x="${x}" y="${top}" width="${w}" height="${h}" rx="3" fill="${col}" class="hit" data-tip="${esc(s.label + ": " + val)}"/>`);
    g.push(`<text x="${x + w / 2}" y="${top - 6}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${COLORS.ink}">${esc(val)}</text>`);
    const [a, c] = s.label.split(/ (.+)/);
    g.push(`<text x="${x + w / 2}" y="${H - pb + 18}" text-anchor="middle" font-size="11" fill="${COLORS.muted}">${esc(a)}</text>` + (c ? `<text x="${x + w / 2}" y="${H - pb + 32}" text-anchor="middle" font-size="11" fill="${COLORS.muted}">${esc(c)}</text>` : ""));
    if (i < steps.length - 1 && s.kind !== "end" || i === 0) g.push(`<line x1="${x + w}" x2="${x + bw}" y1="${y(s.to)}" y2="${y(s.to)}" stroke="${COLORS.axis}" stroke-dasharray="2 2"/>`);
  });
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(`Bridge from a ${b.base_rate}% base rate to a ${b.probability}% probability: ` + keys.map((k) => `${LENS_LABEL[k]} ${pts(b.deltas[k])}`).join(", "))}">${g.join("")}</svg>`;
}

/** A 0 to 100% bar for a condition's odds. */
export function oddsBar(odds, label) {
  const W = 300, H = 18, v = Math.max(0, Math.min(1, odds));
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" style="max-width:${W}px" role="img" aria-label="${esc(label)}: ${Math.round(v * 100)}%">` +
    `<rect x="0" y="4" width="${W}" height="10" rx="4" fill="${COLORS.grid}"/><rect x="0" y="4" width="${Math.max(6, v * W)}" height="10" rx="4" fill="${v < 0.5 ? COLORS.s2 : COLORS.s1}"/></svg>`;
}

export const fenceLine = (f) =>
  `breaks ${CONDITION_LABEL[f.condition] ?? f.condition} through ${f.asset}; ${f.fence_origin}, on a ${CLOCK_LABEL[f.clock_type] ?? f.clock_type} clock; protects ${f.driver}`;

/**
 * Where the lenses and the filed figures agree or pull apart. Each check names
 * the lens, a verdict (agrees, tension, open) and the figures behind it.
 * @param s the snapshot  @param c the lens record  @param d its derived values
 * @param field an optional football field (stage 4) for the price check
 */
export function coherence(s, c, d, field = null) {
  const out = [];
  if (!s.measurable) return [{ lens: "All", verdict: "open", text: "A check failed for this company, so the figures cannot be set against the lenses." }];
  const wacc = s.conventions.wacc, ys = s.years.filter((y) => s.measures[y]?.roic != null);
  const roic = ys.map((y) => s.measures[y].roic), last = roic[roic.length - 1], first = roic[0];
  const above = roic.filter((r) => r > wacc).length;
  const spread = `ROIC ${pct(last)} against a ${pct(wacc)} cost of capital in ${fy(ys[ys.length - 1])}; above it in ${above} of ${ys.length} years`;

  const fences = d.fences.length;
  // A fence should show as returns above the cost of capital: in the latest year and in most years.
  if (fences && (last <= wacc || above * 2 < ys.length)) out.push({ lens: "L3 Moat", verdict: "tension", text: `The read claims ${fences} fence${fences > 1 ? "s" : ""}, but returns do not show it: ${spread}.` });
  else if (fences) out.push({ lens: "L3 Moat", verdict: "agrees", text: `${fences} fence${fences > 1 ? "s" : ""} claimed; ${spread}.` });
  else if (last > 2 * wacc) out.push({ lens: "L3 Moat", verdict: "tension", text: `No fence is claimed, yet ${spread}: something protects these returns that the read has not named.` });
  else out.push({ lens: "L3 Moat", verdict: "agrees", text: `No fence claimed, and returns sit near the cost of capital: ${spread}.` });

  const l7 = c.trajectory.delta_l7, rising = last > first;
  out.push({
    lens: "L7 Trajectory", verdict: (l7 > 0) === (last > wacc && rising) || l7 === 0 ? "agrees" : "tension",
    text: `L7 scores ${pts(l7)} pts; ROIC went from ${pct(first)} to ${pct(last)} over ${fy(ys[0])} to ${fy(ys[ys.length - 1])}.`,
  });

  const b = betLens(s);
  if (b) {
    const w = b.window, l4 = c.bet.delta_l4;
    if (w.roiic !== null) {
      out.push({
        lens: "L4 Bet", verdict: l4 > 0 && w.roiic < wacc ? "tension" : "agrees",
        text: `L4 scores ${pts(l4)} pts; each new unit of capital from ${fy(w.from)} to ${fy(w.to)} earned ${pct(w.roiic)} after tax${w.roiic < wacc ? ", below the cost of capital" : ""}.`,
      });
    } else {
      out.push({ lens: "L4 Bet", verdict: "open", text: `L4 scores ${pts(l4)} pts; capital grew too little from ${fy(w.from)} to ${fy(w.to)} to measure a return on new capital.` });
    }
    const thin = b.stress.filter((x) => x.cushion !== null && x.cushion < 0.25), l5 = c.bet.delta_l5;
    out.push({
      lens: "L5 Fragility", verdict: thin.length && l5 >= 0 ? "tension" : "agrees",
      text: thin.length
        ? `L5 scores ${pts(l5)} pts; little room before ${thin.map((x) => x.label.charAt(0).toLowerCase() + x.label.slice(1)).join(" and ")}.`
        : `L5 scores ${pts(l5)} pts; the stress tests leave at least 25% room on every threshold measured.`,
    });
  }

  const call = c.thesis.probability - c.thesis.base_rate;
  if (field && field.ownMcap && field.rows.some((r) => r.value)) {
    const medians = field.rows.filter((r) => r.value).map((r) => r.value.median).filter((v) => v > 0);
    const below = medians.filter((m) => m < field.ownMcap).length;
    out.push({
      lens: "Price", verdict: call > 0 && below === medians.length ? "tension" : "agrees",
      text: `The market cap sits above the peer-median value on ${below} of ${medians.length} multiples` +
        (call > 0 && below === medians.length ? ": the thesis has to beat a price that already runs ahead of every peer measure." : "."),
    });
  } else {
    out.push({ lens: "Price", verdict: "open", text: "Type market caps for the company and at least two peers on stage 4 to set the thesis against the price." });
  }
  return out;
}

// ── staff and customer ratings ─────────────────────────────────────────────
// Entered by hand by the curator. The newest entry per company and source wins.
export function latestRatings(rows) {
  const best = new Map();
  for (const r of rows) {
    const k = `${r.ticker}|${r.audience}|${String(r.source).toLowerCase()}`;
    if (!best.has(k) || r.as_of > best.get(k).as_of) best.set(k, r);
  }
  return [...best.values()];
}
export function ratingsTables(rows, tickers) {
  const all = latestRatings(rows);
  const n = (v) => (v === null || v === undefined ? "–" : String(Number(v)));
  const link = (u) => (/^https:\/\//i.test(u) ? esc(u) : "#");
  return [["staff", "Staff"], ["customers", "Customers"]].map(([aud, title]) => {
    const staff = aud === "staff";
    const mine = tickers.flatMap((t) => all.filter((r) => r.ticker === t && r.audience === aud).sort((a, b) => String(a.source).localeCompare(String(b.source))));
    const missing = tickers.filter((t) => !mine.some((r) => r.ticker === t));
    const none = missing.length ? `<p class="small">No ${aud === "staff" ? "staff" : "customer"} rating entered for ${esc(missing.join(", "))}.</p>` : "";
    if (!mine.length) return `<h4 class="ratingh">${title}</h4>${none}`;
    const body = mine.map((r) => `<tr${r.ticker === tickers[0] ? ' class="focus"' : ""}><th scope="row">${esc(r.ticker)}<span class="peername">${esc(r.source)}${r.note ? " · " + esc(r.note) : ""}</span></th>` +
      `<td>${n(r.rating)} / ${n(r.scale)}</td>${staff ? `<td>${r.culture === null || r.culture === undefined ? "–" : n(r.culture) + " / " + n(r.scale)}</td>` : ""}` +
      `<td>${r.reviews === null || r.reviews === undefined ? "–" : Number(r.reviews).toLocaleString("en-US")}</td><td><a href="${link(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.as_of)}</a></td></tr>`).join("");
    return `<h4 class="ratingh">${title}</h4><div class="tbl-wrap"><table class="st"><thead><tr><th>Company and source</th><th>Rating</th>${staff ? "<th>Culture and values</th>" : ""}<th>Reviews</th><th>Looked up</th></tr></thead><tbody>${body}</tbody></table></div>${none}`;
  }).join("");
}

// ── what the price implies (reverse DCF) ───────────────────────────────────
// The steady NOPAT growth over `years` that makes the discounted cash flow equal
// today's enterprise value. Growth is paid for by reinvesting growth / ronic of
// NOPAT; a shrinking firm releases nothing. After `years`, growth is `terminal`.
export function dcfValue(nopat, g, { wacc, ronic, terminal, years }) {
  let pv = 0, n = nopat;
  for (let t = 1; t <= years; t++) {
    n *= 1 + g;
    pv += (n * (1 - Math.max(g, 0) / ronic)) / (1 + wacc) ** t;
  }
  return pv + (n * (1 + terminal) * (1 - terminal / ronic)) / (wacc - terminal) / (1 + wacc) ** years;
}
export const RONIC_CAP = 0.3, IMPLIED_YEARS = 10;
export function impliedExpectations(s, marketCap, opts = {}) {
  const v = valuation(s, marketCap);
  if (!v) return { status: "no_cap" };
  const ys = s.years, m = s.measures[ys[ys.length - 1]];
  if (!m || !(m.nopat > 0)) return { status: "no_profit" };
  const wacc = opts.wacc ?? s.conventions.wacc;
  const ronic = opts.ronic ?? Math.min(m.roic ?? RONIC_CAP, RONIC_CAP);
  const terminal = opts.terminal ?? 0.025, years = opts.years ?? IMPLIED_YEARS;
  // Below the cost of capital growth destroys value, and no single growth solves.
  if (!(ronic > wacc && wacc > terminal && terminal >= 0)) return { status: "bad_inputs", wacc, ronic, terminal };
  const at = (g) => dcfValue(m.nopat, g, { wacc, ronic, terminal, years });
  const first = s.measures[ys[0]], span = ys.length - 1;
  const out = {
    status: "ok", ev: v.ev, nopat: m.nopat, wacc, ronic, terminal, years,
    year: ys[ys.length - 1], from: ys[0],
    history: span > 0 && first && first.nopat > 0 ? (m.nopat / first.nopat) ** (1 / span) - 1 : null,
    steadyShare: m.nopat / wacc / v.ev, // the part of EV that today's profit, held flat for ever, would justify
  };
  let lo = -0.5, hi = 1;
  if (v.ev < at(lo)) return { ...out, status: "below" };
  if (v.ev > at(hi)) return { ...out, status: "above" };
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid) < v.ev) lo = mid; else hi = mid;
  }
  return { ...out, g: (lo + hi) / 2 };
}

// ── analyst views, typed in by the curator ─────────────────────────────────
export function analystTable(rows) {
  if (!rows.length) return `<p class="small">No analyst view entered for this company yet.</p>`;
  const money = (v, c) => (v === null || v === undefined ? "–" : `${esc(c)} ${Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 })}`);
  const link = (u) => (/^https:\/\//i.test(u) ? esc(u) : "#");
  const body = rows.map((r) => {
    const range = r.target_low !== null && r.target_high !== null ? `<span class="peername">${money(r.target_low, r.currency)} to ${money(r.target_high, r.currency)}</span>` : "";
    const up = r.target_mean !== null && r.price > 0 ? `<span class="peername">${signed(r.target_mean / r.price - 1)} on ${money(r.price, r.currency)}</span>` : "";
    return `<tr><th scope="row">${esc(r.source)}<span class="peername">${esc([r.forecast, r.note].filter(Boolean).join(" · "))}</span></th><td>${esc(r.rating || "–")}</td><td>${r.analysts ?? "–"}</td>` +
      `<td>${money(r.target_mean, r.currency)}${range}${up}</td><td><a href="${link(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.as_of)}</a></td></tr>`;
  }).join("");
  return `<div class="tbl-wrap"><table class="st"><thead><tr><th>Source and forecast</th><th>Rating</th><th>Analysts</th><th>Price target</th><th>Looked up</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
