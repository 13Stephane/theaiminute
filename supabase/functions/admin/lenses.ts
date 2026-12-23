// Constellation lenses in the control room: draft from the filings, edit, approve.
//
// POST /admin {action: "lens_list", ticker?}            -> {lenses: [...]}        newest first, without content
// POST /admin {action: "lens_get", id}                  -> {lens}
// POST /admin {action: "lens_draft", ticker, peers?}    -> {lens: {id, status: "drafting"}}; the draft runs on
// POST /admin {action: "lens_import", ticker, peers?, content, author?} -> {lens}  a read written outside the
//                                                        tool (by hand, or in a Claude Code session): no model
//                                                        call; the filings are read for free to check its quotes
// POST /admin {action: "lens_save", id, content}        -> {lens}   a successor version; the ancestor is untouched
// POST /admin {action: "lens_approve", id}              -> {lens}   refused while the gate lists errors
//
// A draft costs money, so it is refused when this month's Constellation spend plus
// DRAFT_ALLOWANCE_USD would pass the monthly cap. Its cost is logged to
// constellation_usage as kind "draft", so the cap and the card count it.

import { companyFacts, type Fetch, resolveCik, userAgentOk } from "../constellation/edgar.ts";
import { derive, gate, type Lenses, LENS_SCHEMA_VERSION, quotes, unverifiedQuotes } from "../constellation/lenses.ts";
import { priceCall, RATE_CARD } from "../constellation/pricing.ts";
import { type DraftModel, draftLenses, readFilings, ReaderError, sourcesOf } from "../constellation/reader.ts";
import { buildSnapshot, type Snapshot } from "../constellation/snapshot.ts";

export const DRAFT_ALLOWANCE_USD = 1.5;
export const DRAFT_TIMEOUT_MINUTES = 10;
const TICKER_RE = /^[A-Z][A-Z0-9.-]{0,9}$/;

export type LensRow = {
  id: number; ticker: string; version: number; status: string; schema: string;
  content: Lenses | null; derived: unknown; gate: { errors: string[]; warnings: string[]; unverified_quotes?: string[] };
  sources: unknown; peers: string[]; model: string | null; cost_usd: number; error: string | null;
  based_on: number | null; created_at: string; created_by: string | null; approved_at: string | null; approved_by: string | null;
};

export type LensDb = {
  list(ticker: string | null, n: number): Promise<Omit<LensRow, "content" | "derived" | "sources">[]>;
  get(id: number): Promise<LensRow | null>;
  maxVersion(ticker: string): Promise<number>;
  insert(row: Partial<LensRow>): Promise<number>;
  update(id: number, patch: Partial<LensRow>): Promise<void>;
  approve(id: number, by: string): Promise<void>;
  monthSpend(since: string): Promise<number>;
  cap(): Promise<number>;
  logUsage(row: Record<string, unknown>): Promise<void>;
  cachedSnapshot(ticker: string): Promise<Snapshot | null>;
};

export type LensDeps = {
  db: LensDb;
  fetch: Fetch;
  secUserAgent: string;
  draftModel?: DraftModel;
  waitUntil?: (p: Promise<unknown>) => void;
  now: Date;
};

export class LensInputError extends Error {
  constructor(message: string, readonly status = 400, readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
}

const idOf = (v: unknown) => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1) throw new LensInputError("id must be a positive integer");
  return v;
};
const tickerOf = (v: unknown) => {
  const t = typeof v === "string" ? v.trim().toUpperCase() : "";
  if (!TICKER_RE.test(t)) throw new LensInputError("ticker: letters, digits, dot or hyphen");
  return t;
};
const peersOf = (v: unknown, self: string) => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 8) throw new LensInputError("peers: at most eight tickers");
  return [...new Set(v.map(tickerOf))].filter((t) => t !== self);
};
const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();

/** A drafting row that outlived the function's wall clock reads as failed. */
function shown<T extends { status: string; created_at: string }>(r: T, now: Date): T & { timed_out?: boolean } {
  if (r.status === "drafting" && now.getTime() - Date.parse(r.created_at) > DRAFT_TIMEOUT_MINUTES * 60_000) {
    return { ...r, status: "failed", timed_out: true };
  }
  return r;
}

// The page marks a citation unverified when a warning carries the start of its quote.
const snip = (q: string) => `"${q.slice(0, 80)}${q.length > 80 ? "…" : ""}"`;

