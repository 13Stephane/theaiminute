// The workshop's /api/workshop/ai (Cloudflare Pages Function): tokens and cost are
// logged per call, and a failing log never changes what the tool gets back.

import { assertEquals } from "jsr:@std/assert@1";
// @ts-ignore: plain JS module
import { onRequestPost } from "../functions/api/workshop/ai.js";
// @ts-ignore: plain JS module
import { costUsd } from "../lib/workshop.js";

const ENV = { SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "k", ANTHROPIC_API_KEY: "a" };
const CODE = { code: "ABC234", active: true, expires_at: new Date(Date.now() + 864e5).toISOString() };

type Fake = { logOk?: boolean; logMissing?: boolean; take?: boolean; model?: { status: number; body?: unknown } };

async function run(f: Fake) {
  const logged: Record<string, unknown>[] = [];
  const pending: Promise<unknown>[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/rest/v1/workshop_codes")) return Response.json([CODE]);
    if (url.includes("/rest/v1/rpc/workshop_take_ai_call")) return Response.json(f.take ?? true);
    if (url.includes("/rest/v1/workshop_ai_usage")) {
      if (f.logMissing) return new Response('{"message":"relation does not exist"}', { status: 404 });
      if (f.logOk === false) throw new TypeError("network down");
      logged.push(JSON.parse(String(init!.body)));
      return new Response(null, { status: 201 });
    }
    if (url.startsWith("https://api.anthropic.com/")) {
      const m = f.model ?? { status: 200, body: { content: [{ type: "text", text: '{"ok":1}' }], usage: { input_tokens: 1200, output_tokens: 800 } } };
      return Response.json(m.body ?? {}, { status: m.status });
    }
    throw new Error("unexpected fetch " + url);
  }) as typeof fetch;
  try {
    const res: Response = await onRequestPost({
      request: new Request("https://w/api/workshop/ai", { method: "POST", body: JSON.stringify({ code: "abc234", prompt: "hi" }) }),
      env: ENV,
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    await Promise.all(pending);
    return { status: res.status, body: await res.json(), logged };
  } finally {
    globalThis.fetch = real;
  }
}

Deno.test("cost uses Sonnet 5.5 pricing: $2 in, $10 out per million tokens", () => {
  assertEquals(costUsd(1_000_000, 0), 2);
  assertEquals(costUsd(0, 1_000_000), 10);
  assertEquals(costUsd(1200, 800), 0.0104);
});

Deno.test("a good call answers as before and logs tokens and cost", async () => {
  const r = await run({});
  assertEquals([r.status, r.body], [200, { result: { ok: 1 } }]);
  assertEquals(r.logged.length, 1);
  const l = r.logged[0];
  assertEquals([l.code, l.status, l.input_tokens, l.output_tokens, l.cost_usd, l.model], ["ABC234", 200, 1200, 800, 0.0104, "claude-sonnet-5-5"]);
});

Deno.test("an unreadable answer is still paid for, and logged as 502", async () => {
  const r = await run({ model: { status: 200, body: { content: [{ type: "text", text: "no json here" }], usage: { input_tokens: 100, output_tokens: 50 } } } });
  assertEquals(r.status, 502);
  assertEquals([r.logged[0].status, r.logged[0].cost_usd], [502, 0.0007]);
});

Deno.test("an upstream error is logged with no cost", async () => {
  const r = await run({ model: { status: 500 } });
  assertEquals(r.status, 502);
  assertEquals([r.logged[0].status, r.logged[0].cost_usd], [502, 0]);
});

Deno.test("no cost log table yet, or the log fails: the tool answers exactly as before", async () => {
  for (const f of [{ logMissing: true }, { logOk: false }]) {
    const r = await run(f);
    assertEquals([r.status, r.body], [200, { result: { ok: 1 } }]);
  }
});

Deno.test("allowance used up: no model call and nothing logged", async () => {
  const r = await run({ take: false });
  assertEquals(r.status, 429);
  assertEquals(r.logged.length, 0);
});
