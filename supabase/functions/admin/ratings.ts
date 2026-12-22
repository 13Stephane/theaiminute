// Staff and customer ratings, typed in by the curator from public review sites.
// Nothing is fetched or scraped: each row is what the curator read, on the date
// given, at the link given. Rows are added and removed, never edited.
//
// POST /admin {action: "rating_list", ticker?}  -> {ratings}
// POST /admin {action: "rating_add", ticker, audience, source, rating, scale?, culture?, reviews?, as_of, url, note?} -> {ratings}
// POST /admin {action: "rating_delete", id}     -> {ratings}

export type Rating = {
  id: number; ticker: string; audience: "staff" | "customers"; source: string; rating: number; scale: number;
  culture: number | null; reviews: number | null; as_of: string; url: string; note: string;
  created_at?: string; created_by?: string | null;
};
export type RatingsDb = {
  list(ticker: string | null, n: number): Promise<Rating[]>;
  insert(row: Omit<Rating, "id" | "created_at">): Promise<void>;
  remove(id: number): Promise<void>;
};

export class RatingInputError extends Error {}

const TICKER_RE = /^[A-Z][A-Z0-9.-]{0,9}$/;
const tickerOf = (v: unknown) => {
  const t = typeof v === "string" ? v.trim().toUpperCase() : "";
  if (!TICKER_RE.test(t)) throw new RatingInputError("ticker: letters, digits, dot or hyphen");
  return t;
};
const textOf = (v: unknown, name: string, max: number, required = true) => {
  const t = typeof v === "string" ? v.trim() : "";
  if (required && !t) throw new RatingInputError(`${name} is required`);
  if (t.length > max) throw new RatingInputError(`${name}: at most ${max} characters`);
  return t;
};
const numberOf = (v: unknown, name: string, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) throw new RatingInputError(`${name}: a number from ${min} to ${max}`);
  return n;
};
const optional = <T>(v: unknown, f: (v: unknown) => T): T | null => (v === undefined || v === null || v === "" ? null : f(v));

export async function ratingAction(body: Record<string, unknown>, db: RatingsDb, email: string, now: Date) {
  let filter: string | null = null;
  if (body.action === "rating_add") {
    const audience = body.audience;
    if (audience !== "staff" && audience !== "customers") throw new RatingInputError("audience: staff or customers");
    const scale = optional(body.scale, (v) => numberOf(v, "scale", 1, 100)) ?? 5;
    const as_of = textOf(body.as_of, "date", 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(as_of) || Number.isNaN(Date.parse(as_of))) throw new RatingInputError("date: YYYY-MM-DD");
    if (Date.parse(as_of) > now.getTime() + 86_400_000) throw new RatingInputError("date: not in the future");
    const url = textOf(body.url, "link", 500);
    let ok = false;
    try { ok = new URL(url).protocol === "https:"; } catch { /* not a URL */ }
    if (!ok) throw new RatingInputError("link: an https:// address");
    const reviews = optional(body.reviews, (v) => numberOf(v, "number of reviews", 0, 1e10));
    filter = tickerOf(body.ticker);
    await db.insert({
      ticker: filter, audience, source: textOf(body.source, "source", 40),
      rating: numberOf(body.rating, "rating", 0, scale), scale,
      culture: audience === "staff" ? optional(body.culture, (v) => numberOf(v, "culture and values", 0, scale)) : null,
      reviews: reviews === null ? null : Math.round(reviews), as_of, url, note: textOf(body.note, "note", 300, false), created_by: email,
    });
  } else if (body.action === "rating_delete") {
    await db.remove(numberOf(body.id, "id", 1, Number.MAX_SAFE_INTEGER));
  } else if (body.action !== "rating_list") {
    throw new RatingInputError("unknown action");
  } else if (body.ticker) {
    filter = tickerOf(body.ticker);
  }
  return { ratings: await db.list(body.action === "rating_list" ? filter : null, 200) };
}