/** Quotes in `next` that were unverified in `base`, or are new since: a hand edit is not checked against the filing. */
function carriedWarnings(base: LensRow, next: Lenses): { warnings: string[]; unverified: string[] } {
  const was = new Set(base.content ? quotes(base.content).map((q) => q.cite.quote) : []);
  const bad = new Set(base.gate.unverified_quotes ?? []);
  const warnings: string[] = [], unverified: string[] = [];
  for (const { path, cite } of quotes(next)) {
    if (bad.has(cite.quote)) { warnings.push(`${path}: the quote is not in the filing as read (${snip(cite.quote)})`); unverified.push(cite.quote); }
    else if (!was.has(cite.quote)) { warnings.push(`${path}: edited by hand, not checked against the filing (${snip(cite.quote)})`); unverified.push(cite.quote); }
  }
  return { warnings, unverified };
}

function checked(content: Lenses, unverifiedWarnings: string[], unverified: string[]) {
  const g = gate(content, unverifiedWarnings);
  let derived: unknown = null;
  try {
    derived = derive(content);
  } catch {
    g.errors.push("the record's shape is broken: the synthesis cannot be computed");
  }
  return { gate: { ...g, unverified_quotes: unverified }, derived };
}

export async function lensAction(body: Record<string, unknown>, deps: LensDeps, email: string) {
  const { db, now } = deps;
  switch (body.action) {
    case "lens_list": {
      const t = body.ticker === undefined || body.ticker === "" ? null : tickerOf(body.ticker);
      return { lenses: (await db.list(t, 50)).map((r) => shown(r, now)) };
    }
    case "lens_get": {
      const r = await db.get(idOf(body.id));
      if (!r) throw new LensInputError("no such lens record", 404);
      return { lens: shown(r, now) };
    }
    case "lens_draft": {
      if (!deps.draftModel) throw new LensInputError("drafting is not configured: no model", 501);
      if (!userAgentOk(deps.secUserAgent)) throw new LensInputError("SEC_USER_AGENT must name the site and give a contact email", 500);
      const ticker = tickerOf(body.ticker), peers = peersOf(body.peers, ticker);
      const [spend, cap] = await Promise.all([db.monthSpend(monthStart(now)), db.cap()]);
      if (spend + DRAFT_ALLOWANCE_USD > cap) {
        throw new LensInputError(
          `a draft can cost up to $${DRAFT_ALLOWANCE_USD.toFixed(2)}; this month's spend is $${spend.toFixed(2)} of a $${cap.toFixed(2)} cap. Raise the cap first.`,
          409, { reason: "cap" },
        );
      }
      const version = (await db.maxVersion(ticker)) + 1;
      const id = await db.insert({ ticker, version, status: "drafting", schema: LENS_SCHEMA_VERSION, peers, created_by: email });
      const job = runDraft(deps, id, ticker, peers);
      if (deps.waitUntil) deps.waitUntil(job); else await job;
      return { lens: { id, ticker, version, status: deps.waitUntil ? "drafting" : (await db.get(id))?.status } };
    }
    case "lens_import": {
      if (!userAgentOk(deps.secUserAgent)) throw new LensInputError("SEC_USER_AGENT must name the site and give a contact email", 500);
      const ticker = tickerOf(body.ticker), peers = peersOf(body.peers, ticker);
      const content = body.content;
      if (!content || typeof content !== "object" || Array.isArray(content)) throw new LensInputError("content must be the lens record");
      const author = typeof body.author === "string" && body.author.trim() ? body.author.trim().slice(0, 80) : "imported";
      let reading;
      try {
        const snapshot = (await db.cachedSnapshot(ticker)) ?? await (async () => {
          const { cik } = await resolveCik(deps.fetch, deps.secUserAgent, ticker);
          return buildSnapshot(await companyFacts(deps.fetch, deps.secUserAgent, cik), ticker, 5, deps.now);
        })();
        reading = await readFilings(deps.fetch, deps.secUserAgent, snapshot.cik);
      } catch (e) {
        throw new LensInputError(`could not read ${ticker}'s filings to check the quotes: ${String((e as Error)?.message ?? e).slice(0, 200)}`, 502);
      }
      const c = content as Lenses;
      let unverified: string[] = [], bad: string[] = [];
      try {
        unverified = unverifiedQuotes(c, { annual: reading.annualText, proxy: reading.proxyText });
        bad = quotes(c).filter((q) => unverified.some((w) => w.startsWith(q.path + ":"))).map((q) => q.cite.quote);
      } catch { /* a broken shape: the gate reports it below */ }
      const { gate: g, derived } = checked(c, unverified, bad);
      const version = (await db.maxVersion(ticker)) + 1;
      const id = await db.insert({
        ticker, version, status: "draft", schema: LENS_SCHEMA_VERSION, content: c, derived, gate: g,
        sources: sourcesOf(reading), peers, model: author, cost_usd: 0, created_by: email,
      });
      return { lens: await db.get(id) };
    }
    case "lens_save": {
      const base = await db.get(idOf(body.id));
      if (!base) throw new LensInputError("no such lens record", 404);
      if (!base.content) throw new LensInputError("this version has nothing to edit");
      const content = body.content;
      if (!content || typeof content !== "object" || Array.isArray(content)) throw new LensInputError("content must be the lens record");
      const carried = carriedWarnings(base, content as Lenses);
      const { gate: g, derived } = checked(content as Lenses, carried.warnings, carried.unverified);
      const version = (await db.maxVersion(base.ticker)) + 1;
      const id = await db.insert({
        ticker: base.ticker, version, status: "draft", schema: base.schema, content: content as Lenses, derived, gate: g,
        sources: base.sources, peers: base.peers, model: null, based_on: base.id, created_by: email,
      });
      return { lens: await db.get(id) };
    }
    case "lens_approve": {
      const r = await db.get(idOf(body.id));
      if (!r) throw new LensInputError("no such lens record", 404);
      if (r.status !== "draft") throw new LensInputError(`only a draft can be approved; this version is ${r.status}`, 409);
      if (r.gate.errors.length) throw new LensInputError("the gate lists errors: fix them in a new version first", 409, { errors: r.gate.errors });
      await db.approve(r.id, email);
      return { lens: await db.get(r.id) };
    }
  }
  throw new LensInputError("unknown action");
}

