// Edge Function `after-game`. Deployed public (verify_jwt = false); the
// facilitator, session and personal codes are the authentication.
// Tables: supabase/migrations/20261230120000_after_game.sql.
// Without secrets of its own it uses The Prepared Plant's facilitator code and origins.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type Answer, type Db, handle, type Session } from "./handler.ts";
import { serverKey } from "../_shared/keys.ts";

const URL_ = Deno.env.get("SUPABASE_URL");
const SERVICE = serverKey();

function supabaseDb(url: string, key: string): Db {
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const S = () => sb.from("after_game_sessions"), A = () => sb.from("after_game_answers");
  const must = <T>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data; };
  return {
    async sessions() { return (must(await S().select("*")) ?? []) as Session[]; },
    async addSession(s) { must(await S().insert(s)); },
    async setLaterOn(id, day) { must(await S().update({ later_on: day }).eq("id", id)); },
    async removeSession(id) { must(await S().delete().eq("id", id)); },
    async answers(id) { return (must(await A().select("*").eq("session_id", id)) ?? []) as Answer[]; },
    async saveAnswer(id, person, patch) { must(await A().upsert({ ...patch, session_id: id, person }, { onConflict: "session_id,person" })); },
    async removeAnswer(id, person) { return (must(await A().delete().eq("session_id", id).eq("person", person).select("person")) ?? []).length; },
  };
}
const db = URL_ && SERVICE ? supabaseDb(URL_, SERVICE) : null;
const env = (k: string) => Deno.env.get("AFTER_GAME_" + k) || Deno.env.get("PREPARED_PLANT_" + k) || "";

Deno.serve((req) => handle(req, { db, facilitatorCode: env("FACILITATOR_CODE"), pepper: Deno.env.get("CLASS_CODE_PEPPER") ?? "", allowedOrigins: env("ALLOWED_ORIGINS") }));
