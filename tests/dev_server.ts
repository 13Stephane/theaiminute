// Local stand-in for the whole setup, for trying the pages in a browser:
//   /ai, /ai/status     the real gate (supabase/functions/ai/gate.ts), in-memory db
//   /admin-fn           the real admin handler; sessions "dev-admin" and "dev-other"
//                       (with sample workshop codes; WS_NO_LOG=1: as before workshop_ai_usage.sql is run)
//   /_dev/control?...   flip the switch, window, budget, without the control room
//   /_dev/usage         the usage rows
//   /constellation/status, /filings/:ticker, /lookup, /ask
//                       the real Constellation handler, in-memory tables, the live SEC
//                       (SEC_USER_AGENT must be set); fake model unless REAL=1
//   /_dev/constellation the Constellation usage rows
//   /constellation/lenses/:ticker  approved lens records; AMZN is seeded with the test sample.
//                       The control room drafts with a fake model (the sample, after a pause) unless REAL=1.
//   /prepared-plant/... the real Prepared Plant handler, in-memory tables; facilitator code "dev-facilitator"
//   /six-moves/...      the real Six Moves handler, in-memory docs, a fake game master; console code "dev-facilitator",
//                       team codes on the console once the game is set up
//   /_dev/plant-demo    a sealed six-team room with round 1 open (?setup: before sealing opens round 1); prints the codes
//                       ?done[=n]: golden game n (0) played to 2040, with made-up estimates, facts and taps, for the debrief
//   everything else     the site's files; ?live points AI_URL at /ai, ?offline empties it
//                       (and points the Prepared Plant pages' API_URL at /prepared-plant)
//                       (and the Constellation console's CN_URL at /constellation: /constellation/?live)
// The model is a fake unless REAL=1 and ANTHROPIC_API_KEY are set.
//
//   deno run --allow-net --allow-read --allow-env --allow-run=git tests/dev_server.ts

import { handle } from "../supabase/functions/ai/gate.ts";
import { handleAdmin } from "../supabase/functions/admin/handler.ts";
import { deriveCode } from "../supabase/functions/_shared/classcode.ts";
import { fakeModel, MemDb } from "./memstore.ts";
import type { CallModel } from "../supabase/functions/ai/gate.ts";
import { handle as handlePlant } from "../supabase/functions/prepared-plant/handler.ts";
import { MemPlantDb } from "./prepared_plant_memdb.ts";
import { GOLDEN, playGolden } from "./prepared_plant_play.ts";
import { handle as handleConstellation, type StreamModel } from "../supabase/functions/constellation/handler.ts";
import { final, MemConstellation } from "./constellation_memdb.ts";
import { publishedOf, MemLenses } from "./constellation_lensdb.ts";
import { MemRatings } from "./constellation_ratingsdb.ts";
import { MemAnalyst } from "./constellation_analystdb.ts";
import { sampleLenses } from "./constellation_lens_sample.ts";
import { derive, gate } from "../supabase/functions/constellation/lenses.ts";
import type { DraftModel } from "../supabase/functions/constellation/reader.ts";
import { handle as handleSixMoves } from "../supabase/functions/six-moves/handler.ts";
import { MemDocs } from "./memstore.ts";

