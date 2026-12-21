// What one model call cost, from the usage the API reports.
//
// Rates in USD per million tokens, Claude API list prices checked 21 Dec 2026
// (platform.claude.com/docs/en/about-claude/pricing). Cache writes use the
// 5-minute TTL (1.25x input). Each log row stores RATE_CARD so a price change
// never rewrites history; bump it with any edit below.

export const RATE_CARD = "2026-12-21";

export type Rate = { input: number; output: number; cacheWrite: number; cacheRead: number };

export const RATES: Record<string, Rate> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  // Models a server-side fallback can hand over to.
  "claude-opus-5": { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  "claude-sonnet-5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.2 },
};

// A model missing from the card is priced at the card's highest rates and the
// row says so: the cap errs toward stopping early, never late.
const CEILING: Rate = {
  input: Math.max(...Object.values(RATES).map((r) => r.input)),
  output: Math.max(...Object.values(RATES).map((r) => r.output)),
  cacheWrite: Math.max(...Object.values(RATES).map((r) => r.cacheWrite)),
  cacheRead: Math.max(...Object.values(RATES).map((r) => r.cacheRead)),
};

// Refusals before any output in these categories are not billed
// (docs: build-with-claude/refusals-and-fallback/pricing). Every other refusal is.
const UNBILLED_BEFORE_OUTPUT = new Set<string | null>(["cyber", "cryptanalysis", "general_harms", null]);

export type Tokens = { input: number; cacheWrite: number; cacheRead: number; output: number };

export type Attempt = Tokens & { model: string; type: "message" | "fallback_message" };

// What the handler knows when the stream ends.
export type FinalUsage = {
  model: string;                       // the model that produced the returned message
  stopReason: string | null;
  stopCategory: string | null;         // stop_details.category on a refusal
  usage: Tokens;                       // top-level usage: the last attempt only
  attempts: Attempt[] | null;          // usage.iterations, when a fallback ran
  handovers: (string | null)[];        // trigger category of each fallback block, in order
};

export type Priced = { costUsd: number; tokens: Tokens; unpriced: string[] };

const price = (t: Tokens, r: Rate) =>
  (t.input * r.input + t.output * r.output + t.cacheWrite * r.cacheWrite + t.cacheRead * r.cacheRead) / 1e6;

export function priceCall(f: FinalUsage): Priced {
  const attempts: Attempt[] = f.attempts?.length
    ? f.attempts
    : [{ ...f.usage, model: f.model, type: "message" }];
  const tokens: Tokens = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  const unpriced: string[] = [];
  let cost = 0;
  attempts.forEach((a, k) => {
    for (const key of ["input", "cacheWrite", "cacheRead", "output"] as const) tokens[key] += a[key];
    const last = k === attempts.length - 1;
    // Which refusal ended this attempt, if any: a handover's trigger, or the final stop.
    const declined = !last ? true : f.stopReason === "refusal";
    const category = !last ? (f.handovers[k] ?? null) : f.stopCategory;
    if (declined && a.output === 0 && UNBILLED_BEFORE_OUTPUT.has(category)) return;
    const rate = RATES[a.model];
    if (!rate) unpriced.push(a.model);
    cost += price(a, rate ?? CEILING);
  });
  return { costUsd: Math.round(cost * 1e6) / 1e6, tokens, unpriced };
}

// What caching saved on a set of calls to one model: reads at the read rate
// instead of the input rate, less the premium paid to write.
export function cacheSaving(model: string, t: Pick<Tokens, "cacheWrite" | "cacheRead">): number {
  const r = RATES[model];
  if (!r) return 0;
  return (t.cacheRead * (r.input - r.cacheRead) - t.cacheWrite * (r.cacheWrite - r.input)) / 1e6;
}
