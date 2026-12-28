// In-memory stand-ins for Postgres and Anthropic, mirroring the SQL in
// supabase/migrations (same counting rule as ai_reserve).

import type { CallModel, Control, Store, UsageRow } from "../supabase/functions/ai/gate.ts";
import type { AdminDb } from "../supabase/functions/admin/handler.ts";
import type { WorkshopCode, WorkshopDb } from "../supabase/functions/admin/workshop.ts";

export type Row = UsageRow & { id: number; ts: string };

export class MemDb implements Store {
  ctl: Control & { updated_at: string; updated_by: string | null };
  rows: Row[] = [];
  // the workshop tables: workshop_codes and workshop_ai_usage (null: the cost log is not set up)
  wsCodes: WorkshopCode[] = [];
  wsUsage: { ts: string; code: string; status: number; input_tokens: number; output_tokens: number; cost_usd: number; latency_ms: number }[] | null = [];
  clock: () => Date;
  constructor(clock: () => Date = () => new Date()) {
    this.clock = clock;
    this.ctl = {
      enabled: true, opens_at: null, closes_at: null, budget_usd: 5,
      budget_since: new Date(0).toISOString(), class_code_salt: "test-salt",
      updated_at: new Date(0).toISOString(), updated_by: null,
    };
  }
  control() { return Promise.resolve({ ...this.ctl }); }
  spendSince(since: string) {
    const t = new Date(since).getTime();
    return Promise.resolve(this.rows.filter((r) => new Date(r.ts).getTime() >= t).reduce((a, r) => a + r.cost_usd, 0));
  }
  reserve(device: string, bucket: string, limit: number, windowSeconds: number, row: UsageRow) {
    const since = this.clock().getTime() - windowSeconds * 1000;
    const n = this.rows.filter((r) =>
      r.device === device && r.bucket === bucket && new Date(r.ts).getTime() > since && (r.status === 0 || r.status === 200)
    ).length;
    if (n >= limit) return Promise.resolve(null);
    const id = this.rows.length + 1;
    this.rows.push({ ...row, bucket, device, status: 0, id, ts: this.clock().toISOString() });
    return Promise.resolve(id);
  }
  finish(id: number, patch: Partial<UsageRow>) {
    Object.assign(this.rows.find((r) => r.id === id)!, patch);
    return Promise.resolve();
  }
  log(row: UsageRow) {
    this.rows.push({ ...row, id: this.rows.length + 1, ts: this.clock().toISOString() });
    return Promise.resolve();
  }

  admin(): AdminDb {
    return {
      control: () => Promise.resolve({ ...this.ctl }),
      updateControl: (patch) => { Object.assign(this.ctl, patch); return Promise.resolve(); },
      spendSince: (s) => this.spendSince(s),
      spendByArtifact: (s) => {
        const t = new Date(s).getTime(), by: Record<string, { artifact: string; calls: number; ok_calls: number; cost_usd: number }> = {};
        for (const r of this.rows.filter((r) => new Date(r.ts).getTime() >= t)) {
          const k = r.artifact ?? "—";
          by[k] ??= { artifact: k, calls: 0, ok_calls: 0, cost_usd: 0 };
          by[k].calls++; if (r.status === 200) by[k].ok_calls++; by[k].cost_usd += r.cost_usd;
        }
        return Promise.resolve(Object.values(by));
      },
      recent: (n) => Promise.resolve([...this.rows].reverse().slice(0, n) as unknown as Record<string, unknown>[]),
      workshop: this.workshop(),
    };
  }
  workshop(): WorkshopDb {
    return {
      codes: () => Promise.resolve(this.wsCodes.map((c) => ({ ...c }))),
      spendByCode: () => {
        if (!this.wsUsage) return Promise.resolve(null);
        const by: Record<string, { code: string; calls: number; ok_calls: number; input_tokens: number; output_tokens: number; cost_usd: number; last_ts: string | null }> = {};
        for (const u of this.wsUsage) {
          const s = by[u.code] ??= { code: u.code, calls: 0, ok_calls: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0, last_ts: null };
          s.calls++; if (u.status === 200) s.ok_calls++;
          s.input_tokens += u.input_tokens; s.output_tokens += u.output_tokens; s.cost_usd += u.cost_usd;
          if (!s.last_ts || u.ts > s.last_ts) s.last_ts = u.ts;
        }
        return Promise.resolve(Object.values(by));
      },
      recent: (n) => Promise.resolve(this.wsUsage ? [...this.wsUsage].reverse().slice(0, n) : null),
      setCap: (code, cap) => {
        const c = this.wsCodes.find((c) => c.code === code);
        if (c) c.max_ai_calls = cap;
        return Promise.resolve(!!c);
      },
    };
  }
}

