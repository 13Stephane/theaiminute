// Edge Function `admin`: deployed with JWT verification on. The handler
// then checks that the session's confirmed email is ADMIN_EMAIL.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@0.131.0";
import { handleAdmin } from "./handler.ts";
import { serverKey } from "../_shared/keys.ts";
import type { LensDb } from "./lenses.ts";
import type { DraftModel } from "../constellation/reader.ts";
import type { Attempt } from "../constellation/pricing.ts";
import { SCHEMA as SNAPSHOT_SCHEMA, type Snapshot } from "../constellation/snapshot.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, serverKey()!, {
  auth: { persistSession: false },
});
const must = <T>(r: { data: T; error: unknown }) => {
  if (r.error) throw r.error;
  return r.data;
};

// Lens drafts: one long structured-output call, streamed so the connection
// never idles. Server-side fallback as in the constellation function.
const anthropic = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY"), timeout: 540_000, maxRetries: 1 });
const draftModel: DraftModel = async (r) => {
  const stream = anthropic.beta.messages.stream({
    model: r.model,
    max_tokens: r.maxTokens,
    output_config: { effort: r.effort as "high", format: { type: "json_schema", schema: r.schema as Record<string, unknown> } },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: r.system,
    messages: [{ role: "user", content: r.user }],
  });
  const m = await stream.finalMessage();
  const text = m.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const handovers = m.content.flatMap((b) => (b.type === "fallback" ? [b.trigger?.category ?? null] : []));
  const attempts: Attempt[] | null = m.usage.iterations?.flatMap((it) =>
    it.type === "message" || it.type === "fallback_message"
      ? [{
        type: it.type, model: it.model ?? m.model, input: it.input_tokens, output: it.output_tokens,
        cacheWrite: it.cache_creation_input_tokens, cacheRead: it.cache_read_input_tokens,
      }]
      : []
  ) ?? null;
  return {
    text,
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

const LENS_LIST = "id, ticker, version, status, schema, gate, peers, model, cost_usd, error, based_on, created_at, created_by, approved_at, approved_by";
const lensDb: LensDb = {
  async list(ticker, n) {
    let q = db.from("constellation_lenses").select(LENS_LIST).order("created_at", { ascending: false }).limit(n);
    if (ticker) q = q.eq("ticker", ticker);
    return must(await q) ?? [];
  },
  async get(id) {
    const rows = must(await db.from("constellation_lenses").select("*").eq("id", id).limit(1)) ?? [];
    return rows[0] ?? null;
  },
  async maxVersion(ticker) {
    const rows = must(await db.from("constellation_lenses").select("version").eq("ticker", ticker)
      .order("version", { ascending: false }).limit(1)) ?? [];
    return rows[0]?.version ?? 0;
  },
  async insert(row) {
    return must(await db.from("constellation_lenses").insert(row).select("id").single())!.id;
  },
  async update(id, patch) {
    must(await db.from("constellation_lenses").update(patch).eq("id", id));
  },
  async approve(id, by) {
    must(await db.rpc("constellation_lenses_approve", { p_id: id, p_by: by }));
  },
  async monthSpend(since) {
    return Number(must(await db.rpc("constellation_spend_since", { p_since: since })) ?? 0);
  },
  async cap() {
    return Number(must(await db.from("constellation_control").select("monthly_cap_usd").eq("id", true).single())!.monthly_cap_usd);
  },
  async logUsage(row) {
    must(await db.from("constellation_usage").insert(row));
  },
  async cachedSnapshot(ticker) {
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const rows = must(await db.from("constellation_filings").select("snapshot")
      .eq("ticker", ticker).eq("schema", SNAPSHOT_SCHEMA).gte("fetched_at", since).limit(1)) ?? [];
    return (rows[0]?.snapshot as Snapshot) ?? null;
  },
};

const waitUntil = (p: Promise<unknown>) =>
  (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(p);

Deno.serve((req) =>
  handleAdmin(req, {
    adminEmail: Deno.env.get("ADMIN_EMAIL") ?? "",
    pepper: Deno.env.get("CLASS_CODE_PEPPER") ?? "",
    dev: Deno.env.get("AI_DEV") === "1",
    lenses: {
      db: lensDb,
      fetch: (url, init) => fetch(url, init),
      secUserAgent: Deno.env.get("SEC_USER_AGENT") ?? "",
      draftModel: Deno.env.get("ANTHROPIC_API_KEY") ? draftModel : undefined,
      waitUntil,
    },
    async userEmail(jwt) {
      const { data, error } = await db.auth.getUser(jwt);
      if (error || !data.user?.email || !data.user.email_confirmed_at) return null;
      return data.user.email;
    },
    db: {
      analyst: {
        async list(n) {
          return must(await db.from("constellation_analyst").select("*").order("ticker").order("as_of", { ascending: false }).order("id", { ascending: false }).limit(n)) ?? [];
        },
        async insert(row) {
          must(await db.from("constellation_analyst").insert(row));
        },
        async remove(id) {
          must(await db.from("constellation_analyst").delete().eq("id", id));
        },
      },
      ratings: {
        async list(ticker, n) {
          let q = db.from("constellation_ratings").select("*").order("ticker").order("as_of", { ascending: false }).order("id", { ascending: false }).limit(n);
          if (ticker) q = q.eq("ticker", ticker);
          return must(await q) ?? [];
        },
        async insert(row) {
          must(await db.from("constellation_ratings").insert(row));
        },
        async remove(id) {
          must(await db.from("constellation_ratings").delete().eq("id", id));
        },
      },
      async control() {
        return must(await db.from("ai_control").select("*").eq("id", true).single())!;
      },
      async updateControl(patch) {
        must(await db.from("ai_control").update(patch).eq("id", true));
      },
      async spendSince(since) {
        return Number(must(await db.rpc("ai_spend_since", { p_since: since })) ?? 0);
      },
      async spendByArtifact(since) {
        return must(await db.rpc("ai_spend_by_artifact", { p_since: since })) ?? [];
      },
      async recent(n) {
        return must(await db.from("ai_usage")
          .select("ts, artifact, kind, device, status, reason, input_tokens, output_tokens, cost_usd, latency_ms")
          .order("ts", { ascending: false }).limit(n)) ?? [];
      },
      constellation: {
        async control() {
          return must(await db.from("constellation_control")
            .select("enabled, monthly_cap_usd, updated_at, updated_by").eq("id", true).single())!;
        },
        async updateControl(patch) {
          must(await db.from("constellation_control").update(patch).eq("id", true));
        },
        async usageBetween(from, to) {
          return must(await db.rpc("constellation_usage_between", { p_from: from, p_to: to })) ?? [];
        },
        async recent(n) {
          return must(await db.from("constellation_usage")
            .select("ts, kind, ticker, model, status, reason, input_tokens, cache_write_tokens, cache_read_tokens, output_tokens, cost_usd, latency_ms")
            .order("ts", { ascending: false }).limit(n)) ?? [];
        },
      },
      workshop: {
        async codes() {
          return must(await db.from("workshop_codes")
            .select("code, label, space, active, expires_at, ai_calls, max_ai_calls, created_at")
            .order("created_at", { ascending: false }).limit(200)) ?? [];
        },
        // The cost log is optional: before supabase/workshop_ai_usage.sql is run these answer null.
        async spendByCode() {
          const r = await db.rpc("workshop_ai_by_code");
          return r.error ? null : r.data ?? [];
        },
        async recent(n) {
          const r = await db.from("workshop_ai_usage")
            .select("ts, code, status, input_tokens, output_tokens, cost_usd, latency_ms")
            .order("ts", { ascending: false }).limit(n);
          return r.error ? null : r.data ?? [];
        },
        async setCap(code, maxAiCalls) {
          const rows = must(await db.from("workshop_codes").update({ max_ai_calls: maxAiCalls })
            .eq("code", code).select("code"));
          return (rows ?? []).length > 0;
        },
      },
    },
  })
);
