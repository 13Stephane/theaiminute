// Constellation in the control room: only ADMIN_EMAIL reads or changes it.

import { assert, assertAlmostEquals, assertEquals } from "jsr:@std/assert@1";
import { handleAdmin } from "../supabase/functions/admin/handler.ts";
import { MemDb } from "./memstore.ts";
import { MemConstellation } from "./constellation_memdb.ts";

const ADMIN = "admin@example.com";
const SESSIONS: Record<string, string> = { "jwt-admin": ADMIN, "jwt-other": "student@example.com" };
const NOW = new Date("2026-12-21T12:00:00Z");

function setup() {
  const blog = new MemDb();
  const cn = new MemConstellation();
  cn.ctl.enabled = false;
  cn.ctl.monthly_cap_usd = 0;
  const send = (jwt: string | null, body: unknown) =>
    handleAdmin(
      new Request("https://x/functions/v1/admin", {
        method: "POST",
        headers: { origin: "https://www.theaiminute.blog", "content-type": "application/json", ...(jwt ? { authorization: "Bearer " + jwt } : {}) },
        body: JSON.stringify(body),
      }),
      {
        db: { ...blog.admin(), constellation: cn.admin() }, adminEmail: ADMIN, pepper: "p", dev: false,
        userEmail: (jwt) => Promise.resolve(SESSIONS[jwt] ?? null), now: () => NOW,
      },
    );
  const row = (ts: string, kind: "ask" | "filings", status: number, cost: number, o: Record<string, number | string> = {}) =>
    cn.rows.push({
      id: cn.rows.length + 1, ts, kind, ticker: "AMZN", device: "d", status, reason: null, model: kind === "ask" ? "claude-opus-5-5" : null,
      input_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0, output_tokens: 0, cost_usd: cost, latency_ms: 1,
      rate_card: "2026-12-21", inputs: null, ...o,
    });
  return { cn, send, row };
}

Deno.test("another address or no session cannot read or change Constellation", async () => {
  const { cn, send } = setup();
  for (const jwt of ["jwt-other", null]) {
    for (const body of [{ action: "constellation" }, { action: "constellation_set", enabled: true, monthly_cap_usd: 999 }]) {
      assertEquals((await send(jwt, body)).status, 403);
    }
  }
  assertEquals([cn.ctl.enabled, cn.ctl.monthly_cap_usd], [false, 0]);
});

Deno.test("the admin switches Ask on and sets the cap; bad values change nothing", async () => {
  const { cn, send } = setup();
  let res = await send("jwt-admin", { action: "constellation_set", enabled: true, monthly_cap_usd: 25.555 });
  assertEquals(res.status, 200);
  const b = (await res.json()).constellation;
  assertEquals([b.control.enabled, b.control.monthly_cap_usd, cn.ctl.updated_by], [true, 25.56, ADMIN]);
  for (const bad of [{ monthly_cap_usd: -1 }, { monthly_cap_usd: 5000 }, { monthly_cap_usd: "10" }, { enabled: "yes" }, {}]) {
    res = await send("jwt-admin", { action: "constellation_set", ...bad });
    assertEquals(res.status, 400);
  }
  assertEquals([cn.ctl.enabled, cn.ctl.monthly_cap_usd], [true, 25.56]);
});

Deno.test("the month's spend, per-question cost, cache saving, and the 80% alert", async () => {
  const { cn, send, row } = setup();
  cn.ctl.monthly_cap_usd = 0.1;
  row("2026-12-02T10:00:00Z", "filings", 200, 0);
  row("2026-12-02T10:01:00Z", "ask", 200, 0.0526, { input_tokens: 150, cache_write_tokens: 8000, output_tokens: 600 });
  row("2026-12-02T10:02:00Z", "ask", 200, 0.0168, { input_tokens: 800, cache_read_tokens: 8000, output_tokens: 600 });
  row("2026-12-02T10:03:00Z", "ask", 429, 0);
  row("2026-11-30T23:59:00Z", "ask", 200, 1); // last month: not in December's spend
  const b = (await (await send("jwt-admin", { action: "constellation" })).json()).constellation;
  assertEquals(b.month, "2026-12");
  assertAlmostEquals(b.cap.spend_usd, 0.0694, 1e-9);
  assertEquals([b.cap.alert, b.cap.reached], [false, false]);
  assertEquals(b.totals.questions, 2);
  assertAlmostEquals(b.totals.per_question_usd, 0.0347, 1e-9);
  assertEquals(b.totals.filings_fetches, 1);
  // 8,000 read at $0.20 instead of $4, less 8,000 written at $5 instead of $4
  assertAlmostEquals(b.totals.cache_saving_usd, (8000 * 3.8 - 8000 * 1) / 1e6, 1e-12);
  assertEquals(b.rate_card.version, "2026-12-21");
  assert(b.rate_card.usd_per_million_tokens["claude-opus-5-5"]);

  row("2026-12-03T09:00:00Z", "ask", 200, 0.02);
  const c = (await (await send("jwt-admin", { action: "constellation" })).json()).constellation;
  assertEquals([c.cap.alert, c.cap.reached], [true, false]);
});

Deno.test("an earlier month is shown, while the cap still reads this month", async () => {
  const { cn, send, row } = setup();
  cn.ctl.monthly_cap_usd = 5;
  row("2026-11-10T10:00:00Z", "ask", 200, 1.5);
  row("2026-12-10T10:00:00Z", "ask", 200, 0.25);
  const b = (await (await send("jwt-admin", { action: "constellation", month: "2026-11" })).json()).constellation;
  assertEquals([b.month, b.totals.cost_usd, b.cap.spend_usd], ["2026-11", 1.5, 0.25]);
  assertEquals((await send("jwt-admin", { action: "constellation", month: "2026-13" })).status, 400);
});

Deno.test("the blog's own actions are untouched", async () => {
  const { send } = setup();
  const b = await (await send("jwt-admin", { action: "state" })).json();
  assert("control" in b && "spend" in b && !("constellation" in b));
});