const PORT = Number(Deno.env.get("PORT") ?? 8787);
const ROOT = new URL("..", import.meta.url).pathname;
const PEPPER = "dev-pepper";
const db = new MemDb();
db.ctl.budget_since = new Date().toISOString();
// a few workshop codes and calls for the control room's workshop card
{
  const day = new Date(Date.now() + 864e5).toISOString(), t = (m: number) => new Date(Date.now() - m * 60e3).toISOString();
  const c = (code: string, label: string, ai_calls: number, max_ai_calls: number, active = true, expires_at = day) =>
    ({ code, label, space: "bright-" + code.toLowerCase(), active, expires_at, ai_calls, max_ai_calls, created_at: t(600) });
  db.wsCodes = [c("BRT4K2", "Table 1", 42, 130), c("BRT7QX", "Table 2", 130, 130), c("BRT9MZ", "Table 3", 3, 130, false), c("OLD234", "Pilot", 12, 60, true, t(60))];
  const u = (code: string, m: number, status: number, i: number, o: number) =>
    ({ ts: t(m), code, status, input_tokens: i, output_tokens: o, cost_usd: Math.round(i * 2 + o * 10) / 1e6, latency_ms: 4200 });
  db.wsUsage = [u("BRT4K2", 50, 200, 3100, 1400), u("BRT7QX", 30, 200, 4200, 2100), u("BRT7QX", 20, 502, 4000, 300), u("BRT4K2", 5, 200, 2900, 1700)];
  if (Deno.env.get("WS_NO_LOG") === "1") db.wsUsage = null;
}

const plantDb = new MemPlantDb();
const cnDb = new MemConstellation();
// The fake streams a canned answer in pieces, with citations the console links to the tables.
const FAKE_ANSWER = [
  "A fake answer from the dev server; set REAL=1 for Claude. ",
  "ROIC was 19.4% [M FY2025 ROIC] on net sales of 716,924 [IS FY2025 Net sales]. ",
  "Capital grew faster than profit: purchases of property and equipment were 131,819 [CF FY2025 Purchases of property and equipment] ",
  "against cash from operations of 139,514 [CF FY2025 Cash from operations].\n\n",
  "A citation the page cannot find shows dashed: [BS FY2019 Goodwill].",
];
let cnModel: StreamModel = async function* () {
  for (const t of FAKE_ANSWER) { await new Promise((r) => setTimeout(r, 250)); yield { type: "text", text: t }; }
  yield { type: "final", final: final() };
};
if (Deno.env.get("REAL") === "1") {
  // the same adapter the deployed function uses
  const { default: Anthropic } = await import("npm:@anthropic-ai/sdk@0.131.0");
  const client = new Anthropic();
  cnModel = async function* (r) {
    const stream = client.beta.messages.stream({
      model: r.model, max_tokens: r.maxTokens, output_config: { effort: r.effort as "medium" },
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      system: [{ type: "text", text: r.instructions }, { type: "text", text: r.packet, cache_control: { type: "ephemeral" } }],
      messages: r.messages,
    });
    for await (const ev of stream) if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") yield { type: "text", text: ev.delta.text };
    const m = await stream.finalMessage();
    yield { type: "final", final: final({
      model: m.model, stopReason: m.stop_reason, stopCategory: m.stop_details?.category ?? null,
      usage: { input: m.usage.input_tokens, output: m.usage.output_tokens, cacheWrite: m.usage.cache_creation_input_tokens ?? 0, cacheRead: m.usage.cache_read_input_tokens ?? 0 },
    }) };
  };
}
const sixDocs = new MemDocs();

let callModel: CallModel = fakeModel([]);
if (Deno.env.get("REAL") === "1") {
  const { default: Anthropic } = await import("npm:@anthropic-ai/sdk@0.131.0");
  const client = new Anthropic();
  callModel = async ({ model, maxTokens, effort, prompt }) => {
    const msg = await client.messages.create({
      model, max_tokens: maxTokens, output_config: { effort }, messages: [{ role: "user", content: prompt }],
    });
    return {
      text: msg.content.map((b) => (b.type === "text" ? b.text : "")).join("\n"),
      stopReason: msg.stop_reason, inputTokens: msg.usage.input_tokens, outputTokens: msg.usage.output_tokens,
    };
  };
}

const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript", json: "application/json", css: "text/css", png: "image/png", jpeg: "image/jpeg", jpg: "image/jpeg" };

