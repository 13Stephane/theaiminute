// The request handler for `constellation`, independent of Supabase, the SEC and
// Anthropic so the tests can run it with an in-memory store, a saved filing and
// a fake model.
//
// GET  /constellation/status            {live, reason}: whether Ask is open
// GET  /constellation/filings/:ticker   {snapshot, cached} + X-Device-Id
// GET  /constellation/lookup?q=…        {query, kind, issuer, candidates} + X-Device-Id:
//                                       SEC filers by company name or ISIN
// GET  /constellation/lenses/:ticker     {lenses}: the newest lens record that passes the gate, approved or not, or null
// GET  /constellation/ratings?tickers=A,B {ratings}: staff and customer ratings the curator entered
// GET  /constellation/analyst?ticker=A    {views}: analyst views the curator entered
// POST /constellation/ask               {ticker, question, history} + X-Device-Id
//                                       answers as server-sent events
//
// Ask's gate order: origin 403 · switch 423 · monthly cap 429 · device 400 ·
// inputs 400 · snapshot 409 · device rate 429. Only then the model.
// Every call that reaches the model is logged with its tokens and cost, and so
// is every refusal at a gate. Spend is kept apart from ai_usage and its budget.

import { corsHeaders, originAllowed } from "../_shared/cors.ts";
import { companyFacts, EdgarError, type Fetch, resolveCik, userAgentOk } from "./edgar.ts";
import { lookup, LookupError } from "./lookup.ts";
import { INSTRUCTIONS, renderPacket } from "./packet.ts";
import { type FinalUsage, priceCall, RATE_CARD } from "./pricing.ts";
import { buildSnapshot, SCHEMA, type Snapshot, SnapshotError } from "./snapshot.ts";

// The server fixes the model and its settings; nothing in a request changes them.
export const MODEL = "claude-opus-5-5";
export const EFFORT = "medium";
export const MAX_TOKENS = 4000;

export const LIMITS = {
  ask: { limit: 20, windowSeconds: 86_400 },      // questions per device per day
  filings: { limit: 30, windowSeconds: 3_600 },   // fresh SEC fetches per device per hour
  lookup: { limit: 60, windowSeconds: 3_600 },    // name and ISIN searches per device per hour
} as const;
export const SNAPSHOT_MAX_AGE_SECONDS = 86_400;
const MAX_BODY = 48 * 1024;
const MAX_QUESTION = 800, MAX_ANSWER = 6000, MAX_TURNS = 6;
const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const TICKER_RE = /^[A-Za-z][A-Za-z0-9.-]{0,9}$/;
export type PublicView = {
  source: string; rating: string; analysts: number | null; target_low: number | null; target_mean: number | null;
  target_high: number | null; price: number | null; currency: string; forecast: string; as_of: string; url: string; note: string;
};
export type PublicRating = {
  ticker: string; audience: "staff" | "customers"; source: string; rating: number; scale: number;
  culture: number | null; reviews: number | null; as_of: string; url: string; note: string;
};

export type Control = { enabled: boolean; monthly_cap_usd: number };

export type UsageRow = {
  kind: "filings" | "ask" | "lookup";
  ticker: string | null;
  device: string | null;
  status: number;            // 0 while in flight
  reason: string | null;
  model: string | null;
  input_tokens: number;
  cache_write_tokens: number;
  cache_read_tokens: number;
  output_tokens: number;
  cost_usd: number;
  latency_ms: number;
  rate_card: string | null;
  inputs: unknown;
};

export interface Store {
  control(): Promise<Control>;
  spendSince(since: string): Promise<number>;
  // Atomically: count this device's rows of this kind in the window (status 0
  // or 200); if under the limit, insert `row` and return its id, else null.
  reserve(device: string, kind: string, limit: number, windowSeconds: number, row: UsageRow): Promise<number | null>;
  finish(id: number, patch: Partial<UsageRow>): Promise<void>;
  log(row: UsageRow): Promise<void>;
  cachedSnapshot(ticker: string, schema: string, maxAgeSeconds: number): Promise<Snapshot | null>;
  saveSnapshot(s: Snapshot): Promise<void>;
  // The lens record readers see for a ticker (see pickRead).
  publishedLenses?(ticker: string): Promise<PublishedLenses | null>;
  ratings?(tickers: string[]): Promise<PublicRating[]>;
  analyst?(ticker: string): Promise<PublicView[]>;
}

