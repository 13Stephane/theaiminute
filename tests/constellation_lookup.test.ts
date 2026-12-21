// Finding an SEC filer by company name or ISIN: the matching rules, the
// OpenFIGI call, the /lookup route's gates and logging, and the page's wording.

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { handle, LIMITS } from "../supabase/functions/constellation/handler.ts";
import { isIsin, lookup, LookupError, matchIssuer, searchByName } from "../supabase/functions/constellation/lookup.ts";
import { tickerList } from "../supabase/functions/constellation/edgar.ts";
import { MemConstellation } from "./constellation_memdb.ts";
import * as C from "../constellation/lib.js";

const ORIGIN = "https://www.theaiminute.blog";
const DEVICE = "device-abc12345";
const UA = "TheAIMinute Constellation admin@example.com";

// A slice of the SEC's company_tickers.json, in its order (larger companies first).
const TICKERS = {
  "0": { cik_str: 1018724, ticker: "AMZN", title: "AMAZON COM INC" },
  "1": { cik_str: 1100000, ticker: "SAP", title: "SAP SE" },
  "2": { cik_str: 353278, ticker: "NVO", title: "NOVO NORDISK A S" },
  "3": { cik_str: 1668717, ticker: "BUD", title: "Anheuser-Busch InBev SA/NV" },
  "4": { cik_str: 1306965, ticker: "SHEL", title: "Shell plc" },
  "5": { cik_str: 1668717, ticker: "BUDFF", title: "Anheuser-Busch InBev SA/NV" },
  "6": { cik_str: 1610466, ticker: "SHLX", title: "Shell Midstream Partners, L.P." },
  "7": { cik_str: 1500000, ticker: "NES", title: "Nestlé Example Corp" },
};

type Figi = { name?: string; ticker?: string; exchCode?: string }[];
const FIGI: Record<string, Figi> = {
  BE0974293251: [{ name: "ANHEUSER-BUSCH INBEV SA/NV", ticker: "ABI", exchCode: "BB" }, { name: "ANHEUSER-BUSCH INBEV SA/NV", ticker: "BUDFF", exchCode: "US" }],
  DE0007164600: [{ name: "SAP SE", ticker: "SAP", exchCode: "GR" }, { name: "SAP SE", ticker: "SAPGF", exchCode: "US" }],
  FR0000121014: [{ name: "LVMH MOET HENNESSY LOUIS VUI", ticker: "MC", exchCode: "FP" }, { name: "LVMH MOET HENNESSY LOUIS VUI", ticker: "LVMHF", exchCode: "US" }],
  GB00BP6MXD84: [{ name: "SHELL PLC", ticker: "SHEL", exchCode: "LN" }, { name: "SHELL PLC", ticker: "RYDAF", exchCode: "US" }],
};

function fake(o: { figiStatus?: number } = {}) {
  const seen: { url: string; ua: string | null; body?: string }[] = [];
  const fetch = (url: string, init?: RequestInit) => {
    seen.push({ url, ua: new Headers(init?.headers).get("user-agent"), body: init?.body as string | undefined });
    if (url.endsWith("company_tickers.json")) return Promise.resolve(Response.json(TICKERS));
    if (url.startsWith("https://api.openfigi.com/")) {
      if (o.figiStatus) return Promise.resolve(new Response("", { status: o.figiStatus }));
      const isin = JSON.parse(init!.body as string)[0].idValue as string;
      const data = FIGI[isin];
      return Promise.resolve(Response.json([data ? { data } : { warning: "No identifier found." }]));
    }
    return Promise.resolve(new Response("", { status: 404 }));
  };
  return { fetch, seen };
}

const rows = async () => tickerList(fake().fetch, UA);

Deno.test("isin: the check digit is verified, on the server and on the page", () => {
  for (const f of [isIsin, C.isIsin]) {
    assert(f("BE0974293251"));
    assert(f(" be0974293251 "));
    assert(f("US0231351067")); // Amazon
    assert(!f("BE0974293252"));
    assert(!f("BE097429325"));
    assert(!f("AMZN"));
  }
});

