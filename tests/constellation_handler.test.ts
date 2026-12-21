// The constellation function: every gate, the stream, and what each call is logged at.

import { assert, assertAlmostEquals, assertEquals } from "jsr:@std/assert@1";
import { handle, LIMITS, MODEL, type ModelEvent } from "../supabase/functions/constellation/handler.ts";
import { cacheSaving, priceCall, RATE_CARD } from "../supabase/functions/constellation/pricing.ts";
import { buildSnapshot, type CompanyFacts } from "../supabase/functions/constellation/snapshot.ts";
import { fakeSec, fakeStream, final, MemConstellation, readEvents } from "./constellation_memdb.ts";

const AMZN = JSON.parse(Deno.readTextFileSync(new URL("./fixtures/amzn_companyfacts.json", import.meta.url))) as CompanyFacts;
const ORIGIN = "https://www.theaiminute.blog";
const DEVICE = "device-abc12345";
const UA = "TheAIMinute Constellation admin@example.com";

const ANSWER: ModelEvent[] = [
  { type: "text", text: "Capital grew faster than profit " },
  { type: "text", text: "[M FY2025 ROIC]." },
  { type: "final", final: final() },
];

function setup(script: ModelEvent[] | ((n: number) => ModelEvent[]) = ANSWER, o: { ua?: string; sec?: ReturnType<typeof fakeSec> } = {}) {
  const db = new MemConstellation();
  const model = fakeStream(script);
  const sec = o.sec ?? fakeSec(AMZN);
  const pending: Promise<unknown>[] = [];
  const deps = {
    store: db.store(), streamModel: model.model, fetch: sec.fetch,
    secUserAgent: o.ua ?? UA, dev: false, waitUntil: (p: Promise<unknown>) => { pending.push(p); },
  };
  const get = (path: string, h: Record<string, string> = {}) =>
    handle(new Request("https://x.supabase.co/functions/v1/constellation" + path, { headers: { origin: ORIGIN, "x-device-id": DEVICE, ...h } }), deps);
  const ask = (body: unknown, h: Record<string, string> = {}) =>
    handle(new Request("https://x.supabase.co/functions/v1/constellation/ask", {
      method: "POST", headers: { origin: ORIGIN, "x-device-id": DEVICE, "content-type": "application/json", ...h }, body: JSON.stringify(body),
    }), deps);
  const seed = () => db.store().saveSnapshot(buildSnapshot(AMZN, "AMZN"));
  return { db, model, sec, get, ask, seed, settle: () => Promise.all(pending) };
}

// ── pricing ─────────────────────────────────────────────────────────────────

Deno.test("pricing: the mockup's sample rows at Opus 5.5 list rates", () => {
  const p = (u: { input: number; cacheWrite: number; cacheRead: number; output: number }) => priceCall(final({ usage: u })).costUsd;
  assertEquals(p({ input: 150, cacheWrite: 8000, cacheRead: 0, output: 600 }), 0.0526); // first question
  assertEquals(p({ input: 800, cacheWrite: 0, cacheRead: 8000, output: 600 }), 0.0168); // warm follow-up
  assertEquals(p({ input: 800, cacheWrite: 8000, cacheRead: 0, output: 600 }), 0.0552); // cache lapsed
  assertAlmostEquals(cacheSaving("claude-opus-5-5", { cacheWrite: 8000, cacheRead: 40000 }), (40000 * 3.8 - 8000 * 1) / 1e6, 1e-12);
});

Deno.test("pricing: a cyber refusal before output is free; the fallback bills at its own rates", () => {
  const p = priceCall(final({
    model: "claude-opus-4-8", handovers: ["cyber"],
    attempts: [
      { type: "message", model: "claude-opus-5-5", input: 9000, cacheWrite: 0, cacheRead: 0, output: 0 },
      { type: "fallback_message", model: "claude-opus-4-8", input: 9000, cacheWrite: 0, cacheRead: 0, output: 500 },
    ],
  }));
  assertEquals(p.costUsd, (9000 * 5 + 500 * 25) / 1e6);
  assertEquals(p.tokens.input, 18000);
  assertEquals(p.unpriced, []);
});

