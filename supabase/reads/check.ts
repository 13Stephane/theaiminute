// Check a read written outside the tool before importing it into /admin.
// Runs the same steps as lens_import: reads the company's latest filings from the
// SEC (free), checks every quote word for word, runs the gate, prints the derived
// synthesis and bridge. Exits 1 if the gate lists errors.
//
//   SEC_USER_AGENT="TheAIMinute Constellation you@example.com" \
//   deno run --allow-net --allow-read --allow-env supabase/reads/check.ts supabase/reads/AMZN.json
//   ... --sections  also writes the sections read to supabase/reads/.filings/<TICKER>/ for drafting
//
// A read file is {ticker, peers, content} where content is the lens record
// (supabase/functions/constellation/lenses.ts, type Lenses).

import { companyFacts, resolveCik, userAgentOk } from "../functions/constellation/edgar.ts";
import { derive, gate, type Lenses, quotes, unverifiedQuotes } from "../functions/constellation/lenses.ts";
import { readFilings } from "../functions/constellation/reader.ts";
import { buildSnapshot } from "../functions/constellation/snapshot.ts";

const path = Deno.args.find((a) => !a.startsWith("--"));
const ua = Deno.env.get("SEC_USER_AGENT") ?? "";
if (!path) throw new Error("usage: check.ts <read.json> [--sections]");
if (!userAgentOk(ua)) throw new Error("set SEC_USER_AGENT to a name and a contact email");

const file = JSON.parse(await Deno.readTextFile(path)) as { ticker: string; peers: string[]; content: Lenses };
const fetcher = (u: string, i?: RequestInit) => fetch(u, i);
const { cik, name } = await resolveCik(fetcher, ua, file.ticker);
const snap = buildSnapshot(await companyFacts(fetcher, ua, cik), file.ticker);
const r = await readFilings(fetcher, ua, snap.cik);
console.log(`${name} (${file.ticker}) · ${r.annual.form} filed ${r.annual.date}${r.proxy ? ` · proxy filed ${r.proxy.date}` : ""} · basis ${file.peers.join(", ") || "none"}`);

if (Deno.args.includes("--sections")) {
  const dir = new URL(`./.filings/${file.ticker}/`, new URL(path, `file://${Deno.cwd()}/`));
  await Deno.mkdir(dir, { recursive: true });
  for (const s of r.sections) await Deno.writeTextFile(new URL(`${s.key}.txt`, dir), s.text);
  console.log(`sections written to ${dir.pathname}`);
}

const unverified = unverifiedQuotes(file.content, { annual: r.annualText, proxy: r.proxyText });
const g = gate(file.content, unverified);
console.log(`\nquotes: ${quotes(file.content).length} cited, ${unverified.length} not found word for word`);
for (const e of g.errors) console.log("  ERROR   " + e);
for (const w of g.warnings) console.log("  warning " + w);
if (!g.errors.length) {
  const d = derive(file.content);
  console.log(`\nsynthesis: net ${d.synthesis.net_index} (${d.synthesis.reinforcing} reinforcing, ${d.synthesis.eroding} eroding, ${d.synthesis.structural_threat} threats, ${d.synthesis.absent} not examined)`);
  console.log(`position: ${d.position.quadrant ?? "not placed"} · fences: ${d.fences.map((f) => f.dim).join(", ") || "none"}`);
  console.log(`bridge: ${file.content.thesis.base_rate}% ${d.bridge.sum >= 0 ? "+" : "-"} ${Math.abs(d.bridge.sum)} = ${file.content.thesis.probability}%`);
}
console.log(g.errors.length ? `\nGATE: ${g.errors.length} error(s); fix before importing` : "\nGATE: clean; ready to import");
Deno.exit(g.errors.length ? 1 : 0);