Deno.test("name search: words start words of the name, legal forms ignored, one entry per filer", async () => {
  const r = await rows();
  const inbev = searchByName(r, "InBev");
  assertEquals(inbev.map((c) => [c.ticker, c.also]), [["BUD", ["BUDFF"]]]);
  assertEquals(searchByName(r, "anheuser busch")[0].ticker, "BUD");
  assertEquals(searchByName(r, "Novo Nordisk A/S")[0].ticker, "NVO");
  assertEquals(searchByName(r, "nestle")[0].ticker, "NES");                 // accents folded
  assertEquals(searchByName(r, "shell").map((c) => c.ticker), ["SHEL", "SHLX"]);
  assertEquals(searchByName(r, "BUDFF")[0].ticker, "BUD");                   // an exact second ticker finds its filer
  assertEquals(searchByName(r, "SA"), []);                                   // a legal form alone matches nothing
  assertEquals(searchByName(r, "zzzz"), []);
});

Deno.test("issuer names from OpenFIGI: upper case and cut short still match; a non-filer matches nothing", async () => {
  const r = await rows();
  assertEquals(matchIssuer(r, "ANHEUSER-BUSCH INBEV SA/NV").map((c) => c.ticker), ["BUD"]);
  assertEquals(matchIssuer(r, "NOVO NORDISK A/S-B").map((c) => c.ticker), ["NVO"]);
  assertEquals(matchIssuer(r, "LVMH MOET HENNESSY LOUIS VUI"), []);
  assertEquals(matchIssuer(r, "SHELL PLC").map((c) => c.ticker), ["SHEL", "SHLX"]);
});

Deno.test("lookup by ISIN: AB InBev's US listing is an SEC ticker, so it opens BUD without asking", async () => {
  const f = fake();
  const res = await lookup(f.fetch, UA, "be0974293251");
  assertEquals([res.kind, res.query, res.issuer, res.confident], ["isin", "BE0974293251", "ANHEUSER-BUSCH INBEV SA/NV", true]);
  assertEquals(res.candidates.map((c) => c.ticker), ["BUD"]);
  const figi = f.seen.find((s) => s.url.startsWith("https://api.openfigi.com/"))!;
  assertEquals(JSON.parse(figi.body!), [{ idType: "ID_ISIN", idValue: "BE0974293251" }]);
  assertEquals(figi.ua, null); // OpenFIGI gets no contact details
});

Deno.test("lookup by ISIN: SAP matches by name word for word; Shell is ambiguous; LVMH is not an SEC filer", async () => {
  const f = fake();
  const sap = await lookup(f.fetch, UA, "DE0007164600");
  assertEquals([sap.candidates.map((c) => c.ticker), sap.confident], [["SAP"], true]);
  const shell = await lookup(f.fetch, UA, "GB00BP6MXD84");
  assertEquals([shell.candidates.map((c) => c.ticker), shell.confident], [["SHEL", "SHLX"], false]);
  const lvmh = await lookup(f.fetch, UA, "FR0000121014");
  assertEquals([lvmh.candidates, lvmh.issuer, lvmh.confident], [[], "LVMH MOET HENNESSY LOUIS VUI", false]);
  const none = await lookup(f.fetch, UA, "US0231351067");
  assertEquals([none.candidates, none.issuer], [[], null]);
});

Deno.test("lookup: OpenFIGI busy or down is a clear error, never a wrong match", async () => {
  await assertRejects(() => lookup(fake({ figiStatus: 429 }).fetch, UA, "BE0974293251"), LookupError, "busy");
  await assertRejects(() => lookup(fake({ figiStatus: 500 }).fetch, UA, "BE0974293251"), LookupError, "500");
  await assertRejects(() => lookup(fake().fetch, UA, "a"), LookupError, "two characters");
});

Deno.test("the SEC ticker list is fetched once per instance and shared with ticker resolution", async () => {
  const f = fake();
  await lookup(f.fetch, UA, "InBev");
  await lookup(f.fetch, UA, "Shell");
  assertEquals(f.seen.filter((s) => s.url.endsWith("company_tickers.json")).length, 1);
});

