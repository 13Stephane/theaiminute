// Constellation in the control room: what the console costs to run.
//
// POST /admin {action: "constellation", month?: "YYYY-MM"}                         -> constellation state
// POST /admin {action: "constellation_set", enabled?, monthly_cap_usd?}            -> constellation state
//
// Reads constellation_usage (tokens and cost per call, logged by the
// constellation function) and constellation_control (the switch and the cap).
// Constellation spend is kept apart from the blog's ai_usage and budget.

import { cacheSaving, RATE_CARD, RATES } from "../constellation/pricing.ts";

export type ConstellationControl = { enabled: boolean; monthly_cap_usd: number; updated_at: string; updated_by: string | null };
export type ConstellationUsage = {
  kind: string; model: string; calls: number; ok_calls: number; input_tokens: number;
  cache_write_tokens: number; cache_read_tokens: number; output_tokens: number; cost_usd: number;
};

export type ConstellationDb = {
  control(): Promise<ConstellationControl>;
  updateControl(patch: Record<string, unknown>): Promise<void>;
  usageBetween(from: string, to: string): Promise<ConstellationUsage[]>;
  recent(n: number): Promise<Record<string, unknown>[]>;
};

export const ALERT_AT = 0.8;
export const MAX_CAP = 1000;
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export class ConstellationInputError extends Error {}

const monthRange = (y: number, m: number) => ({
  from: new Date(Date.UTC(y, m - 1, 1)).toISOString(),
  to: new Date(Date.UTC(y, m, 1)).toISOString(),
});

export async function constellationAction(
  body: Record<string, unknown>, db: ConstellationDb, email: string, now: Date,
) {
  if (body.action === "constellation_set") {
    const patch: Record<string, unknown> = {};
    if ("enabled" in body) {
      if (typeof body.enabled !== "boolean") throw new ConstellationInputError("enabled must be true or false");
      patch.enabled = body.enabled;
    }
    if ("monthly_cap_usd" in body) {
      const b = body.monthly_cap_usd;
      if (typeof b !== "number" || !Number.isFinite(b) || b < 0 || b > MAX_CAP) {
        throw new ConstellationInputError(`monthly_cap_usd must be 0..${MAX_CAP}`);
      }
      patch.monthly_cap_usd = Math.round(b * 100) / 100;
    }
    if (!Object.keys(patch).length) throw new ConstellationInputError("nothing to set");
    await db.updateControl({ ...patch, updated_at: now.toISOString(), updated_by: email });
  }

  let y = now.getUTCFullYear(), m = now.getUTCMonth() + 1;
  if (body.action === "constellation" && body.month !== undefined) {
    const mm = typeof body.month === "string" ? body.month.match(MONTH_RE) : null;
    if (!mm) throw new ConstellationInputError("month must be YYYY-MM");
    [y, m] = [Number(mm[1]), Number(mm[2])];
  }
  const viewed = monthRange(y, m);
  const current = monthRange(now.getUTCFullYear(), now.getUTCMonth() + 1);
  const isCurrent = viewed.from === current.from;

  const [control, usage, currentUsage, log] = await Promise.all([
    db.control(),
    db.usageBetween(viewed.from, viewed.to),
    isCurrent ? Promise.resolve(null) : db.usageBetween(current.from, current.to),
    db.recent(25),
  ]);
  const rows = usage.map((u) => ({
    ...u,
    calls: Number(u.calls), ok_calls: Number(u.ok_calls), cost_usd: Number(u.cost_usd),
    input_tokens: Number(u.input_tokens), output_tokens: Number(u.output_tokens),
    cache_write_tokens: Number(u.cache_write_tokens), cache_read_tokens: Number(u.cache_read_tokens),
    cache_saving_usd: cacheSaving(u.model, { cacheWrite: Number(u.cache_write_tokens), cacheRead: Number(u.cache_read_tokens) }),
  }));
  const sum = (f: (r: typeof rows[number]) => number, kind?: string) =>
    rows.filter((r) => !kind || r.kind === kind).reduce((a, r) => a + f(r), 0);
  const spendNow = (currentUsage ?? usage).reduce((a, r) => a + Number(r.cost_usd), 0);
  const cap = Number(control.monthly_cap_usd);
  const askOk = sum((r) => r.ok_calls, "ask");

  return {
    month: `${y}-${String(m).padStart(2, "0")}`,
    control: { ...control, monthly_cap_usd: cap },
    cap: {
      spend_usd: spendNow,
      cap_usd: cap,
      share: cap > 0 ? spendNow / cap : null,
      alert: cap > 0 && spendNow >= ALERT_AT * cap,
      reached: spendNow >= cap,
    },
    totals: {
      cost_usd: sum((r) => r.cost_usd),
      questions: askOk,
      per_question_usd: askOk ? sum((r) => r.cost_usd, "ask") / askOk : null,
      filings_fetches: sum((r) => r.ok_calls, "filings"),
      cache_saving_usd: sum((r) => r.cache_saving_usd),
    },
    by_kind_model: rows,
    rate_card: { version: RATE_CARD, usd_per_million_tokens: RATES },
    log,
  };
}
