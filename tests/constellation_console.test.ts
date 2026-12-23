// The Constellation console page (constellation/index.html, constellation/lib.js):
// its logic on Amazon's filed facts, its agreement with what the function sends
// and cites, and its wiring to the function.

import { assert, assertAlmostEquals, assertEquals } from "jsr:@std/assert@1";
import { buildSnapshot } from "../supabase/functions/constellation/snapshot.ts";
import { renderPacket } from "../supabase/functions/constellation/packet.ts";
import * as C from "../constellation/lib.js";

const ROOT = new URL("..", import.meta.url).pathname;
const facts = JSON.parse(Deno.readTextFileSync(ROOT + "tests/fixtures/amzn_companyfacts.json"));
const snap = buildSnapshot(facts, "AMZN", 5, new Date("2026-12-21"));
const page = Deno.readTextFileSync(ROOT + "constellation/index.html");
const handler = Deno.readTextFileSync(ROOT + "supabase/functions/constellation/handler.ts");

Deno.test("formatting: $ millions, billions, percentages, multiples", () => {
  assertEquals(C.fmtM(716_924e6), "716,924");
  assertEquals(C.fmtM(356_414e6, true), "(356,414)");
  assertEquals(C.fmtM(-3_217e6, true), "3,217", "a tax benefit on an expense line reads as a credit");
  assertEquals(C.fmtM(-94_549e6), "\u221294,549");
  assertEquals(C.fmtM(null), "\u2013");
  assertEquals(C.fmtB(33_884.98e6), "$33.9B");
  assertEquals(C.fmtB(-7_436e6), "\u2212$7.4B");
  assertEquals(C.fmtB(2.45e12), "$2.45T");
  assertEquals(C.pct(0.19410036), "19.4%");
  assertEquals(C.times(35.169, 1), "35.2\u00d7");
});

Deno.test("headline tiles carry FY2025 forward as the mockup showed", () => {
  const t = C.headline(snap);
  assertEquals(t.map((x) => x.value), ["$716.9B", "$80.0B", "$371.8B", "$139.5B"]);
  assertEquals(t[0].sub, "+12.4% on FY2024");
  assertEquals(t[3].sub, "$7.7B left after $131.8B capex");
});

Deno.test("flags on Amazon: what they find, in order, and every cell exists", () => {
  const f = C.flags(snap);
  assertEquals(f.map((x) => `${x.level}:${x.id}`), [
    "high:capex_surge", "watch:capex_over_cfo", "watch:non_operating", "watch:ic_jump",
    "note:leases_over_debt", "note:negative_owc", "note:sbc", "note:derived_other_opex",
  ]);
  assertEquals(f.map((x) => x.n), [1, 2, 3, 4, 5, 6, 7, 8]);
  const L = C.linesByKey(snap);
  for (const x of f) {
    assert(x.cells.length > 0, x.id + ": points at cells");
    for (const c of x.cells) {
      assert(L[c.key], `${x.id}: line ${c.key}`);
      assertEquals(L[c.key].code, c.code, `${x.id}: ${c.key} sits in ${c.code}`);
      assert(snap.years.includes(c.year), `${x.id}: year ${c.year}`);
    }
  }
  assert(f[0].text.includes("rose 58.8% to $131.8B in FY2025"));
  assert(f[0].text.includes("from $32.9B to $7.7B"));
  assert(f[4].text.includes("$101.5B exceed borrowings of $68.9B"));
});

Deno.test("flags stay quiet on a company with none of the patterns", () => {
  const s = structuredClone(snap);
  const set = (code: string, key: string, f: (v: number) => number) => {
    const line = s.statements[C.TABLES[code as "IS"].key as "income"].find((l) => l.key === key)!;
    for (const y of s.years) if (line.values[y] !== null) line.values[y] = f(line.values[y]!);
  };
  set("CF", "capex", () => 1e9);
  set("IS", "other_income", () => 0);
  set("BS", "op_lease_liab", () => 0);
  set("BS", "fin_lease_liab", () => 0);
  set("IC", "owc", (v) => Math.abs(v));
  set("CF", "sbc", () => 0);
  set("IC", "ic", () => 100e9);
  for (const l of s.statements.income) l.derived = false;
  assertEquals(C.flags(s), []);
});

Deno.test("measureRead: the stage 3 numbers and sentences", () => {
  const r = C.measureRead(snap)!;
  assertEquals([r.roic.value, r.roic.delta], ["19.4%", "\u22121.5 pts on FY2024"]);
  assertEquals([r.ep.value, r.ep.delta], ["$33.9B", "+$3.0B on FY2024"]);
  assert(r.ep.text.includes("Value was destroyed in 1 year of 5: FY2022"));
  assertEquals([r.icr.value, r.icr.band.band], ["35.2\u00d7", "strong"]);
  assert(r.icr.text.includes("The low point in the window was 5.2\u00d7"));
  assertEquals(r.leverage.value, "1.17\u00d7 with leases");
  assert(r.leverage.text.startsWith("(Debt 68,851 + leases 101,538) \u00f7 EBITDA 145,731."));
  assertEquals(C.measureRead({ ...snap, measurable: false }), null);
});

Deno.test("valuation: EV build, multiples at one EV, and the metric-sensitive check", () => {
  const v = C.valuation(snap, 2_400e9)!;
  assertAlmostEquals(v.debt, 68_851e6, 1e6);
  assertAlmostEquals(v.leases, 101_538e6, 1e6);
  assertAlmostEquals(v.cash, 123_029e6, 1e6);
  assertAlmostEquals(v.ev, 2_400e9 + 68_851e6 + 101_538e6 - 123_029e6, 1e6);
  const last = v.rows.at(-1)!;
  assertAlmostEquals(last.gp!, 716_924e6 - 356_414e6, 1e6);
  assertAlmostEquals(last.ev_fcf!, v.ev / 7_695e6, 1e-6);
  assertEquals(v.rows[0].ev_fcf, null, "negative FCF has no multiple");
  assertAlmostEquals(v.check!.fcfMove!, 4.27, 0.01);
  assert(v.check!.gpMove! < 1);
  assert(v.check!.sensitive);
  assertEquals(C.valuation(snap, 0), null);
});