// Approval is not required: readers get the newest version whose gate has no
// errors. One that nobody approved carries approved_at null, and the page says so.
// Readers see the warnings (unverified quotes, coverage gaps), not the errors.
export type LensRow = Omit<PublishedLenses, "gate"> & { status: string; gate: { errors?: string[]; warnings?: string[] } | null };
export function pickRead(rows: LensRow[]): PublishedLenses | null {
  const r = rows.filter((x) => (x.status === "draft" || x.status === "approved") && x.content && x.gate?.errors?.length === 0)
    .sort((a, b) => b.version - a.version)[0];
  if (!r) return null;
  return {
    ticker: r.ticker, version: r.version, schema: r.schema, content: r.content, derived: r.derived,
    gate: { warnings: r.gate!.warnings ?? [] }, sources: r.sources, peers: r.peers, model: r.model,
    created_at: r.created_at, approved_at: r.status === "approved" ? r.approved_at : null,
  };
}

export type PublishedLenses = {
  ticker: string; version: number; schema: string; content: unknown; derived: unknown;
  gate: { warnings: string[] }; sources: unknown; peers: string[]; model: string | null;
  created_at: string; approved_at: string | null;
};

export type ModelEvent =
  | { type: "text"; text: string }
  | { type: "fallback"; from: string; to: string; category: string | null }
  | { type: "final"; final: FinalUsage };

export type StreamModel = (req: {
  model: string;
  maxTokens: number;
  effort: string;
  instructions: string;
  packet: string;                    // cached: the prefix every follow-up shares
  messages: { role: "user" | "assistant"; content: string }[];
}) => AsyncIterable<ModelEvent>;

export type Deps = {
  store: Store;
  streamModel: StreamModel;
  fetch: Fetch;
  secUserAgent: string;
  dev: boolean;
  now?: () => Date;
  waitUntil?: (p: Promise<unknown>) => void;
};

export const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();

export function liveState(c: Control, spend: number): { live: boolean; reason: string } {
  if (!c.enabled) return { live: false, reason: "off" };
  if (spend >= Number(c.monthly_cap_usd)) return { live: false, reason: "cap" };
  return { live: true, reason: "on" };
}

class InputError extends Error {}

type AskInputs = { ticker: string; question: string; history: { q: string; a: string }[] };

function text(v: unknown, name: string, max: number): string {
  if (typeof v !== "string") throw new InputError(`${name} must be text`);
  const s = v.trim();
  if (!s) throw new InputError(`${name} is empty`);
  if (s.length > max) throw new InputError(`${name} is over ${max} characters`);
  return s;
}

