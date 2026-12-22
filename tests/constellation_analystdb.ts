// An in-memory analyst store for the tests and the local server.
import type { AnalystDb, AnalystView } from "../supabase/functions/admin/analyst.ts";

export class MemAnalyst {
  rows: AnalystView[] = [];
  #next = 1;
  db(): AnalystDb {
    return {
      list: (n) => Promise.resolve(this.rows.slice(0, n)),
      insert: (row) => { this.rows.push({ ...row, id: this.#next++ }); return Promise.resolve(); },
      remove: (id) => { this.rows = this.rows.filter((r) => r.id !== id); return Promise.resolve(); },
    };
  }
  publicRows(ticker: string) {
    return this.rows.filter((r) => r.ticker === ticker).map(({ id: _i, ticker: _t, created_at: _c, created_by: _b, ...r }) => r);
  }
}
