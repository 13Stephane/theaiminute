// The lens record: one company's L1 to L7 judgments, the gate that refuses a
// record breaking the method, and what is derived from it. One implementation:
// the reader, the control room and the public route all import from here, and
// the page renders what this file derives rather than recomputing it.
//
// The method (methodology note v0.7, moat audit method):
// - Seven lenses, outside-in: L1 industry structure, L2 value vector, L3 the moat,
//   L4 the bet, L5 fragility, L6 leadership and culture, L7 financial trajectory.
// - Each lens carries one signed delta in percentage points, signed "up the basis",
//   scored relative to the peer set; the deltas sum to probability minus base rate.
// - No single line of evidence carries the probability past 65%: the filings are one source.
// - Moat: seven sub-dimensions, each in one of four states (absent = nobody examined it,
//   drawn dashed). A reinforcing sub-dimension claims a fence, and nothing else does.
//   A fence names the condition it breaks, the asset, its origin and clock, the driver
//   it protects, and a dated falsifier. A granted fence decays on a regulatory-political clock.
// - No half-life is recorded: the audit says it is withheld, why, who decided, what would change it.

export const LENS_SCHEMA_VERSION = "constellation.lenses.v1";

export const FORCES = ["rivalry", "new_entrants", "substitutes", "buyer_power", "supplier_power"] as const;
export const DIMS = ["algorithm_ip", "data", "counter_positioning", "network", "scale", "switching", "regulation"] as const;
export const STATES = ["reinforcing", "neutral", "eroding", "structural_threat", "absent"] as const;
export const SINGLE_SOURCE_CEILING = 65;
export const BRIDGE_TOLERANCE = 0.5; // percentage points

type Force = typeof FORCES[number];
type Dim = typeof DIMS[number];
type State = typeof STATES[number];

export type Cite = { doc: "annual" | "proxy" | "none"; section: string; quote: string };
export type Fence = {
  condition: "fungibility" | "arbitrage" | "free_entry" | "none";
  asset: string;
  fence_origin: "built" | "granted" | "none";
  clock_type: "technical" | "commercial" | "regulatory_political" | "none";
  driver: string;
  falsifier: string;
  falsifier_by: string;
};
export type Lenses = {
  arena: {
    arena_name: string;
    profit_pool: "thin" | "moderate" | "rich";
    forces: { force: Force; intensity: "low" | "medium" | "high" | "not_examined"; why: string; cite: Cite }[];
    value_vector: { direction: "toward" | "away" | "stable" | "not_examined"; from_layer: string; to_layer: string; why: string; cite: Cite };
    delta_l1: number;
    delta_l2: number;
  };
  moat: {
    dims: { dim: Dim; state: State; ai_direction: "strengthens" | "weakens" | "none" | "not_examined"; why: string; cite: Cite; fence: Fence }[];
    half_life: { withheld: boolean; why: string; decided_by: string; would_change: string };
    delta_l3: number;
  };
  bet: {
    statement: string;
    cite: Cite;
    must_be_true: { claim: string; odds: number; cite: Cite }[];
    delta_l4: number;
    tensions: { tension: string; kind: "capex_vs_monetization" | "concentration" | "dependence" | "other"; cite: Cite }[];
    delta_l5: number;
  };
  people: {
    leaders: { name: string; role: string; since: string; cite: Cite }[];
    incentives: { summary: string; cite: Cite };
    capital_allocation: string;
    culture_signals: { signal: string; tier: "filed" | "reported" | "inferred"; cite: Cite }[];
    delta_l6: number;
  };
  trajectory: { reading: string; delta_l7: number };
  thesis: {
    statement: string;
    basis: string;
    horizon: string;
    base_rate: number;
    probability: number;
    falsifier: string;
    falsifier_by: string;
    structural_threat: string;
  };
};

// ── the schema Claude drafts against (structured outputs) ──────────────────
// Every field is required and no field is nullable: "none", "not_examined" and
// "" stand for absence, so the gate below decides, not the grammar.
const str = { type: "string" } as const;
const num = { type: "number" } as const;
const en = (values: readonly string[]) => ({ type: "string", enum: [...values] });
const obj = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const arr = (items: unknown) => ({ type: "array", items });
const CITE = obj({ doc: en(["annual", "proxy", "none"]), section: str, quote: str });

