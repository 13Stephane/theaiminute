// Lens records: the gate, what is derived, the filing reader, the control-room
// actions with a fake model, and the public route that serves approved records only.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { derive, DIMS, DRAFT_SCHEMA, gate, type Lenses, unverifiedQuotes } from "../supabase/functions/constellation/lenses.ts";
import { draftPrompt, htmlToText, readFilings, sliceSection } from "../supabase/functions/constellation/reader.ts";
import { lensAction, type LensRow } from "../supabase/functions/admin/lenses.ts";
import { handleAdmin } from "../supabase/functions/admin/handler.ts";
import { handle } from "../supabase/functions/constellation/handler.ts";
import { buildSnapshot, type CompanyFacts } from "../supabase/functions/constellation/snapshot.ts";
import type { DraftModel } from "../supabase/functions/constellation/reader.ts";
import { final, MemConstellation } from "./constellation_memdb.ts";
import { MemLenses } from "./constellation_lensdb.ts";
import { ANNUAL_HTML, PROXY_HTML, Q, sampleLenses } from "./constellation_lens_sample.ts";

const AMZN = JSON.parse(Deno.readTextFileSync(new URL("./fixtures/amzn_companyfacts.json", import.meta.url))) as CompanyFacts;
const UA = "TheAIMinute Constellation admin@example.com";
const ADMIN = "curator@example.com";
const clone = <T>(x: T): T => structuredClone(x);

// ── the gate ────────────────────────────────────────────────────────────────

Deno.test("gate: the sample record passes", () => {
  const g = gate(sampleLenses());
  assertEquals(g.errors, []);
  assert(g.warnings.some((w) => w.includes("counter_positioning was not examined")), "an absent sub-dimension is a shown gap");
});

Deno.test("gate: lists every violation, not just the first", () => {
  const c = clone(sampleLenses());
  c.moat.dims.find((d) => d.dim === "scale")!.fence.falsifier = "";
  c.moat.dims.find((d) => d.dim === "regulation")!.fence.condition = "free_entry";
  c.moat.dims.shift(); // algorithm_ip
  c.moat.half_life.withheld = false;
  c.arena.forces.push(clone(c.arena.forces[0]));
  c.thesis.falsifier_by = "end of 2028";
  const g = gate(c);
  assertEquals(g.errors.length, 6, g.errors.join("\n"));
  assert(g.errors.some((e) => e.includes("scale is reinforcing") && e.includes("a falsifier")));
  assert(g.errors.some((e) => e.includes("regulation is eroding, so it claims no fence")));
  assert(g.errors.some((e) => e.includes("rivalry appears 2 times")));
  assert(g.errors.some((e) => e.includes("half-life must be marked withheld")));
});

Deno.test("gate: the bridge must sum, and one source cannot carry a call past 65%", () => {
  const c = clone(sampleLenses());
  c.arena.delta_l1 = 7;
  assert(gate(c).errors.some((e) => e.startsWith("bridge: the lens deltas sum to 20")));
  const d = clone(sampleLenses());
  d.thesis.base_rate = 50; d.thesis.probability = 65 + 5; d.trajectory.delta_l7 += 5;
  assertEquals(gate(d).errors.length, 1);
  assertMatch(gate(d).errors[0], /single-source ceiling/);
});

Deno.test("gate: a granted fence runs on a regulatory-political clock", () => {
  const c = clone(sampleLenses());
  c.moat.dims.find((d) => d.dim === "scale")!.fence.fence_origin = "granted";
  assert(gate(c).errors.some((e) => e.includes("regulatory-political clock")));
});

Deno.test("derive: synthesis, position map and the bridge", () => {
  const d = derive(sampleLenses());
  assertEquals(d.synthesis, { reinforcing: 2, neutral: 3, eroding: 1, structural_threat: 0, absent: 1, net_index: 1 });
  // appropriability: algorithm 0, switching +1, regulation -1 (counter-positioning absent) -> 0
  // assets: data 0, network 0, scale +1 -> 1/3
  assertEquals(d.position.appropriability, 0);
  assertEquals(Math.round(d.position.assets! * 1000) / 1000, 0.333);
  assertEquals(d.position.quadrant, "asset-holder");
  assertEquals(d.bridge.sum, 15);
  assertEquals(d.bridge.net, 15);
  assertEquals(d.joint_odds, 0.3);
  assertEquals(d.fences.map((f) => f.dim), ["scale", "switching"]);
});