Deno.test("pricing: a bio refusal before output is billed; a final null-category refusal is not", () => {
  const bio = priceCall(final({
    model: "claude-opus-4-8", handovers: ["bio"],
    attempts: [
      { type: "message", model: "claude-opus-5-5", input: 1000, cacheWrite: 0, cacheRead: 0, output: 0 },
      { type: "fallback_message", model: "claude-opus-4-8", input: 1000, cacheWrite: 0, cacheRead: 0, output: 100 },
    ],
  }));
  assertEquals(bio.costUsd, (1000 * 4 + 1000 * 5 + 100 * 25) / 1e6);
  const none = priceCall(final({ stopReason: "refusal", stopCategory: null, usage: { input: 5000, cacheWrite: 0, cacheRead: 0, output: 0 } }));
  assertEquals(none.costUsd, 0);
  const midway = priceCall(final({ stopReason: "refusal", stopCategory: "cyber", usage: { input: 5000, cacheWrite: 0, cacheRead: 0, output: 40 } }));
  assertEquals(midway.costUsd, (5000 * 4 + 40 * 20) / 1e6);
});

Deno.test("pricing: a model missing from the rate card is priced at the ceiling and named", () => {
  const p = priceCall(final({ model: "claude-new-9", usage: { input: 1e6, cacheWrite: 0, cacheRead: 0, output: 0 } }));
  assertEquals(p.costUsd, 5);
  assertEquals(p.unpriced, ["claude-new-9"]);
});

// ── filings ─────────────────────────────────────────────────────────────────

Deno.test("filings: fetched once from the SEC with the User-Agent, then cached", async () => {
  const { get, sec, db } = setup();
  let res = await get("/filings/amzn");
  assertEquals(res.status, 200);
  let b = await res.json();
  assertEquals([b.cached, b.snapshot.ticker, b.snapshot.measurable], [false, "AMZN", true]);
  assertEquals(sec.seen.length, 2);
  assert(sec.seen.every((r) => r.ua === UA));
  assert(sec.seen[1].url.endsWith("/CIK0001018724.json"));
  assertEquals(db.rows.map((r) => [r.kind, r.status, r.cost_usd]), [["filings", 200, 0]]);

  res = await get("/filings/AMZN");
  b = await res.json();
  assertEquals(b.cached, true);
  assertEquals(sec.seen.length, 2); // no second trip
});

Deno.test("filings: unknown ticker 404, bad ticker 400, SEC down 502, no User-Agent 500", async () => {
  let t = setup();
  assertEquals((await t.get("/filings/ZZZZ")).status, 404);
  assertEquals((await t.get("/filings/" + encodeURIComponent("A;B"))).status, 400);
  t = setup(ANSWER, { sec: fakeSec(AMZN, { tickersStatus: 503 }) });
  assertEquals((await t.get("/filings/AMZN")).status, 502);
  for (const ua of ["", "Constellation research-client"]) {
    t = setup(ANSWER, { ua });
    const res = await t.get("/filings/AMZN");
    assertEquals(res.status, 500);
    assertEquals(t.sec.seen.length, 0); // never calls the SEC without saying who it is and how to reach them
  }
});

Deno.test("filings: a fresh fetch needs a device and a foreign origin is refused", async () => {
  const t = setup();
  assertEquals((await t.get("/filings/AMZN", { "x-device-id": "x" })).status, 400);
  assertEquals((await t.get("/filings/AMZN", { origin: "https://evil.example" })).status, 403);
  assertEquals(t.sec.seen.length, 0);
});

Deno.test("filings: fresh fetches are limited per device per hour", async () => {
  const t = setup();
  for (let k = 0; k < LIMITS.filings.limit; k++) {
    t.db.snapshots.clear();
    assertEquals((await t.get("/filings/AMZN")).status, 200);
  }
  t.db.snapshots.clear();
  assertEquals((await t.get("/filings/AMZN")).status, 429);
});

// ── ask ─────────────────────────────────────────────────────────────────────

