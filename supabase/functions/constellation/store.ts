// The Store backed by Postgres through the service role (which bypasses RLS;
// the tables have no policies, so nothing else can read or write them).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type Control, type LensRow, pickRead, type PublicRating, type PublicView, type Store, type UsageRow } from "./handler.ts";
import type { Snapshot } from "./snapshot.ts";

export function supabaseStore(url: string, serviceKey: string): Store {
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  const must = <T>(r: { data: T; error: unknown }) => {
    if (r.error) throw r.error;
    return r.data;
  };
  return {
    async control() {
      return must(await db.from("constellation_control").select("enabled, monthly_cap_usd").eq("id", true).single()) as Control;
    },
    async spendSince(since) {
      return Number(must(await db.rpc("constellation_spend_since", { p_since: since })) ?? 0);
    },
    async reserve(device, kind, limit, windowSeconds, row) {
      return must(await db.rpc("constellation_reserve", {
        p_device: device, p_kind: kind, p_limit: limit, p_window_seconds: windowSeconds, p_row: row,
      })) as number | null;
    },
    async finish(id, patch) {
      must(await db.from("constellation_usage").update(patch).eq("id", id));
    },
    async log(row: UsageRow) {
      must(await db.from("constellation_usage").insert(row));
    },
    async cachedSnapshot(ticker, schema, maxAgeSeconds) {
      const since = new Date(Date.now() - maxAgeSeconds * 1000).toISOString();
      const rows = must(await db.from("constellation_filings").select("snapshot")
        .eq("ticker", ticker).eq("schema", schema).gte("fetched_at", since).limit(1)) as { snapshot: Snapshot }[];
      return rows?.[0]?.snapshot ?? null;
    },
    async publishedLenses(ticker) {
      const rows = must(await db.from("constellation_lenses")
        .select("ticker, version, status, schema, content, derived, gate, sources, peers, model, created_at, approved_at")
        .eq("ticker", ticker).in("status", ["draft", "approved"]).order("version", { ascending: false }).limit(20)) as LensRow[];
      return pickRead(rows ?? []);
    },
    async analyst(ticker) {
      return (must(await db.from("constellation_analyst")
        .select("source, rating, analysts, target_low, target_mean, target_high, price, currency, forecast, as_of, url, note")
        .eq("ticker", ticker).order("as_of", { ascending: false }).order("id", { ascending: false }).limit(10)) ?? []) as PublicView[];
    },
    async ratings(tickers) {
      return (must(await db.from("constellation_ratings")
        .select("ticker, audience, source, rating, scale, culture, reviews, as_of, url, note")
        .in("ticker", tickers).order("as_of", { ascending: false }).order("id", { ascending: false }).limit(500)) ?? []) as PublicRating[];
    },
    async saveSnapshot(s) {
      must(await db.from("constellation_filings").upsert({
        ticker: s.ticker, cik: s.cik, name: s.name, schema: s.schema, fetched_at: s.fetched_at,
        measurable: s.measurable, snapshot: s,
      }, { onConflict: "ticker" }));
    },
  };
}