Deno.test("schema: every object closes, every field is required, no unsupported keywords", () => {
  const walk = (s: Record<string, unknown>, path: string) => {
    for (const k of ["minimum", "maximum", "oneOf", "not", "$ref"]) assert(!(k in s), `${path} uses ${k}`);
    if (s.type === "object") {
      assertEquals(s.additionalProperties, false, path);
      assertEquals([...(s.required as string[])].sort(), Object.keys(s.properties as object).sort(), path);
      for (const [k, v] of Object.entries(s.properties as Record<string, Record<string, unknown>>)) walk(v, `${path}.${k}`);
    }
    if (s.type === "array") walk(s.items as Record<string, unknown>, path + "[]");
  };
  walk(DRAFT_SCHEMA as unknown as Record<string, unknown>, "$");
  const dimEnum = (DRAFT_SCHEMA as any).properties.moat.properties.dims.items.properties.dim.enum;
  assertEquals(dimEnum, [...DIMS]);
});

// ── the reader ──────────────────────────────────────────────────────────────

Deno.test("reader: HTML to text keeps sentences and decodes entities", () => {
  const t = htmlToText(`<ix:header><x>hidden</x></ix:header><p>Item 7. Management&#8217;s&nbsp;Discussion</p><td>a</td><td>b</td><style>p{}</style>`);
  assertEquals(t, "Item 7. Management\u2019s Discussion\na b");
});

Deno.test("reader: takes the body's section, not the table of contents", () => {
  const text = htmlToText(ANNUAL_HTML);
  const risk = sliceSection(text, /(^|\n)\s*item\s*1a\.?\s*risk\s*factors/i, /(^|\n)\s*item\s*(1b|1c|2)\.?\s/i);
  assert(risk.includes(Q.rivalry));
  assert(!risk.includes("Item 7."));
});

function secFor(forms = ["10-K", "DEF 14A"]) {
  const calls: string[] = [];
  const fetch = (url: string) => {
    calls.push(url);
    const ok = (body: string) => Promise.resolve(new Response(body, { status: 200 }));
    if (url.includes("company_tickers")) return ok(JSON.stringify({ 0: { cik_str: 1018724, ticker: "AMZN", title: "AMAZON COM INC" } }));
    if (url.includes("companyfacts")) return ok(JSON.stringify(AMZN));
    if (url.includes("/submissions/")) {
      return ok(JSON.stringify({ filings: { recent: {
        form: ["8-K", ...forms], accessionNumber: ["0000-1", "0001018724-26-000004", "0001104659-26-000099"],
        filingDate: ["2026-04-30", "2026-02-06", "2026-04-09"], primaryDocument: ["a.htm", "amzn-20251231.htm", "proxy.htm"],
      } } }));
    }
    if (url.endsWith("amzn-20251231.htm")) return ok(ANNUAL_HTML);
    if (url.endsWith("proxy.htm")) return ok(PROXY_HTML);
    return Promise.resolve(new Response("nope", { status: 404 }));
  };
  return { fetch, calls };
}

Deno.test("reader: finds the 10-K and proxy, cuts the four sections", async () => {
  const sec = secFor();
  const r = await readFilings(sec.fetch, UA, "0001018724");
  assertEquals(r.annual.form, "10-K");
  assertEquals(r.annual.url, "https://www.sec.gov/Archives/edgar/data/1018724/000101872426000004/amzn-20251231.htm");
  assertEquals(r.proxy?.accession, "0001104659-26-000099");
  assertEquals(r.sections.map((s) => s.key), ["business", "risk", "mdna", "people"]);
  assert(r.sections[3].text.includes(Q.ceo) && r.sections[3].text.includes(Q.pay));
  assertEquals(unverifiedQuotes(sampleLenses(), { annual: r.annualText, proxy: r.proxyText }), []);
  const p = draftPrompt(buildSnapshot(AMZN, "AMZN"), ["WMT", "COST"], r);
  assert(p.includes("Basis (the peer set the deltas are scored against): WMT, COST."));
  assert(p.includes('<section doc="proxy" name="Proxy statement'));
});

Deno.test("reader: a quote that is not in the filing is flagged", () => {
  const c = clone(sampleLenses());
  c.arena.forces[0].cite.quote = "We have no competitors.";
  const w = unverifiedQuotes(c, { annual: htmlToText(ANNUAL_HTML), proxy: htmlToText(PROXY_HTML) });
  assertEquals(w.length, 1);
  assertMatch(w[0], /^arena\.forces\[0\] rivalry: the quote is not in the annual report/);
});

// ── control-room actions ────────────────────────────────────────────────────

function fakeDraft(content: unknown, o: { stopReason?: string } = {}) {
  const calls: Parameters<DraftModel>[0][] = [];
  const model: DraftModel = (r) => {
    calls.push(r);
    return Promise.resolve({
      text: JSON.stringify(content),
      final: final({ stopReason: o.stopReason ?? "end_turn", usage: { input: 60_000, cacheWrite: 0, cacheRead: 0, output: 8_000 } }),
    });
  };
  return { model, calls };
}

