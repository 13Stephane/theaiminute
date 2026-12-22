// Staff and customer ratings: typed in by the curator, shown with date and link.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { ratingAction, RatingInputError } from "../supabase/functions/admin/ratings.ts";
import { handle } from "../supabase/functions/constellation/handler.ts";
import * as C from "../constellation/lib.js";
import { MemRatings } from "./constellation_ratingsdb.ts";

const NOW = new Date("2026-12-22T12:00:00Z");
const ok = { action: "rating_add", ticker: "amzn", audience: "staff", source: "Glassdoor", rating: "3.6", culture: "3.4", reviews: "1200", as_of: "2026-12-22", url: "https://www.glassdoor.com/x" };
const add = (m: MemRatings, over: Record<string, unknown> = {}) => ratingAction({ ...ok, ...over }, m.db(), "admin@example.com", NOW);

Deno.test("a rating is saved as typed, with its date and link", async () => {
  const m = new MemRatings();
  const { ratings } = await add(m);
  assertEquals(ratings.length, 1);
  assertEquals([ratings[0].ticker, ratings[0].rating, ratings[0].scale, ratings[0].culture, ratings[0].reviews], ["AMZN", 3.6, 5, 3.4, 1200]);
});

Deno.test("customers carry no culture score", async () => {
  const m = new MemRatings();
  const { ratings } = await add(m, { audience: "customers", source: "Trustpilot" });
  assertEquals(ratings[0].culture, null);
});

Deno.test("bad entries are refused and nothing is saved", async () => {
  const m = new MemRatings();
  for (const over of [{ rating: 7 }, { rating: "" }, { url: "javascript:alert(1)" }, { url: "http://x.com" }, { as_of: "2027-02-01" }, { audience: "investors" }, { source: "" }, { culture: 9 }]) {
    await assertRejects(() => add(m, over), RatingInputError);
  }
  assertEquals(m.rows.length, 0);
});

Deno.test("a rating can be removed", async () => {
  const m = new MemRatings();
  await add(m);
  const { ratings } = await ratingAction({ action: "rating_delete", id: m.rows[0].id }, m.db(), "a@b.c", NOW);
  assertEquals(ratings.length, 0);
});

Deno.test("public route: the company and its peers only, without who entered them", async () => {
  const m = new MemRatings();
  await add(m);
  await add(m, { ticker: "WMT" });
  await add(m, { ticker: "KO" });
  const call = (q: string) => handle(new Request(`https://x/constellation/ratings?tickers=${q}`, { headers: { origin: "https://www.theaiminute.blog" } }), {
    store: { ratings: (t: string[]) => Promise.resolve(m.publicRows(t)) },
  } as never);
  const res = await call("amzn,WMT");
  assertEquals(res.status, 200);
  const { ratings } = await res.json();
  assertEquals(ratings.map((r: { ticker: string }) => r.ticker), ["AMZN", "WMT"]);
  assert(!("created_by" in ratings[0]));
  assertEquals((await call("")).status, 400);
  assertEquals((await call("A,B,C,D,E,F,G,H,I,J")).status, 400);
});

Deno.test("page: newest entry per source, peers beside the company, gaps named, text escaped", () => {
  const row = (ticker: string, over = {}) => ({ ticker, audience: "staff", source: "Glassdoor", rating: 3.5, scale: 5, culture: 3.2, reviews: 10, as_of: "2026-10-01", url: "https://g.com", note: "", ...over });
  const html = C.ratingsTables([row("AMZN"), row("AMZN", { rating: 3.9, as_of: "2026-12-01" }), row("WMT", { note: "<b>x</b>" })], ["AMZN", "WMT", "COST"]);
  assert(html.includes("3.9 / 5"));
  assertEquals(html.split("3.5 / 5").length - 1, 1); // WMT's only: AMZN's older entry is gone
  assert(html.includes("&lt;b&gt;x"));
  assert(html.includes("No staff rating entered for COST."));
  assert(html.includes("No customer rating entered for AMZN, WMT, COST."));
});