export function validateAsk(b: unknown): AskInputs {
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new InputError("body must be an object");
  const o = b as Record<string, unknown>;
  const ticker = text(o.ticker, "ticker", 10).toUpperCase();
  if (!TICKER_RE.test(ticker)) throw new InputError("ticker: letters, digits, dot or hyphen");
  const question = text(o.question, "question", MAX_QUESTION);
  const h = o.history ?? [];
  if (!Array.isArray(h) || h.length > MAX_TURNS) throw new InputError(`history: at most ${MAX_TURNS} earlier turns`);
  const history = h.map((t, k) => {
    if (!t || typeof t !== "object") throw new InputError(`history[${k}] must be {q, a}`);
    const r = t as Record<string, unknown>;
    return { q: text(r.q, `history[${k}].q`, MAX_QUESTION), a: text(r.a, `history[${k}].a`, MAX_ANSWER) };
  });
  return { ticker, question, history };
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const now = deps.now ?? (() => new Date());
  const origin = req.headers.get("origin");
  const cors = corsHeaders(origin, deps.dev, "GET, POST, OPTIONS");
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") {
    return new Response(null, { status: originAllowed(origin, deps.dev) ? 204 : 403, headers: cors });
  }

  const route = new URL(req.url).pathname.replace(/\/+$/, "").match(/\/constellation(?:\/(.*))?$/)?.[1] ?? "";

  if (req.method === "GET" && route === "status") {
    try {
      const c = await deps.store.control();
      return json(200, liveState(c, await deps.store.spendSince(monthStart(now()))));
    } catch {
      return json(200, { live: false, reason: "unavailable" });
    }
  }
  const filings = route.match(/^filings\/([^/]+)$/);
  if (req.method === "GET" && filings) return await handleFilings(req, decodeURIComponent(filings[1]), deps, json);
  if (req.method === "POST" && route === "ask") return await handleAsk(req, deps, json, cors, now);
  if (req.method === "GET" && route === "lookup") return await handleLookup(req, deps, json);
  const lens = route.match(/^lenses\/([^/]+)$/);
  if (req.method === "GET" && lens) {
    const t = decodeURIComponent(lens[1]).toUpperCase();
    if (!TICKER_RE.test(t)) return json(400, { error: "ticker: letters, digits, dot or hyphen" });
    if (!deps.store.publishedLenses) return json(200, { lenses: null });
    try {
      return json(200, { lenses: await deps.store.publishedLenses(t) });
    } catch (e) {
      console.error("constellation lenses:", e);
      return json(503, { error: "lenses unavailable" });
    }
  }
  if (req.method === "GET" && route === "ratings") {
    // the company and up to eight peers
    const tickers = [...new Set((new URL(req.url).searchParams.get("tickers") ?? "").toUpperCase().split(",").filter(Boolean))];
    if (!tickers.length || tickers.length > 9 || !tickers.every((t) => TICKER_RE.test(t))) return json(400, { error: "tickers: one to nine, comma separated" });
    if (!deps.store.ratings) return json(200, { ratings: [] });
    try {
      return json(200, { ratings: await deps.store.ratings(tickers) });
    } catch (e) {
      console.error("constellation ratings:", e);
      return json(503, { error: "ratings unavailable" });
    }
  }
  if (req.method === "GET" && route === "analyst") {
    const t = (new URL(req.url).searchParams.get("ticker") ?? "").toUpperCase();
    if (!TICKER_RE.test(t)) return json(400, { error: "ticker: one company" });
    if (!deps.store.analyst) return json(200, { views: [] });
    try {
      return json(200, { views: await deps.store.analyst(t) });
    } catch (e) {
      console.error("constellation analyst:", e);
      return json(503, { error: "analyst views unavailable" });
    }
  }
  if (route === "analyst" || route === "ratings" || route === "status" || route === "ask" || route === "lookup" || filings || lens) return json(405, { error: "method not allowed" });
  return json(404, { error: "no such route" });
}

const blankRow = (kind: UsageRow["kind"], ticker: string | null, device: string | null): UsageRow => ({
  kind, ticker, device, status: 0, reason: null, model: null,
  input_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0, cost_usd: 0,
  latency_ms: 0, rate_card: null, inputs: null,
});

async function handleFilings(
  req: Request, rawTicker: string, deps: Deps, json: (s: number, b: unknown) => Response,
): Promise<Response> {
  const t0 = Date.now();
  const origin = req.headers.get("origin");
  const deviceHdr = req.headers.get("x-device-id");
  const device = deviceHdr && DEVICE_RE.test(deviceHdr) ? deviceHdr : null;
  const ticker = rawTicker.trim().toUpperCase();
  const row = (status: number, reason: string | null) => ({
    ...blankRow("filings", TICKER_RE.test(ticker) ? ticker : null, device), status, reason, latency_ms: Date.now() - t0,
  });
  const reject = async (status: number, reason: string, error = reason) => {
    try { await deps.store.log(row(status, reason)); } catch { /* logging must not mask the answer */ }
    return json(status, { error, reason });
  };
  try {
    if (!originAllowed(origin, deps.dev)) return await reject(403, "origin");
    if (!TICKER_RE.test(ticker)) return json(400, { error: "ticker: letters, digits, dot or hyphen", reason: "ticker" });

    const cached = await deps.store.cachedSnapshot(ticker, SCHEMA, SNAPSHOT_MAX_AGE_SECONDS);
    if (cached) return json(200, { snapshot: cached, cached: true });

    if (!device) return await reject(400, "device");
    if (!userAgentOk(deps.secUserAgent)) {
      return await reject(500, "misconfigured", "SEC_USER_AGENT must name the site and give a contact email");
    }
    const { limit, windowSeconds } = LIMITS.filings;
    const id = await deps.store.reserve(device, "filings", limit, windowSeconds, row(0, null));
    if (id === null) return await reject(429, "rate");

    try {
      const { cik } = await resolveCik(deps.fetch, deps.secUserAgent, ticker);
      const facts = await companyFacts(deps.fetch, deps.secUserAgent, cik);
      const snapshot = buildSnapshot(facts, ticker, 5, (deps.now ?? (() => new Date()))());
      await deps.store.saveSnapshot(snapshot);
      await deps.store.finish(id, { status: 200, latency_ms: Date.now() - t0, inputs: { cik, measurable: snapshot.measurable } });
      return json(200, { snapshot, cached: false });
    } catch (e) {
      const status = e instanceof EdgarError ? e.status : e instanceof SnapshotError ? 422 : 502;
      const msg = String((e as Error)?.message ?? e).slice(0, 200);
      await deps.store.finish(id, { status, reason: msg, latency_ms: Date.now() - t0 });
      return json(status, { error: msg, reason: status === 404 ? "unknown ticker" : "filings" });
    }
  } catch (e) {
    console.error("constellation filings:", e);
    return json(503, { error: "unavailable", reason: "unavailable" });
  }
}

