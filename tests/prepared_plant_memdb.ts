// In-memory stand-in for the prepared_plant_* tables, mirroring
// supabase/migrations/20261127120000_prepared_plant.sql: the same primary keys,
// insert refuses a duplicate key, events_log ids count up. Rows are copied in
// and out, as JSON through PostgREST would be.

import { type Db, KEYS, type Row, type Table } from "../supabase/functions/prepared-plant/handler.ts";

// Postgres keeps the fields of a jsonb value in its own order: shorter names first, then alphabetical.
const inPgOrder = (_: string, v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))) : v;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x, inPgOrder));

export class MemPlantDb implements Db {
  tables: Record<string, Row[]> = {};
  nextId = 1;
  reads = 0;

  private rows(t: Table) {
    return (this.tables[t] ??= []);
  }
  private matches(r: Row, where: Row) {
    return Object.entries(where).every(([k, v]) => r[k] === v);
  }
  private keyOf(t: Table, r: Row) {
    return JSON.stringify(KEYS[t].map((k) => r[k]));
  }

  select(t: Table, where: Row) {
    this.reads++;
    return Promise.resolve(this.rows(t).filter((r) => this.matches(r, where)).map(copy));
  }
  insert(t: Table, row: Row) {
    const r = copy(row);
    if (t === "events_log") r.id = this.nextId++;
    if (this.rows(t).some((x) => this.keyOf(t, x) === this.keyOf(t, r))) throw new Error(`duplicate key in ${t}`);
    this.rows(t).push(r);
    return Promise.resolve();
  }
  upsert(t: Table, row: Row) {
    const r = copy(row), i = this.rows(t).findIndex((x) => this.keyOf(t, x) === this.keyOf(t, r));
    if (i >= 0) this.rows(t)[i] = r;
    else this.rows(t).push(r);
    return Promise.resolve();
  }
  update(t: Table, where: Row, patch: Row) {
    let n = 0;
    for (const r of this.rows(t)) {
      if (this.matches(r, where)) {
        Object.assign(r, copy(patch));
        n++;
      }
    }
    return Promise.resolve(n);
  }
  remove(t: Table, where: Row) {
    if (!Object.keys(where).length) throw new Error("remove needs a key");
    const gone = this.rows(t).filter((r) => this.matches(r, where));
    this.tables[t] = this.rows(t).filter((r) => !gone.includes(r));
    // on delete cascade from rooms
    if (t === "rooms") for (const r of gone) for (const k of Object.keys(this.tables)) this.tables[k] = this.tables[k].filter((x) => x.room_id !== r.id);
    return Promise.resolve(gone.length);
  }
}