async function runDraft(deps: LensDeps, id: number, ticker: string, peers: string[]) {
  const { db } = deps;
  const t0 = Date.now();
  let costUsd = 0, model: string | null = null, tokens = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  try {
    const snapshot = (await db.cachedSnapshot(ticker)) ?? await (async () => {
      const { cik } = await resolveCik(deps.fetch, deps.secUserAgent, ticker);
      return buildSnapshot(await companyFacts(deps.fetch, deps.secUserAgent, cik), ticker, 5, deps.now);
    })();
    const reading = await readFilings(deps.fetch, deps.secUserAgent, snapshot.cik);
    const { content, final } = await draftLenses(deps.draftModel!, snapshot, peers, reading);
    const priced = priceCall(final);
    costUsd = priced.costUsd; model = final.model; tokens = priced.tokens;
    const unverified = unverifiedQuotes(content, { annual: reading.annualText, proxy: reading.proxyText });
    const thin = reading.sections.filter((s) => s.chars < 10_000)
      .map((s) => `sources: "${s.label}" is short (${s.chars} characters): the filing may refer to another document for it`);
    const bad = quotes(content).filter((q) => unverified.some((w) => w.startsWith(q.path + ":"))).map((q) => q.cite.quote);
    const { gate: g, derived } = checked(content, [...thin, ...unverified], bad);
    await db.update(id, { status: "draft", content, derived, gate: g, sources: sourcesOf(reading), model, cost_usd: costUsd });
    await db.logUsage(usageRow(ticker, 200, null, model, tokens, costUsd, Date.now() - t0, { lens_id: id, errors: g.errors.length, warnings: g.warnings.length }));
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 300);
    const status = e instanceof ReaderError ? e.status : 500;
    try {
      await db.update(id, { status: "failed", error: msg, model, cost_usd: costUsd });
      await db.logUsage(usageRow(ticker, status, msg, model, tokens, costUsd, Date.now() - t0, { lens_id: id }));
    } catch (e2) {
      console.error("constellation lens draft: could not record the failure", e2);
    }
  }
}

function usageRow(ticker: string, status: number, reason: string | null, model: string | null,
  t: { input: number; cacheWrite: number; cacheRead: number; output: number }, cost: number, latency: number, inputs: unknown) {
  return {
    kind: "draft", ticker, device: null, status, reason, model,
    input_tokens: t.input, cache_write_tokens: t.cacheWrite, cache_read_tokens: t.cacheRead, output_tokens: t.output,
    cost_usd: cost, latency_ms: latency, rate_card: RATE_CARD, inputs,
  };
}