// Lens records: the sample, approved for AMZN, so the page's lens stages can be seen.
const lensMem = new MemLenses();
const ratingMem = new MemRatings();
const analystMem = new MemAnalyst();
lensMem.capUsd = 25;
{
  const c = sampleLenses(), g = gate(c);
  await lensMem.db().insert({
    ticker: "AMZN", version: 1, status: "approved", content: c, derived: derive(c), gate: { ...g, warnings: ["Sample record for local testing: the judgments are illustrative."] },
    peers: ["WMT", "COST", "MSFT"], model: "claude-opus-5-5", cost_usd: 0.42, created_by: "admin@example.com",
    approved_at: new Date().toISOString(), approved_by: "admin@example.com",
    sources: [{ form: "10-K", accession: "0001018724-26-000004", date: "2026-02-06", url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0001018724&type=10-K", sections: [] }],
  });
}
const fakeDraft: DraftModel = async () => {
  await new Promise((r) => setTimeout(r, 4000));
  return { text: JSON.stringify(sampleLenses()), final: final({ usage: { input: 60_000, cacheWrite: 0, cacheRead: 0, output: 8_000 } }) };
};

Deno.serve({ port: PORT, hostname: "127.0.0.1" }, async (req) => {
  const url = new URL(req.url);
  if (url.pathname === "/ai" || url.pathname.startsWith("/ai/")) {
    return handle(req, { store: db, callModel, pepper: PEPPER, dev: true });
  }
  if (url.pathname === "/_dev/plant-demo") {
    // a six-team room, every team sealed, round 1 open: the codes come back
    const call = async (path: string, body: unknown, code = "dev-facilitator", team = "") =>
      (await handlePlant(new Request(url.origin + "/prepared-plant" + path, {
        method: "POST", headers: { "content-type": "application/json", "x-code": code, "x-team": team, Origin: url.origin }, body: JSON.stringify(body),
      }), { db: plantDb, facilitatorCode: "dev-facilitator", pepper: PEPPER, allowedOrigins: url.origin })).json();
    if (url.searchParams.has("done")) {
      const no = Number(url.searchParams.get("done")) || 0; // ?done=<n>: golden game n
      const g = await playGolden(GOLDEN.games[no]);
      const id = "done-" + Date.now().toString(36), rnd = (k: number) => (k * 37 + 11) % 100;
      let k = 0;
      for (const [t, rows] of Object.entries(g.db.tables)) {
        for (const row of rows) {
          plantDb.tables[t] ??= [];
          plantDb.tables[t].push({ ...row, ...(t === "rooms" ? { id, name: "Golden game " + no } : { room_id: id }) });
        }
      }
      plantDb.nextId = Math.max(plantDb.nextId, ...plantDb.tables.events_log.map((e) => Number(e.id) + 1));
      for (const team of plantDb.tables.teams.filter((t) => t.room_id === id)) {
        const seats = team.size === 3 ? ["tech", "ops", "market"] : ["tech", "ops", "market", "finance"];
        for (const r of [1, 2, 3]) {
          for (const s of seats) {
            await plantDb.upsert("estimates", { room_id: id, team_id: team.id, round: r, seat: s, value: rnd(k++), facts: [], at: "" });
            await plantDb.upsert("decision_taps", { room_id: id, team_id: team.id, round: r, seat: s, said: rnd(k++) > 30, asked: rnd(k++) > 50, agree: rnd(k++) > 40, at: "" });
          }
          const facts = plantDb.tables.memo_deals.filter((m) => m.room_id === id && m.team_id === team.id && m.round === r).flatMap((m) => (m.facts as { id: string }[]).map((f) => f.id));
          await plantDb.upsert("estimates", { room_id: id, team_id: team.id, round: r, seat: "team", value: rnd(k++), facts: facts.filter((_, j) => j % 3 === 0), at: "" });
        }
      }
      return Response.json({ room: id, facilitator: "dev-facilitator" });
    }
    const id = "demo-" + Date.now().toString(36);
    const demo: [string, string, number, string, string][] = [
      ["Table 1", "Halvoy", 4, "P3", "VCH"], ["Table 2", "Aldersund", 4, "P4", "DIS"], ["Table 3", "Fjordmark", 4, "P2", "ARC"],
      ["Table 4", "Nodula", 3, "P3", "DIS"], ["Table 5", "Grundstof", 4, "P9", "IP"], ["Table 6", "Methanor", 4, "P1", "IP"],
    ];
    const c = await call("/api/room/create", { id, name: "Demo room", seed: 5003, teams: demo.map(([name, company, size], i) => ({ id: "t" + (i + 1), name, company, size })) });
    for (const [i, [, , , path, stance]] of demo.entries()) await call("/api/team/seal", { path, stance }, c.codes.room, c.codes.teams["t" + (i + 1)]);
    if (!url.searchParams.has("setup")) await call("/api/round/open", { room: id });
    return Response.json({ room: id, facilitator: "dev-facilitator", codes: c.codes });
  }
  if (url.pathname.startsWith("/six-moves")) {
    const headers = new Headers(req.headers);
    if (!headers.get("Origin")) headers.set("Origin", url.origin);
    return handleSixMoves(new Request(req, { headers }), {
      docs: sixDocs, spend: db, hasKey: true, facilitatorCode: "dev-facilitator", pepper: PEPPER, allowedOrigins: url.origin,
      callModel: () => Promise.resolve({ ok: true, text: '{"story":"A fake game master.","lens":"l","question":"q?"}', inputTokens: 10, outputTokens: 10 }),
    });
  }
  if (url.pathname.startsWith("/prepared-plant")) {
    // same-origin GETs carry no Origin header; the pages on the site are cross-origin and always do
    const headers = new Headers(req.headers);
    if (!headers.get("Origin")) headers.set("Origin", url.origin);
    return handlePlant(new Request(req, { headers }), { db: plantDb, facilitatorCode: "dev-facilitator", pepper: PEPPER, allowedOrigins: url.origin });
  }
  // the function's routes; the rest of /constellation/ is the console page itself
  if (/^\/constellation\/(status|ask|lookup|ratings|analyst|filings\/[^/]+|lenses\/[^/]+)\/?$/.test(url.pathname) || (req.method === "OPTIONS" && url.pathname.startsWith("/constellation/"))) {
    // A browser sends no Origin on a same-origin GET; the function is cross-origin in
    // production, where it always gets one. Supply it here so the page works locally.
    const headers = new Headers(req.headers);
    if (!headers.get("Origin")) headers.set("Origin", url.origin);
    return handleConstellation(new Request(req, { headers }), {
      store: { ...cnDb.store(), publishedLenses: (t: string) => Promise.resolve(publishedOf(lensMem, t)), ratings: (t: string[]) => Promise.resolve(ratingMem.publicRows(t)), analyst: (t: string) => Promise.resolve(analystMem.publicRows(t)) }, streamModel: cnModel, fetch: (u, i) => fetch(u, i),
      secUserAgent: Deno.env.get("SEC_USER_AGENT") ?? "", dev: true,
    });
  }
  if (url.pathname === "/_dev/constellation") return Response.json(cnDb.rows);
  if (url.pathname === "/admin-fn") {
    return handleAdmin(req, {
      db: { ...db.admin(), constellation: cnDb.admin(), ratings: ratingMem.db(), analyst: analystMem.db() }, adminEmail: "admin@example.com", pepper: PEPPER, dev: true,
      lenses: {
        db: lensMem.db(), fetch: (u, i) => fetch(u, i), secUserAgent: Deno.env.get("SEC_USER_AGENT") ?? "",
        draftModel: fakeDraft, waitUntil: (p) => { p.catch((e) => console.error(e)); },
      },
      userEmail: (jwt) => Promise.resolve(({ "dev-admin": "admin@example.com", "dev-other": "student@example.com" } as Record<string, string>)[jwt] ?? null),
    });
  }
  if (url.pathname === "/_dev/control") {
    const q = url.searchParams;
    if (q.has("enabled")) db.ctl.enabled = q.get("enabled") === "true";
    if (q.has("budget")) db.ctl.budget_usd = Number(q.get("budget"));
    if (q.has("reset")) db.ctl.budget_since = new Date().toISOString();
// a few workshop codes and calls for the control room's workshop card
{
  const day = new Date(Date.now() + 864e5).toISOString(), t = (m: number) => new Date(Date.now() - m * 60e3).toISOString();
  const c = (code: string, label: string, ai_calls: number, max_ai_calls: number, active = true, expires_at = day) =>
    ({ code, label, space: "bright-" + code.toLowerCase(), active, expires_at, ai_calls, max_ai_calls, created_at: t(600) });
  db.wsCodes = [c("BRT4K2", "Table 1", 42, 130), c("BRT7QX", "Table 2", 130, 130), c("BRT9MZ", "Table 3", 3, 130, false), c("OLD234", "Pilot", 12, 60, true, t(60))];
  const u = (code: string, m: number, status: number, i: number, o: number) =>
    ({ ts: t(m), code, status, input_tokens: i, output_tokens: o, cost_usd: Math.round(i * 2 + o * 10) / 1e6, latency_ms: 4200 });
  db.wsUsage = [u("BRT4K2", 50, 200, 3100, 1400), u("BRT7QX", 30, 200, 4200, 2100), u("BRT7QX", 20, 502, 4000, 300), u("BRT4K2", 5, 200, 2900, 1700)];
  if (Deno.env.get("WS_NO_LOG") === "1") db.wsUsage = null;
}
    if (q.has("closes_in_min")) db.ctl.closes_at = new Date(Date.now() + Number(q.get("closes_in_min")) * 60e3).toISOString();
    if (q.has("clear_window")) { db.ctl.opens_at = null; db.ctl.closes_at = null; }
    if (q.has("clear_usage")) db.rows = [];
    return Response.json({ ...db.ctl, code: await deriveCode(PEPPER, db.ctl.class_code_salt) });
  }
  if (url.pathname === "/_dev/usage") return Response.json(db.rows);

  let path = decodeURIComponent(url.pathname);
  if (path.endsWith("/")) path += "index.html";
  try {
    let body: BodyInit = await Deno.readFile(ROOT + path.slice(1)) as Uint8Array<ArrayBuffer>;
    const ext = path.split(".").pop()!;
    if (ext === "html" && url.searchParams.has("offline")) {
      body = new TextDecoder().decode(body as Uint8Array<ArrayBuffer>).replace(/^const AI_URL = "[^"]*";/m, 'const AI_URL = "";');
    }
    if (ext === "html" && url.searchParams.has("live")) {
      body = new TextDecoder().decode(body as Uint8Array<ArrayBuffer>)
        .replace(/^const AI_URL = "[^"]*";/m, `const AI_URL = "${url.origin}/ai";`)
        .replace('const ADMIN_URL = SUPABASE_URL + "/functions/v1/admin";', `const ADMIN_URL = "${url.origin}/admin-fn";`)
        .replace(/^const API_URL = "[^"]*\/prepared-plant";/m, `const API_URL = "${url.origin}/prepared-plant";`)
        .replace(/^const CN_URL = "[^"]*";/m, `const CN_URL = "${url.origin}/constellation";`)
        .replace(/^const API_URL = "[^"]*\/six-moves";/m, `const API_URL = "${url.origin}/six-moves";`);
    }
    return new Response(body, { headers: { "content-type": TYPES[ext] ?? "application/octet-stream" } });
  } catch {
    return new Response("not found", { status: 404 });
  }
});

console.log(`dev server on http://127.0.0.1:${PORT}  class code: ${await deriveCode(PEPPER, db.ctl.class_code_salt)}  model: ${Deno.env.get("REAL") === "1" ? "REAL" : "fake"}`);
