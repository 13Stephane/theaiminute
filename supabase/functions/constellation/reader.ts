// The filing reader: the latest annual report (10-K or 20-F) and, for US filers,
// the latest proxy statement, cut to the sections the lenses need, then drafted
// into a lens record by the model. Only the control room calls this: a draft
// costs money, so readers can never start one.

import type { Fetch } from "./edgar.ts";
import { DRAFT_SCHEMA, type Lenses, LENS_SCHEMA_VERSION } from "./lenses.ts";
import type { FinalUsage } from "./pricing.ts";
import { renderPacket } from "./packet.ts";
import type { Snapshot } from "./snapshot.ts";

export class ReaderError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

export type Filing = { form: string; accession: string; date: string; url: string };
export type Section = { key: string; label: string; text: string; chars: number; cut: boolean };
export type Reading = { annual: Filing; proxy: Filing | null; sections: Section[]; annualText: string; proxyText: string };

// Characters kept per section, so a draft reads about 45,000 tokens of filing.
export const CAPS = { business: 50_000, risk: 45_000, mdna: 45_000, people: 35_000 } as const;

async function getText(fetcher: Fetch, url: string, ua: string): Promise<string> {
  let res: Response;
  try {
    res = await fetcher(url, { headers: { "User-Agent": ua, "Accept-Encoding": "gzip, deflate" } });
  } catch (e) {
    throw new ReaderError("SEC unreachable: " + String((e as Error)?.message ?? e).slice(0, 120));
  }
  if (!res.ok) throw new ReaderError(`SEC answered ${res.status} for ${url}`, res.status === 404 ? 404 : 502);
  return await res.text();
}

