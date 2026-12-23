// In-memory stand-ins for Constellation's tables, the SEC and the model.

import type { Control, ModelEvent, Store, StreamModel, UsageRow } from "../supabase/functions/constellation/handler.ts";
import type { Snapshot } from "../supabase/functions/constellation/snapshot.ts";
import type { ConstellationDb } from "../supabase/functions/admin/constellation.ts";
import type { FinalUsage } from "../supabase/functions/constellation/pricing.ts";

export type Row = UsageRow & { id: number; ts: string };

export class MemConstellation {
  ctl: Control & { updated_at: string; updated_by: string | null } = {
    enabled: true, monthly_cap_usd: 10, updated_at: new Date(0).toISOString(), updated_by: null,
  };
  rows: Row[] = [];
  snapshots = new Map<string, { s: Snapshot; at: number }>();
  clock = () => Date.now();
  private next = 1;

  store(): Store {
    return {
      control: () => Promise.resolve({ enabled: this.ctl.enabled, monthly_cap_usd: this.ctl.monthly_cap_usd }),
      spendSince: (since) => Promise.resolve(
        this.rows.filter((r) => r.ts >= since).reduce((a, r) => a + r.cost_usd, 0),
      ),
      reserve: (device, kind, limit, windowSeconds, row) => {
        const from = this.clock() - windowSeconds * 1000;
        const n = this.rows.filter((r) => r.device === device && r.kind === kind && Date.parse(r.ts) > from && (r.status === 0 || r.status === 200)).length;
        if (n >= limit) return Promise.resolve(null);
        const id = this.next++;
        this.rows.push({ ...row, device, kind: kind as UsageRow["kind"], status: 0, id, ts: new Date(this.clock()).toISOString() });
        return Promise.resolve(id);
      },
      finish: (id, patch) => {
        const r = this.rows.find((x) => x.id === id);
        if (!r) throw new Error("no row " + id);
        Object.assign(r, patch);
        return Promise.resolve();
      },
      log: (row) => {
        this.rows.push({ ...row, id: this.next++, ts: new Date(this.clock()).toISOString() });
        return Promise.resolve();
      },
      cachedSnapshot: (ticker, schema, maxAgeSeconds) => {
        const hit = this.snapshots.get(ticker);
        return Promise.resolve(hit && hit.s.schema === schema && this.clock() - hit.at <= maxAgeSeconds * 1000 ? hit.s : null);
      },
      saveSnapshot: (s) => {
        this.snapshots.set(s.ticker, { s, at: this.clock() });
        return Promise.resolve();
      },
    };
  }

  admin(): ConstellationDb {
    return {
      control: () => Promise.resolve({ ...this.ctl }),
      updateControl: (patch) => {
        Object.assign(this.ctl, patch);
        return Promise.resolve();
      },
      usageBetween: (from, to) => {
        const groups = new Map<string, Row[]>();
        for (const r of this.rows.filter((r) => r.ts >= from && r.ts < to)) {
          const k = r.kind + "|" + (r.model ?? "—");
          groups.set(k, [...(groups.get(k) ?? []), r]);
        }
        return Promise.resolve([...groups.entries()].map(([k, rs]) => {
          const [kind, model] = k.split("|");
          const s = (f: (r: Row) => number) => rs.reduce((a, r) => a + f(r), 0);
          return {
            kind, model, calls: rs.length, ok_calls: rs.filter((r) => r.status === 200).length,
            input_tokens: s((r) => r.input_tokens), cache_write_tokens: s((r) => r.cache_write_tokens),
            cache_read_tokens: s((r) => r.cache_read_tokens), output_tokens: s((r) => r.output_tokens),
            cost_usd: s((r) => r.cost_usd),
          };
        }));
      },
      recent: (n) => Promise.resolve([...this.rows].reverse().slice(0, n)),
    };
  }
}

export const final = (o: Partial<FinalUsage> = {}): FinalUsage => ({
  model: "claude-opus-5-5", stopReason: "end_turn", stopCategory: null,
  usage: { input: 150, cacheWrite: 8000, cacheRead: 0, output: 600 }, attempts: null, handovers: [], ...o,
});

// A model that streams the given events and records what it was asked.
export function fakeStream(script: ModelEvent[] | ((n: number) => ModelEvent[])) {
  const calls: Parameters<StreamModel>[0][] = [];
  const model: StreamModel = async function* (req) {
    calls.push(req);
    const evs = typeof script === "function" ? script(calls.length) : script;
    for (const ev of evs) {
      if ((ev as { type: string }).type === "throw") throw new Error("upstream broke");
      yield ev;
    }
  };
  return { model, calls };
}

// The SEC, served from the saved AMZN filing; records each request's User-Agent.
export function fakeSec(facts: unknown, opts: { tickersStatus?: number } = {}) {
  const seen: { url: string; ua: string | null }[] = [];
  const fetch = (url: string, init?: RequestInit) => {
    seen.push({ url, ua: new Headers(init?.headers).get("user-agent") });
    if (url.endsWith("company_tickers.json")) {
      if (opts.tickersStatus) return Promise.resolve(new Response("", { status: opts.tickersStatus }));
      return Promise.resolve(Response.json({
        "0": { cik_str: 1018724, ticker: "AMZN", title: "AMAZON COM INC" },
        "1": { cik_str: 1067983, ticker: "BRK-B", title: "BERKSHIRE HATHAWAY INC" },
      }));
    }
    if (url.includes("CIK0001018724")) return Promise.resolve(Response.json(facts));
    return Promise.resolve(new Response("", { status: 404 }));
  };
  return { fetch, seen };
}

// Reads a server-sent-events body into [event, data] pairs.
export async function readEvents(res: Response): Promise<[string, any][]> {
  const text = await res.text();
  return text.split("\n\n").filter(Boolean).map((block) => {
    const ev = block.match(/^event: (.*)$/m)?.[1] ?? "";
    const data = block.match(/^data: (.*)$/m)?.[1] ?? "null";
    return [ev, JSON.parse(data)];
  });
}