Deno.test("ask: streams the answer, then logs tokens and cost", async () => {
  const t = setup();
  await t.seed();
  const res = await t.ask({ ticker: "amzn", question: "Why did ROIC fall in 2025?" });
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("content-type"), "text/event-stream; charset=utf-8");
  assertEquals(res.headers.get("access-control-allow-origin"), ORIGIN);
  const evs = await readEvents(res);
  await t.settle();
  assertEquals(evs.map((e) => e[0]), ["meta", "text", "text", "done"]);
  assertEquals(evs.filter((e) => e[0] === "text").map((e) => e[1].t).join(""), "Capital grew faster than profit [M FY2025 ROIC].");
  const done = evs.at(-1)![1];
  assertEquals([done.cost_usd, done.model, done.usage.cache_write_tokens], [0.0526, MODEL, 8000]);

  const row = t.db.rows.find((r) => r.kind === "ask")!;
  assertEquals([row.status, row.reason, row.model, row.cost_usd, row.rate_card], [200, null, MODEL, 0.0526, RATE_CARD]);
  assertEquals([row.input_tokens, row.cache_write_tokens, row.output_tokens], [150, 8000, 600]);
  assertEquals(row.inputs, { question_chars: 26, turns: 0 }); // never the question text

  // The model got the server's settings, the packet as a separate block, and the question last.
  const call = t.model.calls[0];
  assertEquals([call.model, call.effort, call.maxTokens], ["claude-opus-5-5", "medium", 4000]);
  assert(call.packet.includes("[IS] Income statement"));
  assertEquals(call.messages, [{ role: "user", content: "Why did ROIC fall in 2025?" }]);
});

Deno.test("ask: earlier turns go before the question; the packet is byte-identical across turns", async () => {
  const t = setup();
  await t.seed();
  await readEvents(await t.ask({ ticker: "AMZN", question: "First?" }));
  await readEvents(await t.ask({ ticker: "AMZN", question: "And then?", history: [{ q: "First?", a: "Because." }] }));
  await t.settle();
  const [a, b] = t.model.calls;
  assertEquals(a.packet, b.packet);
  assertEquals(a.instructions, b.instructions);
  assertEquals(b.messages.map((m) => m.role), ["user", "assistant", "user"]);
});

Deno.test("ask: gate order and refusals at each gate", async () => {
  const t = setup();
  const q = { ticker: "AMZN", question: "Why?" };
  assertEquals((await t.ask(q, { origin: "https://evil.example" })).status, 403);
  t.db.ctl.enabled = false;
  assertEquals((await t.ask(q)).status, 423);
  t.db.ctl.enabled = true;
  assertEquals((await t.ask(q, { "x-device-id": "short" })).status, 400);
  assertEquals((await t.ask({ ticker: "AMZN", question: "" })).status, 400);
  assertEquals((await t.ask({ ticker: "AMZN", question: "x".repeat(801) })).status, 400);
  assertEquals((await t.ask({ ...q, history: Array(7).fill({ q: "a", a: "b" }) })).status, 400);
  const noSnap = await t.ask(q);
  assertEquals([noSnap.status, (await noSnap.json()).reason], [409, "no snapshot"]);
  assertEquals(t.model.calls.length, 0);
  // every refusal is logged, none of them priced
  assert(t.db.rows.length >= 7 && t.db.rows.every((r) => r.cost_usd === 0 && r.status !== 0));
});

Deno.test("ask: a snapshot whose gates failed is not asked about", async () => {
  const t = setup();
  const bad = structuredClone(AMZN);
  for (const f of bad.facts["us-gaap"].LiabilitiesAndStockholdersEquity.units.USD) f.val += 9e9;
  await t.db.store().saveSnapshot(buildSnapshot(bad, "AMZN"));
  const res = await t.ask({ ticker: "AMZN", question: "Why?" });
  assertEquals([res.status, (await res.json()).reason], [409, "gates"]);
  assertEquals(t.model.calls.length, 0);
});

Deno.test("ask: the monthly cap pauses Ask, and status says so", async () => {
  const t = setup();
  await t.seed();
  t.db.ctl.monthly_cap_usd = 0.05;
  await readEvents(await t.ask({ ticker: "AMZN", question: "One?" })); // $0.0526 takes it over the cap
  await t.settle();
  const res = await t.ask({ ticker: "AMZN", question: "Two?" });
  assertEquals([res.status, (await res.json()).reason], [429, "cap"]);
  assertEquals(await (await t.get("/status")).json(), { live: false, reason: "cap" });
  t.db.ctl.monthly_cap_usd = 10;
  assertEquals(await (await t.get("/status")).json(), { live: true, reason: "on" });
  assertEquals(t.model.calls.length, 1);
});

