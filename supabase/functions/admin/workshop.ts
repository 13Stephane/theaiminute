// Workshop tools (bright-workshop.pages.dev) in the control room.
//
// POST /admin {action: "workshop"}                                   -> workshop state
// POST /admin {action: "workshop_set", code, max_ai_calls}           -> workshop state
//
// Reads workshop_codes (the per-code AI allowance) and workshop_ai_usage
// (tokens and cost per call, logged by the workshop's /api/workshop/ai).
// Workshop spend is kept apart from the blog's ai_usage and budget.

export type WorkshopCode = {
  code: string; label: string; space: string; active: boolean; expires_at: string;
  ai_calls: number; max_ai_calls: number; created_at: string;
};
export type WorkshopSpend = {
  code: string; calls: number; ok_calls: number; input_tokens: number; output_tokens: number;
  cost_usd: number; last_ts: string | null;
};

export type WorkshopDb = {
  codes(): Promise<WorkshopCode[]>;
  // null when the cost log is not set up yet (supabase/workshop_ai_usage.sql not run)
  spendByCode(): Promise<WorkshopSpend[] | null>;
  recent(n: number): Promise<Record<string, unknown>[] | null>;
  setCap(code: string, maxAiCalls: number): Promise<boolean>; // false: no such code
};

const CODE_RE = /^[A-Z0-9]{4,12}$/;
export const MAX_CAP = 1000; // the same limit as the workshop's own admin

export class WorkshopInputError extends Error {}

export async function workshopAction(body: Record<string, unknown>, db: WorkshopDb) {
  if (body.action === "workshop_set") {
    const code = String(body.code ?? "").trim().toUpperCase();
    if (!CODE_RE.test(code)) throw new WorkshopInputError("code: 4–12 letters or digits");
    const cap = body.max_ai_calls;
    if (typeof cap !== "number" || !Number.isInteger(cap) || cap < 0 || cap > MAX_CAP) {
      throw new WorkshopInputError(`max_ai_calls must be a whole number 0..${MAX_CAP}`);
    }
    if (!(await db.setCap(code, cap))) throw new WorkshopInputError("no such code");
  }
  return workshopState(db);
}

export async function workshopState(db: WorkshopDb) {
  const [codes, spend, log] = await Promise.all([db.codes(), db.spendByCode(), db.recent(25)]);
  const byCode = new Map((spend ?? []).map((s) => [s.code, s]));
  const now = Date.now();
  const rows = codes.map((c) => {
    const s = byCode.get(c.code);
    return {
      code: c.code, label: c.label, space: c.space, active: c.active, expires_at: c.expires_at,
      live: c.active && Date.parse(c.expires_at) > now,
      ai_calls: c.ai_calls, max_ai_calls: c.max_ai_calls,
      logged_calls: Number(s?.calls ?? 0), ok_calls: Number(s?.ok_calls ?? 0),
      input_tokens: Number(s?.input_tokens ?? 0), output_tokens: Number(s?.output_tokens ?? 0),
      cost_usd: Number(s?.cost_usd ?? 0), last_ts: s?.last_ts ?? null,
    };
  });
  return {
    usage_log_ready: spend !== null,
    total_usd: rows.reduce((a, r) => a + r.cost_usd, 0),
    total_calls: rows.reduce((a, r) => a + r.ai_calls, 0),
    codes: rows,
    log: log ?? [],
  };
}
