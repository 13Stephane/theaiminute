// An in-memory ratings store for the tests and the local server.
import type { Rating, RatingsDb } from "../supabase/functions/admin/ratings.ts";

export class MemRatings {
  rows: Rating[] = [];
  #next = 1;
  db(): RatingsDb {
    return {
      list: (ticker, n) => Promise.resolve(this.rows.filter((r) => !ticker || r.ticker === ticker).slice(0, n)),
      insert: (row) => { this.rows.push({ ...row, id: this.#next++ }); return Promise.resolve(); },
      remove: (id) => { this.rows = this.rows.filter((r) => r.id !== id); return Promise.resolve(); },
    };
  }
  publicRows(tickers: string[]) {
    return this.rows.filter((r) => tickers.includes(r.ticker)).map(({ id: _i, created_at: _c, created_by: _b, ...r }) => r);
  }
}