async function handleLookup(req: Request, deps: Deps, json: (s: number, b: unknown) => Response): Promise<Response> {
  const t0 = Date.now();
  const origin = req.headers.get("origin");
  const deviceHdr = req.headers.get("x-device-id");
  const device = deviceHdr && DEVICE_RE.test(deviceHdr) ? deviceHdr : null;
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  // The query itself is not logged, as questions are not: only its kind and the result count.
  const row = (status: number, reason: string | null) => ({ ...blankRow("lookup", null, device), status, reason, latency_ms: Date.now() - t0 });
  const reject = async (status: number, reason: string, error = reason) => {
    try { await deps.store.log(row(status, reason)); } catch { /* logging must not mask the answer */ }
    return json(status, { error, reason });
  };
  try {
    if (!originAllowed(origin, deps.dev)) return await reject(403, "origin");
    if (!device) return await reject(400, "device");
    if (q.length < 2 || q.length > 80) return json(400, { error: "type a company name or an ISIN", reason: "lookup query" });
    if (!userAgentOk(deps.secUserAgent)) {
      return await reject(500, "misconfigured", "SEC_USER_AGENT must name the site and give a contact email");
    }
    const { limit, windowSeconds } = LIMITS.lookup;
    const id = await deps.store.reserve(device, "lookup", limit, windowSeconds, row(0, null));
    if (id === null) return await reject(429, "rate");
    try {
      const result = await lookup(deps.fetch, deps.secUserAgent, q);
      await deps.store.finish(id, { status: 200, latency_ms: Date.now() - t0, inputs: { kind: result.kind, found: result.candidates.length } });
      return json(200, result);
    } catch (e) {
      const status = e instanceof LookupError || e instanceof EdgarError ? e.status : 502;
      const msg = String((e as Error)?.message ?? e).slice(0, 200);
      await deps.store.finish(id, { status, reason: msg, latency_ms: Date.now() - t0 });
      return json(status, { error: msg, reason: "lookup" });
    }
  } catch (e) {
    console.error("constellation lookup:", e);
    return json(503, { error: "unavailable", reason: "unavailable" });
  }
}

