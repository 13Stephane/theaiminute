// The control room's function: only ADMIN_EMAIL can read or change anything.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { handleAdmin } from "../supabase/functions/admin/handler.ts";
import { deriveCode } from "../supabase/functions/_shared/classcode.ts";
import { MemDb } from "./memstore.ts";

const ADMIN = "admin@example.com";
const SESSIONS: Record<string, string> = { "jwt-admin": ADMIN, "jwt-other": "student@example.com", "jwt-upper": ADMIN.toUpperCase() };

function setup() {
  const db = new MemDb();
  const send = (jwt: string | null, body: unknown, origin = "https://www.theaiminute.blog") =>
    handleAdmin(
      new Request("https://x/functions/v1/admin", {
        method: "POST",
        headers: { origin, "content-type": "application/json", ...(jwt ? { authorization: "Bearer " + jwt } : {}) },
        body: JSON.stringify(body),
      }),
      {
        db: db.admin(), adminEmail: ADMIN, pepper: "test-pepper", dev: false,
        userEmail: (jwt) => Promise.resolve(SESSIONS[jwt] ?? null),
      },
    );
  return { db, send };
}

Deno.test("another address, no session, or the anon key cannot change anything", async () => {
  const { db, send } = setup();
  const before = JSON.stringify(db.ctl);
  for (const jwt of ["jwt-other", null, "anon-key-jwt"]) {
    for (const body of [
      { action: "set", enabled: false, budget_usd: 999 },
      { action: "rotate_code" },
      { action: "reset_budget" },
      { action: "state" },
    ]) {
      const res = await send(jwt, body);
      assertEquals(res.status, 403);
      const b = await res.json();
      assertEquals(b.code, undefined);
    }
  }
  assertEquals(JSON.stringify(db.ctl), before);
});

Deno.test("the admin can switch, set the window and budget, reset, rotate", async () => {
  const { db, send } = setup();
  const opens = "2026-10-05T06:30:00.000Z", closes = "2026-10-05T14:30:00.000Z";
  let res = await send("jwt-admin", { action: "set", enabled: false, opens_at: opens, closes_at: closes, budget_usd: 7.5 });
  assertEquals(res.status, 200);
  let b = await res.json();
  assertEquals([b.control.enabled, b.control.opens_at, b.control.closes_at, b.control.budget_usd], [false, opens, closes, 7.5]);
  assertEquals(b.status, { live: false, reason: "off" });
  assertEquals(b.control.updated_by, ADMIN);
  assertEquals(b.control.class_code_salt, undefined); // the salt never leaves the server

  const code1 = b.code;
  assertEquals(code1, await deriveCode("test-pepper", db.ctl.class_code_salt));
  b = await (await send("jwt-admin", { action: "rotate_code" })).json();
  assert(/^[A-Z2-9]{6}$/.test(b.code));
  assert(b.code !== code1);

  const since = db.ctl.budget_since;
  b = await (await send("jwt-upper", { action: "reset_budget" })).json(); // email match ignores case
  assert(b.control.budget_since > since);
  assertEquals(Array.isArray(b.log) && Array.isArray(b.by_artifact), true);
});

Deno.test("admin input is validated", async () => {
  const { send } = setup();
  for (const body of [
    { action: "set", enabled: "yes" },
    { action: "set", budget_usd: -1 },
    { action: "set", opens_at: "tomorrow-ish" },
    { action: "set" },
    { action: "drop_tables" },
  ]) assertEquals((await send("jwt-admin", body)).status, 400, JSON.stringify(body));
});

Deno.test("admin from a disallowed origin: 403", async () => {
  const { send } = setup();
  assertEquals((await send("jwt-admin", { action: "state" }, "https://evil.example")).status, 403);
});

// ── workshop tools in the control room ─────────────────────────────────────
const WS_CODE = (code: string, over: Record<string, unknown> = {}) => ({
  code, label: "Table " + code, space: "bright-" + code.toLowerCase(), active: true,
  expires_at: new Date(Date.now() + 864e5).toISOString(), ai_calls: 0, max_ai_calls: 130,
  created_at: new Date(0).toISOString(), ...over,
});