Deno.test("measure rows carry the packet's labels, so [M ...] citations resolve", () => {
  const packet = renderPacket(snap);
  const m = packet.slice(packet.indexOf("[M] Measures")).split("\n").slice(2).map((l) => l.split(" | ")[0]);
  assertEquals(C.MEASURE_ROWS.map((r) => r.label), m);
});

Deno.test("every line the packet shows can be cited and found on the page", () => {
  const packet = renderPacket(snap);
  let n = 0;
  for (const block of packet.split("\n\n")) {
    const code = block.match(/^\[(IS|BS|CF|IC|M)\]/)?.[1];
    if (!code) continue;
    for (const row of block.split("\n").slice(2)) {
      const label = row.split(" | ")[0];
      const parts = C.parseCitations(`See [${code} FY2025 ${label}].`);
      assertEquals(parts.length, 3, label);
      const at = C.resolveCitation(snap, parts[1]);
      assert(at, `${code} ${label} resolves`);
      n++;
    }
  }
  assert(n > 60, "checked " + n + " lines");
  assertEquals(C.resolveCitation(snap, { type: "cite", code: "BS", year: 2019, label: "Goodwill", raw: "" }), null);
  assertEquals(C.resolveCitation(snap, { type: "cite", code: "IS", year: 2025, label: "Moat strength", raw: "" }), null);
});

Deno.test("the answer stream parses whatever the chunking", () => {
  const wire = [
    `event: meta\ndata: {"ticker":"AMZN","model":"claude-opus-5-5","years":[2021]}\n\n`,
    `event: text\ndata: {"t":"ROIC is "}\n\n`,
    `event: text\ndata: {"t":"19.4% [M FY2025 ROIC]."}\n\n`,
    `event: done\ndata: {"stop_reason":"end_turn","model":"claude-opus-5-5","cost_usd":0.05}\n\n`,
  ].join("");
  for (const size of [1, 3, 17, wire.length]) {
    const got: { event: string; data: unknown }[] = [];
    const feed = C.sseParser((e: { event: string; data: unknown }) => got.push(e));
    for (let i = 0; i < wire.length; i += size) feed(wire.slice(i, i + size));
    assertEquals(got.map((e) => e.event), ["meta", "text", "text", "done"], "chunk " + size);
    assertEquals(got.filter((e) => e.event === "text").map((e) => (e.data as { t: string }).t).join(""), "ROIC is 19.4% [M FY2025 ROIC].");
  }
});

Deno.test("every refusal the function sends has words for the reader", () => {
  const reasons = new Set([...handler.matchAll(/reject\(\d{3}, "([^"]+)"/g)].map((m) => m[1]));
  for (const r of ["off", "cap", "unavailable", "ticker", "unknown ticker", "filings"]) reasons.add(r);
  for (const r of reasons) {
    const msg = C.refusalMessage(400, r);
    assert(!msg.startsWith("The request failed"), `no words for "${r}"`);
  }
});

Deno.test("charts: one hover target per year, negatives labelled", () => {
  const ys = snap.years;
  const ep = C.barChart({ years: ys, values: ys.map((y) => snap.measures[y]!.ep), fmt: (v: number) => C.fmtB(v), label: "EP" });
  assertEquals(ep.match(/class="hit"/g)!.length, ys.length);
  assert(ep.includes(">\u2212$7.4B<"), "the negative year is labelled");
  assert(ep.includes(`fill="${C.COLORS.s2}"`), "the negative bar takes the second colour");
  const lev = C.lineChart({ years: ys, series: [{ name: "with leases", values: ys.map((y) => snap.measures[y]!.lease_adj_debt_ebitda), color: C.COLORS.s1 }, { name: "debt only", values: ys.map((y) => snap.measures[y]!.debt_ebitda), color: C.COLORS.s2 }], fmt: (v: number) => C.times(v), label: "Leverage" });
  assert(lev.includes("1.17\u00d7 with leases") && lev.includes("0.47\u00d7 debt only"), "both lines named at their ends");
});

Deno.test("the page calls the function by one URL, which the dev server rewrites", () => {
  const url = page.match(/^const CN_URL = "([^"]+)";$/m)?.[1];
  assertEquals(url, "https://kcobpakjfluuyfzswtoq.supabase.co/functions/v1/constellation");
  const dev = Deno.readTextFileSync(ROOT + "tests/dev_server.ts");
  assert(dev.includes('.replace(/^const CN_URL = "[^"]*";/m, `const CN_URL = "${url.origin}/constellation";`)'));
  assert(!/sk-ant-|ANTHROPIC_API_KEY|service_role/.test(page), "no key in the page");
});

Deno.test("the page's own words keep the house style: no em dashes", () => {
  const visible = page.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");
  assert(!visible.includes("\u2014"), "em dash in the page text");
  const lib = Deno.readTextFileSync(ROOT + "constellation/lib.js");
  assert(!lib.includes("\u2014"), "em dash in lib.js");
});

Deno.test("quote page link: the ticker as Yahoo writes it", async () => {
  const { quoteUrl } = await import("../constellation/lib.js");
  assert(quoteUrl("amzn") === "https://finance.yahoo.com/quote/AMZN");
  assert(quoteUrl("BRK.B") === "https://finance.yahoo.com/quote/BRK-B");
});