export const DRAFT_SCHEMA = obj({
  arena: obj({
    arena_name: str,
    profit_pool: en(["thin", "moderate", "rich"]),
    forces: arr(obj({ force: en(FORCES), intensity: en(["low", "medium", "high", "not_examined"]), why: str, cite: CITE })),
    value_vector: obj({ direction: en(["toward", "away", "stable", "not_examined"]), from_layer: str, to_layer: str, why: str, cite: CITE }),
    delta_l1: num,
    delta_l2: num,
  }),
  moat: obj({
    dims: arr(obj({
      dim: en(DIMS), state: en(STATES), ai_direction: en(["strengthens", "weakens", "none", "not_examined"]), why: str, cite: CITE,
      fence: obj({
        condition: en(["fungibility", "arbitrage", "free_entry", "none"]), asset: str,
        fence_origin: en(["built", "granted", "none"]), clock_type: en(["technical", "commercial", "regulatory_political", "none"]),
        driver: str, falsifier: str, falsifier_by: str,
      }),
    })),
    half_life: obj({ withheld: { type: "boolean" }, why: str, decided_by: str, would_change: str }),
    delta_l3: num,
  }),
  bet: obj({
    statement: str, cite: CITE,
    must_be_true: arr(obj({ claim: str, odds: num, cite: CITE })),
    delta_l4: num,
    tensions: arr(obj({ tension: str, kind: en(["capex_vs_monetization", "concentration", "dependence", "other"]), cite: CITE })),
    delta_l5: num,
  }),
  people: obj({
    leaders: arr(obj({ name: str, role: str, since: str, cite: CITE })),
    incentives: obj({ summary: str, cite: CITE }),
    capital_allocation: str,
    culture_signals: arr(obj({ signal: str, tier: en(["filed", "reported", "inferred"]), cite: CITE })),
    delta_l6: num,
  }),
  trajectory: obj({ reading: str, delta_l7: num }),
  thesis: obj({
    statement: str, basis: str, horizon: str, base_rate: num, probability: num,
    falsifier: str, falsifier_by: str, structural_threat: str,
  }),
});

// ── the gate ────────────────────────────────────────────────────────────────
// Fail loud, list everything, default to nothing: every violation is returned,
// never just the first. Errors block approval; warnings are shown but do not.
export type GateResult = { errors: string[]; warnings: string[] };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s: unknown) => typeof s === "string" && DATE_RE.test(s) && !Number.isNaN(Date.parse(s));
const filled = (s: unknown) => typeof s === "string" && s.trim().length > 0;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function deltas(c: Lenses) {
  return {
    l1: c.arena.delta_l1, l2: c.arena.delta_l2, l3: c.moat.delta_l3, l4: c.bet.delta_l4,
    l5: c.bet.delta_l5, l6: c.people.delta_l6, l7: c.trajectory.delta_l7,
  };
}

/** Every quote in the record, with where it sits, for checking against the filings. */
export function quotes(c: Lenses): { path: string; cite: Cite }[] {
  const out: { path: string; cite: Cite }[] = [];
  const add = (path: string, cite: Cite | undefined) => { if (cite && cite.doc !== "none" && filled(cite.quote)) out.push({ path, cite }); };
  c.arena?.forces?.forEach((f, i) => add(`arena.forces[${i}] ${f.force}`, f.cite));
  add("arena.value_vector", c.arena?.value_vector?.cite);
  c.moat?.dims?.forEach((d, i) => add(`moat.dims[${i}] ${d.dim}`, d.cite));
  add("bet.statement", c.bet?.cite);
  c.bet?.must_be_true?.forEach((m, i) => add(`bet.must_be_true[${i}]`, m.cite));
  c.bet?.tensions?.forEach((t, i) => add(`bet.tensions[${i}]`, t.cite));
  c.people?.leaders?.forEach((l, i) => add(`people.leaders[${i}] ${l.name}`, l.cite));
  add("people.incentives", c.people?.incentives?.cite);
  c.people?.culture_signals?.forEach((s, i) => add(`people.culture_signals[${i}]`, s.cite));
  return out;
}