Deno.test("ask: twenty questions per device per day", async () => {
  const t = setup();
  await t.seed();
  for (let k = 0; k < LIMITS.ask.limit; k++) {
    const r = await t.ask({ ticker: "AMZN", question: "Q" + k });
    assertEquals(r.status, 200);
    await readEvents(r);
  }
  await t.settle();
  const res = await t.ask({ ticker: "AMZN", question: "One more" });
  assertEquals([res.status, (await res.json()).reason], [429, "rate"]);
  const other = await t.ask({ ticker: "AMZN", question: "Q" }, { "x-device-id": "another-device-99" });
  assertEquals(other.status, 200);
  await readEvents(other);
  await t.settle();
});

Deno.test("ask: a fallback is passed on and the row names the model that answered", async () => {
  const t = setup([
    { type: "fallback", from: "claude-opus-5-5", to: "claude-opus-4-8", category: "cyber" },
    { type: "text", text: "Answer." },
    { type: "final", final: final({
      model: "claude-opus-4-8", handovers: ["cyber"], usage: { input: 9000, cacheWrite: 0, cacheRead: 0, output: 500 },
      attempts: [
        { type: "message", model: "claude-opus-5-5", input: 9000, cacheWrite: 0, cacheRead: 0, output: 0 },
        { type: "fallback_message", model: "claude-opus-4-8", input: 9000, cacheWrite: 0, cacheRead: 0, output: 500 },
      ],
    }) },
  ]);
  await t.seed();
  const evs = await readEvents(await t.ask({ ticker: "AMZN", question: "Why?" }));
  await t.settle();
  assertEquals(evs.map((e) => e[0]), ["meta", "fallback", "text", "done"]);
  const row = t.db.rows.find((r) => r.kind === "ask")!;
  assertEquals([row.status, row.model, row.reason, row.cost_usd], [200, "claude-opus-4-8", "served by claude-opus-4-8", 0.0575]);
});

Deno.test("ask: a refusal is sent as an event and logged as 502 with its cost", async () => {
  const t = setup([
    { type: "text", text: "Partial" },
    { type: "final", final: final({ stopReason: "refusal", stopCategory: "bio", usage: { input: 8000, cacheWrite: 0, cacheRead: 0, output: 12 } }) },
  ]);
  await t.seed();
  const evs = await readEvents(await t.ask({ ticker: "AMZN", question: "Why?" }));
  await t.settle();
  assertEquals(evs.map((e) => e[0]), ["meta", "text", "refusal", "done"]);
  const row = t.db.rows.find((r) => r.kind === "ask")!;
  assertEquals([row.status, row.reason], [502, "refused: bio"]);
  assertEquals(row.cost_usd, (8000 * 4 + 12 * 20) / 1e6);
});

Deno.test("ask: an upstream failure mid-stream ends with an error and frees the allowance", async () => {
  const t = setup([{ type: "text", text: "Half" }, { type: "throw" } as unknown as ModelEvent]);
  await t.seed();
  const evs = await readEvents(await t.ask({ ticker: "AMZN", question: "Why?" }));
  await t.settle();
  assertEquals(evs.map((e) => e[0]), ["meta", "text", "error"]);
  const row = t.db.rows.find((r) => r.kind === "ask")!;
  assertEquals(row.status, 502);
  assert(row.reason!.startsWith("upstream:"));
});

Deno.test("ask: a reader that leaves early still gets the call logged", async () => {
  const t = setup();
  await t.seed();
  const res = await t.ask({ ticker: "AMZN", question: "Why?" });
  await res.body!.cancel();
  await t.settle();
  const row = t.db.rows.find((r) => r.kind === "ask")!;
  assertEquals([row.status, row.cost_usd], [200, 0.0526]);
});

Deno.test("CORS preflight and unknown routes", async () => {
  const t = setup();
  const pre = await handle(new Request("https://x/functions/v1/constellation/ask", { method: "OPTIONS", headers: { origin: ORIGIN } }), {
    store: t.db.store(), streamModel: t.model.model, fetch: t.sec.fetch, secUserAgent: UA, dev: false,
  });
  assertEquals(pre.status, 204);
  assert(pre.headers.get("access-control-allow-headers")!.includes("x-device-id"));
  assertEquals((await t.get("/nope")).status, 404);
  assertEquals((await t.get("/ask")).status, 405);
});