async function handleAsk(
  req: Request, deps: Deps, json: (s: number, b: unknown) => Response,
  cors: Record<string, string>, now: () => Date,
): Promise<Response> {
  const t0 = Date.now();
  const origin = req.headers.get("origin");
  const deviceHdr = req.headers.get("x-device-id");
  const device = deviceHdr && DEVICE_RE.test(deviceHdr) ? deviceHdr : null;

  let body: unknown = null;
  try {
    const raw = await req.text();
    if (raw.length <= MAX_BODY) body = JSON.parse(raw);
  } catch { /* stays null; rejected as inputs */ }
  const labelTicker = typeof (body as { ticker?: unknown })?.ticker === "string"
    && TICKER_RE.test(((body as { ticker: string }).ticker).trim()) ? (body as { ticker: string }).ticker.trim().toUpperCase() : null;
  const row = (status: number, reason: string | null): UsageRow => ({
    ...blankRow("ask", labelTicker, device), status, reason, latency_ms: Date.now() - t0,
  });
  const reject = async (status: number, reason: string, error = reason) => {
    try { await deps.store.log(row(status, reason)); } catch { /* logging must not mask the answer */ }
    return json(status, { error, reason });
  };

  let id!: number;
  let inputs!: AskInputs;
  let snapshot!: Snapshot;
  try {
    // 1. Origin
    if (!originAllowed(origin, deps.dev)) return await reject(403, "origin");
    // 2-3. Switch and monthly cap
    const c = await deps.store.control();
    const state = liveState(c, await deps.store.spendSince(monthStart(now())));
    if (!state.live) return await reject(state.reason === "off" ? 423 : 429, state.reason);
    // 4. Device
    if (!device) return await reject(400, "device");
    // 5. Inputs
    try {
      inputs = validateAsk(body);
    } catch (e) {
      return await reject(400, "inputs", e instanceof InputError ? e.message : "invalid inputs");
    }
    // 6. A snapshot that passed its gates, fetched in the last day
    const s = await deps.store.cachedSnapshot(inputs.ticker, SCHEMA, SNAPSHOT_MAX_AGE_SECONDS);
    if (!s) return await reject(409, "no snapshot", "fetch the filings for this ticker first");
    if (!s.measurable) return await reject(409, "gates", "a gate failed for this ticker, so there is nothing measured to ask about");
    snapshot = s;
    // 7. Device rate
    const { limit, windowSeconds } = LIMITS.ask;
    const reserved = await deps.store.reserve(device, "ask", limit, windowSeconds, {
      ...row(0, null), model: MODEL, inputs: { question_chars: inputs.question.length, turns: inputs.history.length },
    });
    if (reserved === null) return await reject(429, "rate");
    id = reserved;
  } catch (e) {
    console.error("constellation ask gate:", e);
    return json(503, { error: "unavailable", reason: "unavailable" });
  }

  // 8. The model, streamed. From here the answer is a stream of events:
  //    text {t} · fallback {from, to} · refusal {category} · done {...} · error {reason}
  const enc = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let open = true;
  const send = (event: string, data: unknown) => {
    if (!open) return;
    try {
      controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
    } catch {
      open = false; // the reader left; keep draining so the call is still logged
    }
  };
  const stream = new ReadableStream<Uint8Array>({
    start(c) { controller = c; },
    cancel() { open = false; },
  });

  const messages: { role: "user" | "assistant"; content: string }[] = [];
  for (const t of inputs.history) messages.push({ role: "user", content: t.q }, { role: "assistant", content: t.a });
  messages.push({ role: "user", content: inputs.question });

  const work = (async () => {
    send("meta", { ticker: inputs.ticker, model: MODEL, years: snapshot.years });
    let final: FinalUsage | null = null;
    try {
      for await (const ev of deps.streamModel({
        model: MODEL, maxTokens: MAX_TOKENS, effort: EFFORT,
        instructions: INSTRUCTIONS, packet: renderPacket(snapshot), messages,
      })) {
        if (ev.type === "text") send("text", { t: ev.text });
        else if (ev.type === "fallback") send("fallback", { from: ev.from, to: ev.to });
        else final = ev.final;
      }
      if (!final) throw new Error("stream ended without a final message");
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).slice(0, 200);
      try {
        await deps.store.finish(id, { status: 502, reason: "upstream: " + msg, latency_ms: Date.now() - t0, model: MODEL });
      } catch (le) { console.error("constellation log:", le); }
      send("error", { reason: "upstream" });
      if (open) { try { controller.close(); } catch { /* already closed */ } }
      return;
    }

    const priced = priceCall(final);
    const refused = final.stopReason === "refusal";
    const reason = refused ? "refused" + (final.stopCategory ? ": " + final.stopCategory : "")
      : final.stopReason === "max_tokens" ? "truncated"
      : priced.unpriced.length ? "priced at ceiling: " + priced.unpriced.join(", ")
      : final.model !== MODEL ? "served by " + final.model
      : null;
    try {
      await deps.store.finish(id, {
        status: refused ? 502 : 200, reason, model: final.model,
        input_tokens: priced.tokens.input, cache_write_tokens: priced.tokens.cacheWrite,
        cache_read_tokens: priced.tokens.cacheRead, output_tokens: priced.tokens.output,
        cost_usd: priced.costUsd, latency_ms: Date.now() - t0, rate_card: RATE_CARD,
      });
    } catch (le) { console.error("constellation log:", le); }
    if (refused) send("refusal", { category: final.stopCategory });
    send("done", {
      stop_reason: final.stopReason, model: final.model, cost_usd: priced.costUsd,
      usage: {
        input_tokens: priced.tokens.input, cache_write_tokens: priced.tokens.cacheWrite,
        cache_read_tokens: priced.tokens.cacheRead, output_tokens: priced.tokens.output,
      },
    });
    if (open) { try { controller.close(); } catch { /* already closed */ } }
  })();
  deps.waitUntil?.(work);

  return new Response(stream, {
    status: 200,
    headers: { ...cors, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
