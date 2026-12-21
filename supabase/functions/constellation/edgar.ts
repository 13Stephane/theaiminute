// SEC EDGAR: ticker to CIK, then the company's XBRL facts. Free and keyless,
// but the SEC asks every client to send a User-Agent naming who it is and a
// contact address, and to stay under 10 requests a second. One fresh ticker
// costs two requests (one when the ticker list is already held); snapshots
// are then cached for a day.

import type { CompanyFacts } from "./snapshot.ts";

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export class EdgarError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";
export const factsUrl = (cik: string) => `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`;

// www.sec.gov answers 403 to a User-Agent without a contact address.
export const userAgentOk = (ua: string) => /\S+@\S+\.\S+/.test(ua);

// The SEC writes class shares with a hyphen (BRK-B); readers often type a dot.
export const secTicker = (t: string) => t.trim().toUpperCase().replace(/\./g, "-");

async function get(fetcher: Fetch, url: string, userAgent: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetcher(url, { headers: { "User-Agent": userAgent, "Accept": "application/json" } });
  } catch (e) {
    throw new EdgarError("SEC unreachable: " + String((e as Error)?.message ?? e).slice(0, 120), 502);
  }
  if (res.status === 404) throw new EdgarError("not found at the SEC", 404);
  if (res.status === 403) throw new EdgarError("the SEC refused the request: SEC_USER_AGENT must name the site and give a contact email", 502);
  if (!res.ok) throw new EdgarError(`SEC answered ${res.status}`, 502);
  try {
    return await res.json();
  } catch {
    throw new EdgarError("SEC sent something that is not JSON", 502);
  }
}

export type TickerRow = { cik: string; ticker: string; name: string };

// The SEC's ticker list changes daily at most; an instance keeps it for six
// hours, per fetcher so tests with their own fake SEC never share a copy.
const LIST_TTL_MS = 6 * 3_600_000;
const lists = new WeakMap<Fetch, { at: number; rows: TickerRow[] }>();

export async function tickerList(fetcher: Fetch, userAgent: string, now = Date.now()): Promise<TickerRow[]> {
  const hit = lists.get(fetcher);
  if (hit && now - hit.at < LIST_TTL_MS) return hit.rows;
  const map = await get(fetcher, TICKERS_URL, userAgent) as Record<string, { cik_str: number; ticker: string; title: string }>;
  const rows = Object.values(map).filter((r) => r?.ticker).map((r) => ({
    cik: String(r.cik_str).padStart(10, "0"), ticker: r.ticker.toUpperCase(), name: r.title,
  }));
  lists.set(fetcher, { at: now, rows });
  return rows;
}

export async function resolveCik(fetcher: Fetch, userAgent: string, ticker: string): Promise<{ cik: string; name: string }> {
  const want = secTicker(ticker);
  const row = (await tickerList(fetcher, userAgent)).find((r) => r.ticker === want);
  if (row) return { cik: row.cik, name: row.name };
  throw new EdgarError(`no SEC filer with ticker ${want}`, 404);
}

export async function companyFacts(fetcher: Fetch, userAgent: string, cik: string): Promise<CompanyFacts> {
  const facts = await get(fetcher, factsUrl(cik), userAgent) as CompanyFacts;
  if (!facts?.facts?.["us-gaap"] && !facts?.facts?.["ifrs-full"]) throw new EdgarError("no US GAAP or IFRS facts filed", 422);
  return facts;
}
