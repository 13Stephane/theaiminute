// Edge Function `prepared-plant`: the game server for The Prepared Plant.
// Deployed public (verify_jwt = false); the facilitator, room and team codes
// are the authentication. Tables: supabase/migrations/20261127120000_prepared_plant.sql.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type Db, handle, KEYS, type Row, type Table } from "./handler.ts";
import { serverKey } from "../_shared/keys.ts";

const URL_ = Deno.env.get("SUPABASE_URL");
const SERVICE = serverKey();

function supabaseDb(url: string, serviceKey: string): Db {
  const sb = createClient(url, serviceKey, { auth: { persistSession: false } });
  const from = (t: Table) => sb.from("prepared_plant_" + t);
  const must = <T>(r: { data: T; error: unknown }) => {
    if (r.error) throw r.error;
    return r.data;
  };
  return {
    async select(t, where) {
      return (must(await from(t).select("*").match(where as Record<string, string>)) ?? []) as Row[];
    },
    async insert(t, row) {
      must(await from(t).insert(row));
    },
    async upsert(t, row) {
      must(await from(t).upsert(row, { onConflict: KEYS[t].join(",") }));
    },
    async update(t, where, patch) {
      const rows = must(await from(t).update(patch).match(where as Record<string, string>).select(KEYS[t][0]));
      return (rows ?? []).length;
    },
    // deleting a room takes its rows in every other table with it (on delete cascade)
    async remove(t, where) {
      if (!Object.keys(where).length) throw new Error("remove needs a key");
      const rows = must(await from(t).delete().match(where as Record<string, string>).select(KEYS[t][0]));
      return (rows ?? []).length;
    },
  };
}

const db = URL_ && SERVICE ? supabaseDb(URL_, SERVICE) : null;

Deno.serve((req) =>
  handle(req, {
    db,
    facilitatorCode: Deno.env.get("PREPARED_PLANT_FACILITATOR_CODE") ?? "",
    pepper: Deno.env.get("CLASS_CODE_PEPPER") ?? "",
    allowedOrigins: Deno.env.get("PREPARED_PLANT_ALLOWED_ORIGINS") ?? "",
  })
);
