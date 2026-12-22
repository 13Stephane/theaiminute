// Analyst views, typed in by the curator. Nothing is fetched: each row is what
// the curator read, on the date given, at the link given. Added and removed,
// never edited.
//
// POST /admin {action: "analyst_list"}                                  -> {views}
// POST /admin {action: "analyst_add", ticker, source, as_of, url, ...}  -> {views}
// POST /admin {action: "analyst_delete", id}                            -> {views}

export type AnalystView = {
  id: number; ticker: string; source: string; rating: string; analysts: number | null;
  target_low: number | null; target_mean: number | null; target_high: number | null; price: number | null;
  currency: string; forecast: string; as_of: string; url: string; note: string;
  created_at?: string; created_by?: string | null;
};
export type AnalystDb = {
  list(n: number): Promise<AnalystView[]>;
  insert(row: Omit<AnalystView, "id" | "created_at">): Promise<void>;
  remove(id: number): Promise<void>;
};
export class AnalystInputError extends Error {}

const textOf = (v: unknown, name: string, max: number, required = false) => {
  const t = typeof v === "string" ? v.trim() : "";
  if (required && !t) throw new AnalystInputError(`${name} is required`);
  if (t.length > max) throw new AnalystInputError(`${name}: at most ${max} characters`);
  return t;
};
const numberOf = (v: unknown, name: string): number | null => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 1e9) throw new AnalystInputError(`${name}: a positive number`);
  return n;
};

export async function analystAction(body: Record<string, unknown>, db: AnalystDb, email: string, now: Date) {
  if (body.action === "analyst_add") {
    const ticker = textOf(body.ticker, "ticker", 10, true).toUpperCase();
    if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(ticker)) throw new AnalystInputError("ticker: letters, digits, dot or hyphen");
    const as_of = textOf(body.as_of, "date", 10, true);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(as_of) || Number.isNaN(Date.parse(as_of))) throw new AnalystInputError("date: YYYY-MM-DD");
    if (Date.parse(as_of) > now.getTime() + 86_400_000) throw new AnalystInputError("date: not in the future");
    const url = textOf(body.url, "link", 500, true);
    let ok = false;
    try { ok = new URL(url).protocol === "https:"; } catch { /* not a URL */ }
    if (!ok) throw new AnalystInputError("link: an https:// address");
    const currency = (textOf(body.currency, "currency", 3) || "USD").toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new AnalystInputError("currency: three letters, such as USD or DKK");
    const rating = textOf(body.rating, "rating", 30), forecast = textOf(body.forecast, "forecast", 300);
    const count = numberOf(body.analysts, "number of analysts");
    const target_low = numberOf(body.target_low, "low target"), target_mean = numberOf(body.target_mean, "average target"), target_high = numberOf(body.target_high, "high target");
    if (!rating && !forecast && target_mean === null) throw new AnalystInputError("give a rating, an average target or a forecast");
    if ((target_low !== null && target_high !== null && target_low > target_high)) throw new AnalystInputError("the low target is above the high target");
    await db.insert({
      ticker, source: textOf(body.source, "source", 40, true), rating, analysts: count === null ? null : Math.round(count),
      target_low, target_mean, target_high, price: numberOf(body.price, "share price"), currency, forecast, as_of, url,
      note: textOf(body.note, "note", 300), created_by: email,
    });
  } else if (body.action === "analyst_delete") {
    const id = numberOf(body.id, "id");
    if (id === null) throw new AnalystInputError("id is required");
    await db.remove(id);
  } else if (body.action !== "analyst_list") {
    throw new AnalystInputError("unknown action");
  }
  return { views: await db.list(200) };
}
