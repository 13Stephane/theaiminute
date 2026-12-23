// In-memory stand-in for the after_game_* tables. Rows are copied in and out.
import type { Answer, Db, Session } from "../supabase/functions/after-game/handler.ts";
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
export class MemAfterDb implements Db {
  s: Session[] = [];
  a: Answer[] = [];
  sessions() { return Promise.resolve(copy(this.s)); }
  addSession(s: Session) { this.s.push(copy(s)); return Promise.resolve(); }
  setLaterOn(id: string, day: string) { for (const s of this.s) if (s.id === id) s.later_on = day; return Promise.resolve(); }
  removeSession(id: string) { this.s = this.s.filter((s) => s.id !== id); this.a = this.a.filter((a) => a.session_id !== id); return Promise.resolve(); }
  answers(id: string) { return Promise.resolve(copy(this.a.filter((a) => a.session_id === id))); }
  saveAnswer(id: string, person: string, patch: Partial<Answer>) {
    let r = this.a.find((a) => a.session_id === id && a.person === person);
    if (!r) this.a.push(r = { session_id: id, person, same_day: null, did: null, later: null });
    Object.assign(r, copy(patch));
    return Promise.resolve();
  }
  removeAnswer(id: string, person: string) { const n = this.a.length; this.a = this.a.filter((a) => a.session_id !== id || a.person !== person); return Promise.resolve(n - this.a.length); }
}
