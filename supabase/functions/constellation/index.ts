// Edge Function `constellation`: SEC filings to a gated snapshot, and Ask over
// that snapshot. Deployed public (verify_jwt = false); handler.ts does the checking.

import Anthropic from "npm:@anthropic-ai/sdk@0.131.0";
import { handle, type ModelEvent, type StreamModel } from "./handler.ts";
import type { Attempt } from "./pricing.ts";
import { supabaseStore } from "./store.ts";
import { serverKey } from "../_shared/keys.ts";

const anthropic = new Anthropic({
  apiKey: Deno.env.get("ANTHROPIC_API_KEY"),
  timeout: 120_000,
  maxRetries: 1,
});

const store = supabaseStore(Deno.env.get("SUPABASE_URL")!, serverKey()!);

// Claude Messages API, streamed. Server-side fallback is on: when a safety
// classifier declines, the API re-runs the request on the model Anthropic
// recommends for that refusal category, inside the same call. Each attempt is
// billed at its own model's rates and reported in usage.iterations.
const streamModel: StreamModel = async function* (r): AsyncGenerator<ModelEvent> {
  const stream = anthropic.beta.messages.stream({
    model: r.model,
    max_tokens: r.maxTokens,
    output_config: { effort: r.effort as "medium" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [
      { type: "text", text: r.instructions },
      { type: "text", text: r.packet, cache_control: { type: "ephemeral" } },
    ],
    messages: r.messages,
  });
  for await (const ev of stream) {
    if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
      yield { type: "text", text: ev.delta.text };
    } else if (ev.type === "content_block_start" && ev.content_block.type === "fallback") {
      const b = ev.content_block;
      yield { type: "fallback", from: b.from.model, to: b.to.model, category: b.trigger?.category ?? null };
    }
  }
  const m = await stream.finalMessage();
  const handovers = m.content.flatMap((b) => (b.type === "fallback" ? [b.trigger?.category ?? null] : []));
  const attempts: Attempt[] | null = m.usage.iterations?.flatMap((it) =>
    it.type === "message" || it.type === "fallback_message"
      ? [{
        type: it.type, model: it.model ?? m.model,
        input: it.input_tokens, output: it.output_tokens,
        cacheWrite: it.cache_creation_input_tokens, cacheRead: it.cache_read_input_tokens,
      }]
      : []
  ) ?? null;
  yield {
    type: "final",
    final: {
      model: m.model,
      stopReason: m.stop_reason,
      stopCategory: m.stop_reason === "refusal" ? (m.stop_details?.category ?? null) : null,
      usage: {
        input: m.usage.input_tokens, output: m.usage.output_tokens,
        cacheWrite: m.usage.cache_creation_input_tokens ?? 0, cacheRead: m.usage.cache_read_input_tokens ?? 0,
      },
      attempts,
      handovers,
    },
  };
};

// Keeps the function alive to log a call whose reader has gone.
const waitUntil = (p: Promise<unknown>) =>
  (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(p);

Deno.serve((req) =>
  handle(req, {
    store,
    streamModel,
    fetch: (url, init) => fetch(url, init),
    secUserAgent: Deno.env.get("SEC_USER_AGENT") ?? "",
    dev: Deno.env.get("AI_DEV") === "1",
    waitUntil,
  })
);