function setup(o: { figiStatus?: number } = {}) {
  const db = new MemConstellation();
  const sec = fake(o);
  const deps = { store: db.store(), streamModel: (() => { throw new Error("no model here"); }) as never, fetch: sec.fetch, secUserAgent: UA, dev: false };
  const get = (q: string, h: Record<string, string> = {}) =>
    handle(new Request("https://x.supabase.co/functions/v1/constellation/lookup?q=" + encodeURIComponent(q), { headers: { origin: ORIGIN, "x-device-id": DEVICE, ...h } }), deps);
  return { db, sec, get };
}

Deno.test("route: /lookup answers with filers and logs the kind and count, never the query", async () => {
  const { db, get } = setup();
  const res = await get("InBev");
  assertEquals(res.status, 200);
  const b = await res.json();
  assertEquals([b.kind, b.candidates[0].ticker], ["name", "BUD"]);
  assertEquals(db.rows.map((r) => [r.kind, r.status, r.cost_usd, r.ticker]), [["lookup", 200, 0, null]]);
  assertEquals(db.rows[0].inputs, { kind: "name", found: 1 });
  assert(!JSON.stringify(db.rows).includes("InBev"));
});

Deno.test("route: /lookup gates: origin, device, query length, rate; OpenFIGI failure is logged", async () => {
  let t = setup();
  assertEquals((await t.get("InBev", { origin: "https://evil.example" })).status, 403);
  assertEquals((await t.get("InBev", { "x-device-id": "x" })).status, 400);
  const short = await t.get("a");
  assertEquals([short.status, (await short.json()).reason], [400, "lookup query"]);
  assertEquals(t.db.rows.map((r) => [r.kind, r.status, r.reason]), [["lookup", 403, "origin"], ["lookup", 400, "device"]]);

  t = setup();
  for (let k = 0; k < LIMITS.lookup.limit; k++) assertEquals((await t.get("Shell")).status, 200);
  const over = await t.get("Shell");
  assertEquals([over.status, (await over.json()).reason], [429, "rate"]);

  t = setup({ figiStatus: 429 });
  const busy = await t.get("BE0974293251");
  assertEquals([busy.status, (await busy.json()).reason], [503, "lookup"]);
  assertEquals(t.db.rows.at(-1)!.status, 503);
});

Deno.test("page: what the box holds, and the line above the matches", () => {
  assertEquals(["BUD", "brk-b", "BE0974293251", "InBev", "Novo Nordisk", "AB InBev"].map(C.queryKind),
    ["ticker", "ticker", "isin", "ticker", "name", "name"]);
  const bud = { ticker: "BUD", name: "Anheuser-Busch InBev SA/NV", cik: "1", also: ["BUDFF"] };
  assertEquals(C.lookupSummary({ query: "BE0974293251", kind: "isin", issuer: "ANHEUSER-BUSCH INBEV SA/NV", candidates: [bud], confident: true }),
    "BE0974293251 is Anheuser-Busch InBev SA/NV. At the SEC it files as BUD.");
  assertEquals(C.lookupSummary({ query: "FR0000121014", kind: "isin", issuer: "LVMH MOET HENNESSY LOUIS VUI", candidates: [], confident: false }),
    "FR0000121014 is LVMH MOET HENNESSY LOUIS VUI, which does not file with the SEC. The console reads SEC filings only, so companies that do not file with the SEC are not covered yet.");
  assertEquals(C.lookupSummary({ query: "InBev", kind: "name", issuer: null, candidates: [bud], confident: false }, true),
    "The SEC has no ticker INBEV. One SEC filer matches “InBev”.");
  assert(C.lookupSummary({ query: "ABI", kind: "name", issuer: null, candidates: [], confident: false }, true).includes("try its ISIN or its company name"));
  assertEquals(C.refusalMessage(400, "lookup query"), "Type a ticker, a company name or an ISIN.");
});