function lensSetup(content: unknown = sampleLenses(), o: { stopReason?: string } = {}) {
  const mem = new MemLenses();
  const draft = fakeDraft(content, o);
  const sec = secFor();
  const deps = { db: mem.db(), fetch: sec.fetch, secUserAgent: UA, draftModel: draft.model, now: new Date("2026-12-21T10:00:00Z") };
  const act = (body: Record<string, unknown>) => lensAction(body, deps, ADMIN);
  return { mem, draft, sec, act, deps };
}

Deno.test("admin: a draft reads the filings, runs the model once, gates and logs its cost", async () => {
  const t = lensSetup();
  const res = await t.act({ action: "lens_draft", ticker: "amzn", peers: ["WMT", "COST", "AMZN"] });
  assertEquals(res.lens, { id: 1, ticker: "AMZN", version: 1, status: "draft" });
  const row = t.mem.rows[0];
  assertEquals(row.gate.errors, []);
  assertEquals(row.peers, ["WMT", "COST"]);
  assertEquals(row.model, "claude-opus-5-5");
  assertEquals(row.cost_usd, (60_000 * 4 + 8_000 * 20) / 1e6);
  assertEquals((row.derived as { synthesis: { net_index: number } }).synthesis.net_index, 1);
  assertEquals(t.draft.calls.length, 1);
  assertEquals(t.draft.calls[0].model, "claude-opus-5-5");
  assertEquals(t.draft.calls[0].schema, DRAFT_SCHEMA);
  assertEquals(t.mem.usage.length, 1);
  assertEquals(t.mem.usage[0].kind, "draft");
  assertEquals(t.mem.usage[0].cost_usd, 0.4);
});

Deno.test("admin: a draft is refused when it could pass the monthly cap, before any call", async () => {
  const t = lensSetup();
  t.mem.spend = 9;
  const e = await t.act({ action: "lens_draft", ticker: "AMZN" }).catch((x) => x);
  assertEquals(e.status, 409);
  assertMatch(e.message, /Raise the cap first/);
  assertEquals(t.mem.rows.length, 0);
  assertEquals(t.draft.calls.length, 0);
  assertEquals(t.sec.calls.length, 0);
});

Deno.test("admin: a draft cut off at max_tokens is saved as failed, with its cost", async () => {
  const t = lensSetup(sampleLenses(), { stopReason: "max_tokens" });
  await t.act({ action: "lens_draft", ticker: "AMZN" });
  assertEquals(t.mem.rows[0].status, "failed");
  assertMatch(t.mem.rows[0].error!, /stopped early \(max_tokens\)/);
  assertEquals(t.mem.rows[0].content, null);
  assertEquals(t.mem.usage[0].status, 502);
});

Deno.test("admin: approval is refused while the gate lists errors; a saved successor fixes it", async () => {
  const bad = clone(sampleLenses());
  bad.thesis.probability = 80; // past the ceiling, and the bridge no longer sums
  const t = lensSetup(bad);
  await t.act({ action: "lens_draft", ticker: "AMZN" });
  assertEquals(t.mem.rows[0].gate.errors.length, 2);
  const e = await t.act({ action: "lens_approve", id: 1 }).catch((x) => x);
  assertEquals(e.status, 409);
  assertEquals(e.extra.errors.length, 2);

  const saved = await t.act({ action: "lens_save", id: 1, content: sampleLenses() }) as { lens: LensRow };
  assertEquals(saved.lens.version, 2);
  assertEquals(saved.lens.based_on, 1);
  assertEquals(saved.lens.gate.errors, []);
  assertEquals(saved.lens.model, null);
  assertEquals(t.mem.rows[0].content!.thesis.probability, 80, "the ancestor is untouched");

  const ok = await t.act({ action: "lens_approve", id: 2 }) as { lens: LensRow };
  assertEquals(ok.lens.status, "approved");
  assertEquals(ok.lens.approved_by, ADMIN);
});

Deno.test("admin: a quote edited by hand is flagged as unchecked", async () => {
  const t = lensSetup();
  await t.act({ action: "lens_draft", ticker: "AMZN" });
  const c = clone(sampleLenses());
  c.people.incentives.cite.quote = "Pay is aligned with owners.";
  const saved = await t.act({ action: "lens_save", id: 1, content: c }) as { lens: LensRow };
  const hand = saved.lens.gate.warnings.filter((w) => w.includes("edited by hand"));
  assertEquals(hand, ['people.incentives: edited by hand, not checked against the filing ("Pay is aligned with owners.")']);
});