Deno.test("workshop: only the admin can read or change the workshop codes", async () => {
  const { db, send } = setup();
  db.wsCodes = [WS_CODE("ABC234")];
  for (const jwt of ["jwt-other", null]) {
    for (const body of [{ action: "workshop" }, { action: "workshop_set", code: "ABC234", max_ai_calls: 999 }]) {
      const res = await send(jwt, body);
      assertEquals(res.status, 403);
      assertEquals((await res.json()).workshop, undefined);
    }
  }
  assertEquals(db.wsCodes[0].max_ai_calls, 130);
});

Deno.test("workshop: calls and dollars per code, and the cap can be changed", async () => {
  const { db, send } = setup();
  db.wsCodes = [WS_CODE("ABC234", { ai_calls: 3 }), WS_CODE("XYZ789", { active: false })];
  const ts = new Date().toISOString();
  db.wsUsage = [
    { ts, code: "ABC234", status: 200, input_tokens: 1000, output_tokens: 500, cost_usd: 0.007, latency_ms: 900 },
    { ts, code: "ABC234", status: 200, input_tokens: 2000, output_tokens: 1000, cost_usd: 0.014, latency_ms: 900 },
    { ts, code: "ABC234", status: 502, input_tokens: 1000, output_tokens: 100, cost_usd: 0.003, latency_ms: 900 },
  ];
  let res = await send("jwt-admin", { action: "workshop" });
  assertEquals(res.status, 200);
  let w = (await res.json()).workshop;
  assertEquals(w.usage_log_ready, true);
  const a = w.codes.find((c: { code: string }) => c.code === "ABC234");
  assertEquals([a.ai_calls, a.max_ai_calls, a.logged_calls, a.ok_calls, a.input_tokens, a.output_tokens], [3, 130, 3, 2, 4000, 1600]);
  assertEquals(Math.round(a.cost_usd * 1e6), 24000);
  assertEquals(Math.round(w.total_usd * 1e6), 24000);
  assertEquals(w.codes.find((c: { code: string }) => c.code === "XYZ789").live, false);
  assertEquals(w.log.length, 3);

  res = await send("jwt-admin", { action: "workshop_set", code: "abc234", max_ai_calls: 200 });
  assertEquals(res.status, 200);
  w = (await res.json()).workshop;
  assertEquals(w.codes.find((c: { code: string }) => c.code === "ABC234").max_ai_calls, 200);
  assertEquals(db.wsCodes[0].max_ai_calls, 200);
  assertEquals(db.ctl.updated_by, null); // the blog's live-AI control is untouched
});

Deno.test("workshop: input is validated, unknown codes are refused", async () => {
  const { db, send } = setup();
  db.wsCodes = [WS_CODE("ABC234")];
  for (const body of [
    { action: "workshop_set", code: "ABC234", max_ai_calls: -1 },
    { action: "workshop_set", code: "ABC234", max_ai_calls: 1001 },
    { action: "workshop_set", code: "ABC234", max_ai_calls: 2.5 },
    { action: "workshop_set", code: "ABC234", max_ai_calls: "200" },
    { action: "workshop_set", code: "ab'; drop", max_ai_calls: 10 },
    { action: "workshop_set", code: "NOPE99", max_ai_calls: 10 },
  ]) assertEquals((await send("jwt-admin", body)).status, 400, JSON.stringify(body));
  assertEquals(db.wsCodes[0].max_ai_calls, 130);
});

Deno.test("workshop: before the cost log exists, codes and calls still show", async () => {
  const { db, send } = setup();
  db.wsCodes = [WS_CODE("ABC234", { ai_calls: 7 })];
  db.wsUsage = null;
  const w = (await (await send("jwt-admin", { action: "workshop" })).json()).workshop;
  assertEquals(w.usage_log_ready, false);
  assertEquals([w.codes[0].ai_calls, w.codes[0].cost_usd, w.log.length], [7, 0, 0]);
});
