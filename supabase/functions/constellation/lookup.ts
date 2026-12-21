// Finding the SEC filer behind what a reader types: a company name ("InBev")
// or an ISIN (BE0974293251, the Brussels share). The console reads SEC filings
// only, so every answer is an SEC ticker, or an honest "not an SEC filer".
//
// Names are matched against the SEC's own ticker list. An ISIN is resolved to
// its issuer's name with OpenFIGI (free, no key needed at this volume), and
// that name is matched against the same list.

import { EdgarError, type Fetch, type TickerRow, tickerList } from "./edgar.ts";

export type Candidate = { ticker: string; name: string; cik: string; also: string[] };
export type LookupResult = {
  query: string;
  kind: "name" | "isin";
  issuer: string | null;      // for an ISIN: the issuer OpenFIGI names
  candidates: Candidate[];
  // Safe to open the first candidate without asking: an ISIN whose US listing is
  // an SEC ticker, or whose issuer's name matches one filer word for word.
  confident: boolean;
};

export class LookupError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const OPENFIGI_URL = "https://api.openfigi.com/v3/mapping";
const MAX_CANDIDATES = 8;

/** ISO 6166: two letters, nine alphanumerics, a check digit (Luhn over the letters as numbers). */
export function isIsin(q: string): boolean {
  const s = q.trim().toUpperCase();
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

// Legal forms and filler words that say nothing about which company it is.
const STOP = new Set([
  "inc", "incorporated", "corp", "corporation", "co", "company", "ltd", "limited", "plc", "llc", "lp",
  "sa", "nv", "ag", "se", "spa", "ab", "asa", "as", "oyj", "kgaa", "publ", "bv", "sca", "sas",
  "holding", "holdings", "group", "the", "and", "of", "de", "adr", "ads", "class", "cl", "a", "b", "s", "n", "v",
]);

export function nameTokens(name: string): string[] {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().split(" ")
    .filter((t) => t && !STOP.has(t));
}

// One entry per filer: the SEC lists a company once per ticker (BUD and BUDFF).
function byCompany(rows: TickerRow[]): Candidate[] {
  const seen = new Map<string, Candidate>();
  for (const r of rows) {
    const c = seen.get(r.cik);
    if (c) { if (!c.also.includes(r.ticker)) c.also.push(r.ticker); }
    else seen.set(r.cik, { ticker: r.ticker, name: r.name, cik: r.cik, also: [] });
  }
  return [...seen.values()];
}

/** What a reader typed: every word must start a word of the company's name; a ticker typed exactly ranks first. */
export function searchByName(rows: TickerRow[], query: string): Candidate[] {
  const q = nameTokens(query);
  const upper = query.trim().toUpperCase();
  const scored: { c: Candidate; score: number; rank: number }[] = [];
  byCompany(rows).forEach((c, rank) => {
    const words = nameTokens(c.name);
    let score = 0;
    if (c.ticker === upper || c.also.includes(upper)) score += 10;
    if (q.length && q.every((t) => words.some((w) => w.startsWith(t)))) {
      score += 4;
      if (words.join(" ").startsWith(q.join(" "))) score += 2;
      if (q.every((t) => words.includes(t))) score += 1;
    }
    if (score) scored.push({ c, score, rank });
  });
  // Ties keep the SEC's order, which lists larger companies first.
  return scored.sort((a, b) => b.score - a.score || a.rank - b.rank).slice(0, MAX_CANDIDATES).map((s) => s.c);
}

/** An issuer name from OpenFIGI (often upper case, sometimes cut short) against the SEC's names. */
export function matchIssuer(rows: TickerRow[], issuer: string): Candidate[] {
  const want = nameTokens(issuer);
  if (!want.length) return [];
  const scored: { c: Candidate; score: number; rank: number }[] = [];
  byCompany(rows).forEach((c, rank) => {
    const words = nameTokens(c.name);
    if (!words.length) return;
    // A cut-short last word ("VUI" for "VUITTON") still counts as a prefix.
    const hit = want.filter((t, k) => words.includes(t) || (k === want.length - 1 && words.some((w) => w.startsWith(t))));
    const share = hit.length / Math.min(want.length, words.length);
    // A long word in common, or the whole name word for word ("SAP SE" is just "sap").
    const distinctive = hit.some((t) => t.length >= 4) || (hit.length === want.length && want.join(" ") === words.join(" "));
    if (share >= 0.66 && distinctive) scored.push({ c, score: share + hit.length / 100, rank });
  });
  return scored.sort((a, b) => b.score - a.score || a.rank - b.rank).slice(0, MAX_CANDIDATES).map((s) => s.c);
}

type FigiRow = { name?: string; ticker?: string; exchCode?: string };

async function issuerOfIsin(fetcher: Fetch, isin: string): Promise<{ name: string | null; usTicker: string | null }> {
  let res: Response;
  try {
    res = await fetcher(OPENFIGI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([{ idType: "ID_ISIN", idValue: isin }]),
    });
  } catch (e) {
    throw new LookupError("OpenFIGI unreachable: " + String((e as Error)?.message ?? e).slice(0, 120), 502);
  }
  if (res.status === 429) throw new LookupError("the ISIN service is busy: try again in a minute", 503);
  if (!res.ok) throw new LookupError(`OpenFIGI answered ${res.status}`, 502);
  const body = await res.json().catch(() => null) as { data?: FigiRow[]; warning?: string }[] | null;
  const data = body?.[0]?.data ?? [];
  const name = data.find((d) => d.name)?.name ?? null;
  const us = data.find((d) => d.exchCode === "US" && d.ticker);
  return { name, usTicker: us?.ticker ?? null };
}

export async function lookup(fetcher: Fetch, userAgent: string, raw: string): Promise<LookupResult> {
  const query = raw.trim().slice(0, 80);
  if (query.length < 2) throw new LookupError("type at least two characters", 400);
  let rows: TickerRow[];
  try {
    rows = await tickerList(fetcher, userAgent);
  } catch (e) {
    throw e instanceof EdgarError ? new LookupError(e.message, e.status) : e;
  }
  if (!isIsin(query)) return { query, kind: "name", issuer: null, candidates: searchByName(rows, query), confident: false };

  const isin = query.toUpperCase();
  const { name, usTicker } = await issuerOfIsin(fetcher, isin);
  const direct = usTicker ? byCompany(rows).filter((c) => c.ticker === usTicker || c.also.includes(usTicker)) : [];
  const byName = name ? matchIssuer(rows, name) : [];
  const candidates = [...direct, ...byName.filter((c) => !direct.some((d) => d.cik === c.cik))].slice(0, MAX_CANDIDATES);
  const same = (a: string, b: string) => nameTokens(a).join(" ") === nameTokens(b).join(" ");
  const confident = direct.length > 0 || (byName.length === 1 && !!name && same(name, byName[0].name));
  return { query: isin, kind: "isin", issuer: name, candidates, confident };
}
