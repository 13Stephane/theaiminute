// The page's lens drawings and the coherence checks, from the sample record and a saved filing.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import * as C from "../constellation/lib.js";
import { derive } from "../supabase/functions/constellation/lenses.ts";
import { buildSnapshot, type CompanyFacts } from "../supabase/functions/constellation/snapshot.ts";
import { sampleLenses } from "./constellation_lens_sample.ts";

const fx = (n: string) => JSON.parse(Deno.readTextFileSync(new URL(`./fixtures/${n}_companyfacts.json`, import.meta.url))) as CompanyFacts;
const AMZN = buildSnapshot(fx("amzn"), "AMZN");
const clone = <T>(x: T): T => structuredClone(x);

Deno.test("views: five forces draw five boxes; an unexamined force is dashed", () => {
  const c = clone(sampleLenses());
  c.arena.forces[2].intensity = "not_examined";
  const svg = C.forcesDiagram(c.arena.forces, c.arena.arena_name);
  assertEquals((svg.match(/<rect x="[\d.]+" y="[\d.]+" width="\d+" height="82"/g) ?? []).length, 5);
  assertEquals((svg.match(/stroke-dasharray="5 4"/g) ?? []).length, 1);
  assertMatch(svg, /aria-label="Five forces in Cloud infrastructure and online retail: Rivalry high/);
});

Deno.test("views: moat tiles show every state, absent ones dashed without a quote", () => {
  const html = C.moatTiles(sampleLenses().moat.dims, []);
  assertEquals((html.match(/class="moattile /g) ?? []).length, 7);
  assertMatch(html, /moattile absent[^]*No claim registered/);
  assertMatch(html, /Reinforcing/);
});

Deno.test("views: a citation is dashed and labelled when the gate flagged its quote", () => {
  const cite = sampleLenses().arena.forces[0].cite;
  assert(!C.citeChip(cite, []).includes("dead"));
  const flagged = C.citeChip(cite, [`arena.forces[0] rivalry: the quote is not in the annual report as read ("${cite.quote}")`]);
  assertMatch(flagged, /cite dead/);
  assertMatch(flagged, /unverified/);
  assertMatch(C.citeChip({ doc: "none", section: "", quote: "" }), /no quote/);
});

Deno.test("views: the bridge draws nine bars and the 65% ceiling", () => {
  const d = derive(sampleLenses());
  const svg = C.bridgeChart(d.bridge);
  assertEquals((svg.match(/<rect [^>]*class="hit"/g) ?? []).length, 9);
  assertMatch(svg, /65% single-source ceiling/);
  assertMatch(svg, /L5 Fragility: \u22123 pts/);
});

Deno.test("views: the position map places the company, or says it cannot", () => {
  const d = derive(sampleLenses());
  assertMatch(C.positionMap(d.position, "AMZN"), /sits in the asset-holder quadrant/);
  assertMatch(C.positionMap({ assets: null, appropriability: 0, quadrant: null }, "AMZN"), /Not enough sub-dimensions examined/);
});

Deno.test("coherence: every check has a lens, a verdict and figures; price stays open without caps", () => {
  const c = sampleLenses(), d = derive(c);
  const out = C.coherence(AMZN, c, d);
  assertEquals(out.map((x: { lens: string }) => x.lens), ["L3 Moat", "L7 Trajectory", "L4 Bet", "L5 Fragility", "Price"]);
  for (const x of out) assert(["agrees", "tension", "open"].includes(x.verdict), x.verdict);
  assertEquals(out[4].verdict, "open");
  assertMatch(out[0].text, /2 fences claimed; ROIC [\d.]+% against a 9\.0% cost of capital/);
});

Deno.test("coherence: a moat claimed against returns below the cost of capital is a tension", () => {
  const s = clone(AMZN);
  for (const y of s.years) if (s.measures[y]) s.measures[y].roic = 0.05;
  const c = sampleLenses();
  const out = C.coherence(s, c, derive(c));
  assertEquals(out[0].verdict, "tension");
  assertMatch(out[0].text, /returns do not show it/);
  assertEquals(out[1].verdict, "tension", "a positive L7 with returns below the cost of capital");
});

Deno.test("coherence: a positive call priced above every peer median is a tension", () => {
  const c = sampleLenses();
  const field = { ownMcap: 3000e9, rows: [{ value: { median: 1000e9 } }, { value: { median: 2000e9 } }, { reason: "x" }] };
  const price = C.coherence(AMZN, c, derive(c), field as never).at(-1)!;
  assertEquals(price.verdict, "tension");
  assertMatch(price.text, /above the peer-median value on 2 of 2 multiples/);
});