const norm = (s: string) => s.normalize("NFKC").replace(/[\u2018\u2019\u201B\u2032]/g, "'").replace(/[\u201C\u201D\u2033]/g, '"')
  .replace(/[\u2013\u2014\u2212]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();

/** Quotes that do not appear word for word in the text they cite. */
export function unverifiedQuotes(c: Lenses, texts: { annual: string; proxy: string }): string[] {
  const hay = { annual: norm(texts.annual), proxy: norm(texts.proxy) };
  return quotes(c).filter(({ cite }) => !hay[cite.doc as "annual" | "proxy"]?.includes(norm(cite.quote).replace(/^"|"$/g, "")))
    .map(({ path, cite }) => `${path}: the quote is not in the ${cite.doc === "proxy" ? "proxy statement" : "annual report"} as read ("${cite.quote.slice(0, 80)}${cite.quote.length > 80 ? "…" : ""}")`);
}

export function gate(c: Lenses, unverified: string[] = []): GateResult {
  const errors: string[] = [], warnings: string[] = [...unverified];
  if (!c || typeof c !== "object") return { errors: ["the record is empty"], warnings };

  // L1: each force once; an unexamined force is a coverage gap, shown dashed.
  const forces = c.arena?.forces ?? [];
  for (const f of FORCES) {
    const n = forces.filter((x) => x.force === f).length;
    if (n !== 1) errors.push(`arena: the force ${f} appears ${n} times; it must appear exactly once`);
  }
  forces.filter((f) => f.intensity === "not_examined").forEach((f) => warnings.push(`arena: ${f.force} was not examined (drawn dashed)`));
  if (!filled(c.arena?.arena_name)) errors.push("arena: name the arena");

  // L3: each sub-dimension once; the fence trigger is the score.
  const dims = c.moat?.dims ?? [];
  for (const d of DIMS) {
    const n = dims.filter((x) => x.dim === d).length;
    if (n !== 1) errors.push(`moat: the sub-dimension ${d} appears ${n} times; it must appear exactly once`);
  }
  for (const d of dims) {
    const f = d.fence;
    if (d.state === "reinforcing") {
      const miss = [
        f?.condition === "none" || !f?.condition ? "the condition it breaks" : "",
        filled(f?.asset) ? "" : "the asset",
        f?.fence_origin === "none" || !f?.fence_origin ? "fence_origin" : "",
        f?.clock_type === "none" || !f?.clock_type ? "clock_type" : "",
        filled(f?.driver) ? "" : "the valuation driver it protects",
        filled(f?.falsifier) ? "" : "a falsifier",
        isDate(f?.falsifier_by) ? "" : "the falsifier's date (YYYY-MM-DD)",
      ].filter(Boolean);
      if (miss.length) errors.push(`moat: ${d.dim} is reinforcing, so it claims a fence; the fence lacks ${miss.join(", ")}`);
      if (f?.fence_origin === "granted" && f.clock_type !== "regulatory_political") {
        errors.push(`moat: ${d.dim}'s fence is granted, so it decays on a regulatory-political clock and its falsifier is a political or docket event`);
      }
    } else if (f && (f.condition !== "none" || f.fence_origin !== "none" || f.clock_type !== "none")) {
      errors.push(`moat: ${d.dim} is ${d.state}, so it claims no fence; set its condition, origin and clock to none`);
    }
    if (d.state === "absent") warnings.push(`moat: ${d.dim} was not examined: a coverage gap, "no claim registered"`);
  }
  const hl = c.moat?.half_life;
  if (!hl || hl.withheld !== true) errors.push("moat: no half-life is recorded; the half-life must be marked withheld");
  else {
    if (!filled(hl.why)) errors.push("moat: say why the half-life is withheld");
    if (!filled(hl.decided_by)) errors.push("moat: say who decided to withhold the half-life");
  }

  // L4 and L5.
  if (!filled(c.bet?.statement)) errors.push("bet: state the bet");
  (c.bet?.must_be_true ?? []).forEach((m, i) => {
    if (!finite(m.odds) || m.odds < 0 || m.odds > 1) errors.push(`bet: must-be-true ${i + 1} needs odds between 0 and 1`);
  });

  // The thesis and the bridge.
  const t = c.thesis;
  if (!t) errors.push("thesis: missing");
  else {
    if (!filled(t.statement)) errors.push("thesis: state the thesis");
    if (!filled(t.falsifier)) errors.push("thesis: state the falsifier");
    if (!isDate(t.falsifier_by)) errors.push("thesis: date the falsifier (YYYY-MM-DD)");
    if (!finite(t.base_rate) || t.base_rate < 0 || t.base_rate > 100) errors.push("thesis: the base rate is a percentage between 0 and 100");
    if (!finite(t.probability) || t.probability < 0 || t.probability > 100) errors.push("thesis: the probability is a percentage between 0 and 100");
    else if (t.probability > SINGLE_SOURCE_CEILING) {
      errors.push(`thesis: ${t.probability}% is past the ${SINGLE_SOURCE_CEILING}% single-source ceiling; the filings are one source`);
    }
    const d = deltas(c);
    const bad = Object.entries(d).filter(([, v]) => !finite(v)).map(([k]) => k.toUpperCase());
    if (bad.length) errors.push(`bridge: ${bad.join(", ")} need a number (percentage points)`);
    else if (finite(t.base_rate) && finite(t.probability)) {
      const sum = Object.values(d).reduce((a, v) => a + v, 0), net = t.probability - t.base_rate;
      if (Math.abs(sum - net) > BRIDGE_TOLERANCE) {
        errors.push(`bridge: the lens deltas sum to ${round1(sum)} points but probability minus base rate is ${round1(net)}; they must agree`);
      }
    }
  }
  return { errors, warnings };
}
const round1 = (n: number) => Math.round(n * 10) / 10;

// ── derived: never authored ────────────────────────────────────────────────
const SCORE: Record<State, number | null> = { reinforcing: 1, neutral: 0, eroding: -1, structural_threat: -2, absent: null };
const APPROPRIABILITY: Dim[] = ["algorithm_ip", "counter_positioning", "switching", "regulation"];
const ASSETS: Dim[] = ["data", "network", "scale"];

export function derive(c: Lenses) {
  const dims = c.moat.dims;
  const count = (s: State) => dims.filter((d) => d.state === s).length;
  const synthesis = {
    reinforcing: count("reinforcing"), neutral: count("neutral"), eroding: count("eroding"),
    structural_threat: count("structural_threat"), absent: count("absent"),
    net_index: count("reinforcing") - count("eroding") - 2 * count("structural_threat"),
  };
  const axis = (keys: Dim[]) => {
    const v = dims.filter((d) => keys.includes(d.dim) && SCORE[d.state] !== null).map((d) => SCORE[d.state]!);
    return v.length ? v.reduce((a, x) => a + x, 0) / v.length : null;
  };
  const appropriability = axis(APPROPRIABILITY), assets = axis(ASSETS);
  const quadrant = appropriability === null || assets === null ? null
    : appropriability > 0 ? (assets > 0 ? "integrated capturer" : "inventor")
    : (assets > 0 ? "asset-holder" : "commodity");
  const d = deltas(c);
  const sum = Object.values(d).reduce((a, v) => a + v, 0);
  const odds = c.bet.must_be_true.map((m) => m.odds);
  return {
    synthesis,
    position: { appropriability, assets, quadrant },
    bridge: { base_rate: c.thesis.base_rate, probability: c.thesis.probability, deltas: d, sum: round1(sum), net: round1(c.thesis.probability - c.thesis.base_rate) },
    // Treating the conditions as independent: stated on the page, since they rarely are.
    joint_odds: odds.length ? odds.reduce((a, x) => a * x, 1) : null,
    fences: dims.filter((x) => x.state === "reinforcing").map((x) => ({ dim: x.dim, ...x.fence })),
  };
}
export type Derived = ReturnType<typeof derive>;