Deno.test("admin: approving a new version supersedes the old one", async () => {
  const t = lensSetup();
  await t.act({ action: "lens_draft", ticker: "AMZN" });
  await t.act({ action: "lens_approve", id: 1 });
  await t.act({ action: "lens_draft", ticker: "AMZN" });
  await t.act({ action: "lens_approve", id: 2 });
  assertEquals(t.mem.rows.map((r) => [r.version, r.status]), [[1, "superseded"], [2, "approved"]]);
  const e = await t.act({ action: "lens_approve", id: 1 }).catch((x) => x);
  assertMatch(e.message, /only a draft can be approved; this version is superseded/);
});

Deno.test("admin: a drafting row older than ten minutes reads as failed", async () => {
  const t = lensSetup();
  t.mem.rows.push({ id: 9, ticker: "KO", version: 1, status: "drafting", created_at: "2026-12-21T09:40:00Z" } as LensRow);
  const r = await t.act({ action: "lens_list" }) as { lenses: { status: string; timed_out?: boolean }[] };
  assertEquals(r.lenses[0].status, "failed");
  assertEquals(r.lenses[0].timed_out, true);
});

Deno.test("admin handler: lens actions need the admin session; 501 without a model", async () => {
  const req = (body: unknown, jwt = "good") => new Request("https://x/admin", {
    method: "POST", headers: { origin: "https://www.theaiminute.blog", authorization: `Bearer ${jwt}` }, body: JSON.stringify(body),
  });
  const t = lensSetup();
  const base = {
    db: {} as never, adminEmail: ADMIN, pepper: "p", dev: false,
    userEmail: (jwt: string) => Promise.resolve(jwt === "good" ? ADMIN : "someone@example.com"),
  };
  assertEquals((await handleAdmin(req({ action: "lens_list" }, "bad"), { ...base, lenses: t.deps })).status, 403);
  const ok = await handleAdmin(req({ action: "lens_list" }), { ...base, lenses: t.deps });
  assertEquals(ok.status, 200);
  const none = await handleAdmin(req({ action: "lens_draft", ticker: "AMZN" }), { ...base, lenses: { ...t.deps, draftModel: undefined } });
  assertEquals(none.status, 501);
});

// ── the public route ────────────────────────────────────────────────────────

Deno.test("public: /lenses/:ticker serves the approved record or null, never a draft", async () => {
  const mem = new MemConstellation();
  const approved = new Map<string, unknown>([["AMZN", { ticker: "AMZN", version: 2, content: sampleLenses(), gate: { warnings: ["w"] } }]]);
  const store = { ...mem.store(), publishedLenses: (t: string) => Promise.resolve((approved.get(t) as never) ?? null) };
  const get = (path: string) => handle(new Request("https://x.supabase.co/functions/v1/constellation" + path, {
    headers: { origin: "https://www.theaiminute.blog" },
  }), { store, streamModel: (() => {}) as never, fetch: (() => {}) as never, secUserAgent: UA, dev: false });
  const a = await (await get("/lenses/amzn")).json();
  assertEquals(a.lenses.version, 2);
  assertEquals((await (await get("/lenses/KO")).json()).lenses, null);
  assertEquals((await get("/lenses/bad$")).status, 400);
});

Deno.test("admin: an imported read calls no model, costs nothing, and is checked like a draft", async () => {
  const t = lensSetup();
  t.mem.spend = 10; // the cap is spent: an import still works, since it calls no model
  const bad = clone(sampleLenses());
  bad.arena.forces[0].cite.quote = "A sentence that is not in the filing.";
  const r = await t.act({ action: "lens_import", ticker: "amzn", peers: ["WMT"], content: bad, author: "Claude Code session" }) as { lens: LensRow };
  assertEquals(t.draft.calls.length, 0);
  assertEquals(t.mem.usage.length, 0);
  assertEquals([r.lens.ticker, r.lens.version, r.lens.status, r.lens.model, r.lens.cost_usd], ["AMZN", 1, "draft", "Claude Code session", 0]);
  assertEquals(r.lens.gate.errors, []);
  assertEquals(r.lens.gate.warnings.filter((w) => w.includes("not in the annual report")).length, 1);
  assertEquals((r.lens.sources as { form: string }[])[0].form, "10-K");
  const ok = await t.act({ action: "lens_approve", id: r.lens.id }) as { lens: LensRow };
  assertEquals(ok.lens.status, "approved");
});

Deno.test("admin: an import with a broken record is saved with the gate's errors, never approved", async () => {
  const t = lensSetup();
  const r = await t.act({ action: "lens_import", ticker: "AMZN", content: { arena: {} } }) as { lens: LensRow };
  assert(r.lens.gate.errors.length > 3);
  const e = await t.act({ action: "lens_approve", id: r.lens.id }).catch((x) => x);
  assertEquals(e.status, 409);
});