/** The latest annual report and proxy statement listed in the filer's submissions. */
export async function latestFilings(fetcher: Fetch, ua: string, cik: string): Promise<{ annual: Filing; proxy: Filing | null }> {
  const j = JSON.parse(await getText(fetcher, `https://data.sec.gov/submissions/CIK${cik}.json`, ua));
  const r = j?.filings?.recent;
  if (!r?.form) throw new ReaderError("the SEC's filing list for this company is empty");
  const pick = (forms: string[]): Filing | null => {
    for (let i = 0; i < r.form.length; i++) {
      if (forms.includes(r.form[i]) && r.primaryDocument[i]) {
        const acc = r.accessionNumber[i];
        return {
          form: r.form[i], accession: acc, date: r.filingDate[i],
          url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${acc.replace(/-/g, "")}/${r.primaryDocument[i]}`,
        };
      }
    }
    return null;
  };
  const annual = pick(["10-K", "20-F"]);
  if (!annual) throw new ReaderError("no 10-K or 20-F in the filer's recent filings", 404);
  return { annual, proxy: annual.form === "10-K" ? pick(["DEF 14A"]) : null };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "\u2019", lsquo: "\u2018", rdquo: "\u201D", ldquo: "\u201C", mdash: "\u2014", ndash: "\u2013", bull: "\u2022", hellip: "\u2026" };

/** Filing HTML to plain text: the inline-XBRL header, scripts and styles out; block tags become line breaks. */
export function htmlToText(html: string): string {
  return html
    .replace(/<ix:header[\s\S]*?<\/ix:header>/gi, " ")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(p|div|tr|li|h[1-6]|br|table|section)\b[^>]*>/gi, "\n")
    .replace(/<\/?(td|th)\b[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[\u200b\u200c\u200d\ufeff]/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/**
 * The longest stretch from a start heading to the next end heading. A filing
 * names each item twice, in its table of contents and in the body; the body's
 * stretch is the long one.
 */
const CONTENTS_REACH = 3_000;

export function sliceSection(text: string, start: RegExp, end: RegExp): string {
  let best = "";
  const s = new RegExp(start.source, "gi");
  for (const m of text.matchAll(s)) {
    const from = m.index!;
    // Stop at the next end heading. A contents entry whose end heading is missing
    // stops instead at the start heading's next appearance, if that comes within
    // a contents line's reach; further on, a repeat is a running page header.
    const [toEnd, toStart] = [end, start].map((r) => {
      const e = new RegExp(r.source, "gi");
      e.lastIndex = from + m[0].length;
      return e.exec(text)?.index ?? Infinity;
    });
    const stop = Math.min(toStart < toEnd && toStart - from < CONTENTS_REACH ? toStart : toEnd, text.length, from + 400_000);
    const piece = text.slice(from, stop);
    if (piece.length > best.length) best = piece;
  }
  return best;
}

const H = (s: string) => new RegExp(`(^|\\n)\\s*item\\s*${s}`, "i");
const TENK = {
  business: [H("1\\.?\\s*business"), H("1a\\.?\\s*risk")],
  risk: [H("1a\\.?\\s*risk\\s*factors"), H("(1b|1c|2)\\.?\\s")],
  mdna: [H("7\\.?\\s*management.s\\s*discussion"), H("(7a|8)\\.?\\s")],
};
const TWENTYF = {
  business: [H("4\\.?\\s*information\\s*(on|about)\\s"), H("(4a|5)\\.?\\s")],
  // "D. Risk factors" or a bare "Risk Factors" heading line under Item 3.
  risk: [/(^|\n)\s*(item\s*3\.?\s*)?(d\.?\s*)?risk\s*factors\s*(\n|$)/i, H("4\\.?\\s")],
  mdna: [H("5\\.?\\s*operating\\s*and\\s*financial\\s*review"), H("6\\.?\\s")],
  people: [H("6\\.?\\s*directors,?\\s*senior\\s*management"), H("7\\.?\\s")],
};

function cut(key: keyof typeof CAPS, label: string, text: string): Section {
  const t = text.trim();
  return { key, label, text: t.slice(0, CAPS[key]), chars: t.length, cut: t.length > CAPS[key] };
}

/** The proxy's people: the compensation discussion and the director and officer biographies. */
function proxyPeople(text: string): string {
  // Whole heading lines only: proxies mention both titles in running text before the sections start.
  const cda = sliceSection(text, /(^|\n)\s*compensation\s+discussion\s+and\s+analysis\s*(\n|$)/i, /(^|\n)\s*(summary\s+compensation\s+table|compensation\s+committee\s+report)/i);
  const bios = sliceSection(text, /(^|\n)\s*(item\s*\d+\s*[\u2014\u2013:.-]\s*|proposal\s*\d+\s*[\u2014\u2013:.-]\s*)?election\s+of\s+directors\s*(\n|$)/i, /(^|\n)\s*(corporate\s+governance|(item|proposal)\s*\d+\s*[\u2014\u2013:.-])/i);
  return [bios.slice(0, 15_000), cda].filter(Boolean).join("\n\n");
}

export async function readFilings(fetcher: Fetch, ua: string, cik: string): Promise<Reading> {
  const { annual, proxy } = await latestFilings(fetcher, ua, cik);
  const annualText = htmlToText(await getText(fetcher, annual.url, ua));
  const P = annual.form === "20-F" ? TWENTYF : TENK;
  const sections: Section[] = [
    cut("business", annual.form === "20-F" ? "Item 4. Information on the company" : "Item 1. Business", sliceSection(annualText, P.business[0], P.business[1])),
    cut("risk", annual.form === "20-F" ? "Item 3.D Risk factors" : "Item 1A. Risk factors", sliceSection(annualText, P.risk[0], P.risk[1])),
    cut("mdna", annual.form === "20-F" ? "Item 5. Operating and financial review" : "Item 7. Management's discussion and analysis", sliceSection(annualText, P.mdna[0], P.mdna[1])),
  ];
  let proxyText = "";
  if (annual.form === "20-F") {
    sections.push(cut("people", "Item 6. Directors, senior management and employees", sliceSection(annualText, TWENTYF.people[0], TWENTYF.people[1])));
  } else if (proxy) {
    proxyText = htmlToText(await getText(fetcher, proxy.url, ua));
    sections.push(cut("people", "Proxy statement: directors and executive compensation", proxyPeople(proxyText)));
  }
  const empty = sections.filter((s) => s.chars < 2_000).map((s) => s.label);
  if (empty.length === sections.length) throw new ReaderError("none of the sections could be found in the filing's text");
  return { annual, proxy, sections, annualText, proxyText };
}

// ── the draft ───────────────────────────────────────────────────────────────
export const DRAFT_MODEL = "claude-opus-5-5";
export const DRAFT_EFFORT = "high";
export const DRAFT_MAX_TOKENS = 32_000;

export const DRAFT_INSTRUCTIONS = `You draft a Constellation read: seven lens judgments on one listed company, for a curator who will check, edit and approve them before anyone reads them. Draft from the filing sections and the financial snapshot you are given, and from nothing else.

The seven lenses run outside-in. L1 industry structure (Porter's five forces: is there profit in this arena). L2 value vector (which way value is migrating: toward this firm or away, and between which layers). L3 the moat. L4 the bet (what the firm is doing to capture value). L5 fragility (whether that bet holds together under strain: capex outrunning monetization, concentration, dependence). L6 leadership and culture (whether the people can execute it). L7 financial trajectory (whether the figures confirm it is working).

Deltas. Each lens carries one signed number in percentage points, signed toward a higher relative position against the peer set named as the basis: positive means the lens argues the company climbs against those peers, negative that it drags. Score relative to the basis, not absolutely: a strong moat that every peer shares earns no delta. The seven deltas must sum exactly to probability minus base rate. Set the deltas as the real weighing first, then the probability; do not reverse-engineer them.

Thesis. State the outcome (the company's relative position against the basis over the horizon), a base rate for that outcome before company evidence (the reference class, say which in basis), the probability, and a falsifier: a precise, dated condition under which the call is wrong. The filings are a single source, so the probability may not exceed 65. Name a single structural threat if one exists (the one fact that would break the thesis), otherwise leave it empty.

The moat (L3). Score all seven sub-dimensions: algorithm_ip, data, counter_positioning, network, scale, switching, regulation. Each is in exactly one state: reinforcing (a condition is broken), neutral (no condition is broken), eroding (the position is weakening), structural_threat, or absent (you could not examine it from these sections; say so rather than guess). Score for direction, including whether AI changes the direction (ai_direction), not whether the firm uses AI. A reinforcing sub-dimension, and only that, claims a fence: name the condition it breaks (fungibility: broken by brand or switching cost; arbitrage: broken by validated-outcome pricing; free_entry: broken by licences, networks, earned process, counter-positioning), the asset that breaks it, fence_origin (built by the firm, or granted by a state through a designation, licence or mandate; decide by the honest falsifier, not the origin story), clock_type (technical, commercial, regulatory_political; a granted fence is always regulatory_political), the valuation driver it protects (revenue growth, gross margin, operating margin, capital intensity or similar), and a falsifier with a date (YYYY-MM-DD): "the advantage erodes" is not a falsifier; "a competing system is qualified at a leading customer by 2028-12-31" is. Every other state sets the fence's condition, origin and clock to none and leaves its text fields empty. A cost advantage that breaks no condition is neutral: a cost advantage is not a position. Never record a half-life: mark it withheld, say why (no base rate for how fast a named fence decays), decided_by "method rule E2", and what would change it.

Forces (L1). All five, each once, intensity low, medium or high, or not_examined if the sections do not let you judge it.

Evidence. Cite the filing for each judgment: doc "annual" or "proxy", the section, and a quote copied word for word from the text you were given (one or two sentences, under 300 characters). Quotes are checked against the filing; a quote that is not in it is flagged to the curator. Use doc "none" with an empty quote only where no passage supports the point, and say so in the reasoning. People's culture signals carry a tier: filed (in the filing), reported (needs an outside report), inferred (your reading). Leaders: name, role, and the year they took it if the filing says.

Write plainly. No hedging words; state the judgment and its evidence.`;

export function draftPrompt(s: Snapshot, peers: string[], r: Reading): string {
  const parts = [
    `Company: ${s.name} (${s.ticker}). Annual report: ${r.annual.form} filed ${r.annual.date}, accession ${r.annual.accession}.` +
      (r.proxy ? ` Proxy statement: filed ${r.proxy.date}, accession ${r.proxy.accession}.` : ""),
    `Basis (the peer set the deltas are scored against): ${peers.length ? peers.join(", ") : "none named; score against the company's industry as you understand it from the filing, and say so in thesis.basis"}.`,
    "Financial snapshot (the figures, as the console computed them):\n" + renderPacket(s),
    ...r.sections.map((x) => `<section doc="${x.key === "people" && r.proxy ? "proxy" : "annual"}" name="${x.label}"${x.cut ? ` note="first ${x.text.length} of ${x.chars} characters"` : ""}>\n${x.text || "(not found in the filing)"}\n</section>`),
    "Draft the record.",
  ];
  return parts.join("\n\n");
}

export type DraftModel = (req: { model: string; effort: string; maxTokens: number; system: string; user: string; schema: unknown }) =>
  Promise<{ text: string; final: FinalUsage }>;

export type DraftResult = { content: Lenses; final: FinalUsage };

/** Run the model; the schema guarantees the shape, the gate later checks the meaning. */
export async function draftLenses(model: DraftModel, s: Snapshot, peers: string[], r: Reading): Promise<DraftResult> {
  const { text, final } = await model({
    model: DRAFT_MODEL, effort: DRAFT_EFFORT, maxTokens: DRAFT_MAX_TOKENS,
    system: DRAFT_INSTRUCTIONS, user: draftPrompt(s, peers, r), schema: DRAFT_SCHEMA,
  });
  if (final.stopReason === "refusal") throw new ReaderError(`the model declined (${final.stopCategory ?? "no category"})`);
  if (final.stopReason !== "end_turn") throw new ReaderError(`the draft stopped early (${final.stopReason}); nothing was saved`);
  let content: Lenses;
  try {
    content = JSON.parse(text) as Lenses;
  } catch {
    throw new ReaderError("the draft was not valid JSON");
  }
  return { content, final };
}

export const sourcesOf = (r: Reading) => [
  { form: r.annual.form, accession: r.annual.accession, date: r.annual.date, url: r.annual.url },
  ...(r.proxy ? [{ form: r.proxy.form, accession: r.proxy.accession, date: r.proxy.date, url: r.proxy.url }] : []),
].map((f) => ({ ...f, sections: r.sections.filter((x) => (f.form === "DEF 14A") === (x.key === "people" && !!r.proxy)).map((x) => ({ label: x.label, chars: x.chars, read: x.text.length })) }));

export { LENS_SCHEMA_VERSION };