export const SAMPLE_TASKS = JSON.stringify([
  { task: "Reconcile ledgers", type: "automate", why: "Rule-based matching", time: 30, value: 10 },
  { task: "Draft commentary", type: "augment", why: "AI drafts, human edits", time: 30, value: 30 },
  { task: "Brief the board", type: "human", why: "Judgement and trust", time: 40, value: 60 },
]);

// A fake model that records what it was asked and answers per kind.
export function fakeModel(log: { model: string; maxTokens: number; prompt: string }[]): CallModel {
  return (a) => {
    log.push(a);
    const n = (a.prompt.match(/^\d+\. /gm) || []).length;
    const text = a.prompt.includes("You are the margin sparring partner") ? marginReply() : a.prompt.includes("You are a sparring partner") ? floodReply(a.prompt) : a.prompt.includes("Give a second opinion")
      ? JSON.stringify({
        tasks: Array.from({ length: n }, (_, k) => ({ i: k + 1, type: ["automate", "augment", "human"][k % 3], time: 10, value: 10, why: "fake view" })),
        disagreements: [{ i: 1, point: "This takes judgement you are underrating." }],
        summary: "More of this role is exposed than you think.",
      })
      : a.prompt.includes("JSON array") ? SAMPLE_TASKS : "Fiscal support arrived fast; inflation is building with a lag.";
    return Promise.resolve({ text, stopReason: "end_turn", inputTokens: 400, outputTokens: 600 });
  };
}

// A reply in elpis.margin's contract: one JSON object, fenced, as models often send it.
function marginReply(): string {
  const keys = ["escape", "speed", "profit_moving", "complements", "demand"];
  return "```json\n" + JSON.stringify({
    restatement: "Our margin rests on a scarce position, because a rival needs the same slots; a competent rival needs about [unknown] months to secure them.",
    items: keys.map((key, k) => ({
      key, verdict: ["specific", "vague", "missing"][k % 3], challenge: "Fake: what would a rival do first?",
      test: "Fake: ask one buyer to pay for a pilot within 90 days.", proof: "Fake: a signed purchase order.",
    })),
    weakest: "Fake: demand, because nobody has paid yet.",
    next_step: "Fake: ask for a paid pilot this week. Owner: the commercial lead.",
  }) + "\n```";
}

// A reply in 08's contract: prose under five headings, then the json block.
function floodReply(prompt: string): string {
  const section = (h: string, next: string) => prompt.split(h + "\n")[1].split("\n\n" + next)[0];
  const acts = section("The flood:", "The wall:").split("\n").filter((l) => /^\d+\. /.test(l));
  const cards = section("The wall:", "The way out:").split("\n").filter((l) => /^\d+\. /.test(l));
  const hz = ["already flooding", "under 3 years", "3 to 7 years", "resists"];
  return `## 1. The flood\nScheduling is further along than you think.\n\n## 2. What they kept human\nPreference, not constraint.\n\n## 3. The wall\nThe tax benefit is not yours.\n\n## 4. The way out\nIt follows, but the move is vague.\n\n## 5. The one thing\nOwn the network.\n\n\`\`\`json\n` +
    JSON.stringify({
      activities: acts.map((_, k) => ({ i: k + 1, horizon: hz[k % 4], why: "fake view" })),
      wall: cards.map((_, k) => ({ i: k + 1, bound: k % 2 === 0, note: "fake note" })),
      summary: "The margin sits with the network.",
    }) + "\n\`\`\`";
}

// six_moves_docs, with the same optimistic-write rule as the function's SQL.
import type { Doc, DocStore } from "../supabase/functions/six-moves/handler.ts";
// Postgres keeps the fields of a jsonb value in its own order: shorter names first, then alphabetical.
// The store does the same, so a check that depends on the order fails here and not in a class.
function jsonb(v: any): any {
  if (Array.isArray(v)) return v.map(jsonb);
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.keys(v).filter((k) => v[k] !== undefined).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map((k) => [k, jsonb(v[k])]));
}
export class MemDocs implements DocStore {
  rows = new Map<string, Doc>();
  all() { return Promise.resolve([...this.rows.values()].map((d) => structuredClone(d))); }
  get(id: string) { const d = this.rows.get(id); return Promise.resolve(d ? structuredClone(d) : null); }
  insertIfAbsent(id: string, data: unknown) {
    if (this.rows.has(id)) return Promise.resolve(false);
    this.rows.set(id, { id, data: jsonb(structuredClone(data)), version: 1 });
    return Promise.resolve(true);
  }
  updateIfVersion(id: string, data: unknown, base: number) {
    const d = this.rows.get(id);
    if (!d || d.version !== base) return Promise.resolve(false);
    this.rows.set(id, { id, data: jsonb(structuredClone(data)), version: base + 1 });
    return Promise.resolve(true);
  }
  remove(id: string) { this.rows.delete(id); return Promise.resolve(); }
  clear() { this.rows.clear(); return Promise.resolve(); }
}
