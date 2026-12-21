// An in-memory constellation_lenses table, for the tests and the dev server.

import type { LensDb, LensRow } from "../supabase/functions/admin/lenses.ts";
import type { ApprovedLenses } from "../supabase/functions/constellation/handler.ts";

const clone = <T>(x: T): T => structuredClone(x);

export class MemLenses {
  rows: LensRow[] = [];
  usage: Record<string, unknown>[] = [];
  spend = 0;
  capUsd = 10;
  private next = 1;
  db(): LensDb {
    return {
      list: (t, n) => Promise.resolve(this.rows.filter((r) => !t || r.ticker === t).reverse().slice(0, n)),
      get: (id) => Promise.resolve(clone(this.rows.find((r) => r.id === id) ?? null)),
      maxVersion: (t) => Promise.resolve(Math.max(0, ...this.rows.filter((r) => r.ticker === t).map((r) => r.version))),
      insert: (row) => {
        const id = this.next++;
        this.rows.push({
          content: null, derived: null, gate: { errors: [], warnings: [] }, sources: [], peers: [], model: null, cost_usd: 0,
          error: null, based_on: null, created_at: new Date().toISOString(), created_by: null, approved_at: null, approved_by: null,
          schema: "constellation.lenses.v1", ...row, id,
        } as LensRow);
        return Promise.resolve(id);
      },
      update: (id, patch) => { Object.assign(this.rows.find((r) => r.id === id)!, patch); return Promise.resolve(); },
      approve: (id, by) => {
        const r = this.rows.find((x) => x.id === id)!;
        this.rows.filter((x) => x.ticker === r.ticker && x.status === "approved").forEach((x) => (x.status = "superseded"));
        Object.assign(r, { status: "approved", approved_by: by, approved_at: new Date().toISOString() });
        return Promise.resolve();
      },
      monthSpend: () => Promise.resolve(this.spend),
      cap: () => Promise.resolve(this.capUsd),
      logUsage: (row) => { this.usage.push(row); return Promise.resolve(); },
      cachedSnapshot: () => Promise.resolve(null),
    };
  }
}

export function approvedOf(mem: MemLenses, ticker: string): ApprovedLenses | null {
  const r = mem.rows.find((x) => x.ticker === ticker && x.status === "approved");
  return r ? clone({ ...r, gate: { warnings: r.gate.warnings }, approved_at: r.approved_at! } as unknown as ApprovedLenses) : null;
}
