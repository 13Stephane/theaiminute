// Artifact 06's game engine must be byte-identical to before live AI, except for the
// edits listed in V26, and any game a table can play must pass the server's input validation.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { KINDS } from "../supabase/functions/ai/templates.ts";

const BEFORE = "83991ee";
const ROOT = new URL("..", import.meta.url).pathname;
const FILE = "06_policy_room.html"; // the policy room the course uses (v2.6)
const COPY = "artifacts/06_pandemic_policy_room.html"; // same page at a second address

// Everything v2.6 changed in the engine and the export, and nothing else: furlough protects
// jobs only as far as it is paid for.
const V26: [string, string][] = [
  ["unemployment barely moves. Slower recovery", "unemployment barely moves, as far as the money goes. Slower recovery"],
  ["function stepEconomy(g,e,dec,t,otherStartY){", `// Furlough protects jobs only as far as it is paid for. The mix sets how much it could
// protect; the money going to job protection sets how much of that is reached.
const SHIELD_FULL=2.5;   // % of GDP a quarter spent on job protection that buys the full effect
function jobShield(stim,shield){return Math.min(0.93,1.4*shield)*Math.min(1,stim*shield/SHIELD_FULL);}
function mixShield(mix){const m=mixShares(mix);return ARCH_KEYS.reduce((a,k)=>a+m[k]*ARCH[k].shield,0);}
function stepEconomy(g,e,dec,t,otherStartY){`],
  ["const eShield=Math.min(0.93,1.4*shield), dY", "const eShield=jobShield(stim,shield), dY"],
  ["version:1, team,", "version:2, team,"],
];
const original = new TextDecoder().decode(
  new Deno.Command("git", { args: ["show", `${BEFORE}:${FILE}`], cwd: ROOT }).outputSync().stdout,
);
const before = V26.reduce((s, [was, is]) => {
  assertEquals(s.split(was).length, 2, "expected once: " + was);
  return s.replace(was, () => is);
}, original);
const after = Deno.readTextFileSync(ROOT + FILE);

// Source of `function name(` or `const name=` up to its matching closing brace.
function block(src: string, head: string): string {
  const i = src.indexOf(head);
  if (i < 0) throw new Error("not found: " + head);
  let depth = 0, j = src.indexOf("{", i);
  for (; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) break;
  }
  return src.slice(i, j + 1);
}

const LINES = ["const QLABEL=", "const PANDEMIC=", "const SUPPLY=", "const NAT=", "const SENT_K=", "const ARCH_KEYS=", "const NATURAL_S=", "function qeBn(", "function qeLabel("];
const BLOCKS = [
  "const ARCH=", "const INIT=", "function newGame(", "function mixShares(", "function stepEconomy(", "function resolveQuarter(",
  "const ACTUAL=", "function actualRun(", "function scoreFromHist(", "function forwardRun(",
  "function renderFwd(", "function fallbackBrief(", "function fallbackDebrief(", "function explainScores(", "function showDebrief(",
];
const line = (s: string, head: string) => {
  const i = s.indexOf(head);
  if (i < 0) throw new Error("not found: " + head);
  return s.slice(i, s.indexOf("\n", i));
};

Deno.test("06: engine, ACTUAL, scoring, export and fallbacks are byte-identical", () => {
  for (const head of LINES) assertEquals(line(after, head), line(before, head), head);
  for (const head of BLOCKS) assertEquals(block(after, head), block(before, head), head);
  // Engine, scoring and content sections, start to end, as one unbroken string.
  const engine = (s: string) => s.slice(s.indexOf("/* =================== ENGINE"), s.indexOf("/* =================== STATE & UI"));
  assertEquals(engine(after), engine(before));
});

Deno.test("06's export is unchanged except that it now carries the euro-area index (STOXX)", () => {
  assertEquals(
    block(after, "function exportJSON(").replace("SPX:h.SPX,STOXX:h.STOXX,", "SPX:h.SPX,"),
    block(before, "function exportJSON("),
  );
});

// deno-lint-ignore no-explicit-any
const engineOf = (s: string): any => new Function(s.slice(s.indexOf("/* =================== ENGINE"), s.indexOf("/* =================== CONTENT")) +
  "; return {newGame, resolveQuarter, scoreFromHist, actualRun, ARCH_KEYS, jobShield: typeof jobShield === 'function' ? jobShield : null, mixShield: typeof mixShield === 'function' ? mixShield : null};")();
const all = (k: string) => Object.fromEntries(["cheques", "retention", "liquidity", "health", "infra"].map((x) => [x, x === k ? 100 : 0]));
// deno-lint-ignore no-explicit-any
const repeat = (E: any, d: unknown) => { const g = E.newGame(); for (let t = 0; t < 8; t++) E.resolveQuarter(g, d, d); return g.hist; };
// deno-lint-ignore no-explicit-any
const peak = (h: any[], e: "US" | "EU") => Math.max(...h.map((x) => x[e].U));

Deno.test("06: furlough protects nobody without money, and more money protects more, up to a ceiling", () => {
  const E = engineOf(after);
  assertEquals(E.jobShield(0, 1), 0);
  assertEquals([0.5, 1, 2, 2.5, 6, 12].map((m) => +E.jobShield(m, 1).toFixed(4)), [0.186, 0.372, 0.744, 0.93, 0.93, 0.93]);
  assertEquals(E.mixShield(all("retention")), 1);
  assertEquals(E.mixShield({ cheques: 0, retention: 0, liquidity: 0, health: 0, infra: 0 }), 0);
  // With no money, the mix makes no difference to jobs.
  const nothing = (k: string) => repeat(E, { r: 0, qe: 6, stim: 0, mix: all(k) }) as { US: { U: number }; EU: { U: number } }[];
  nothing("retention").forEach((q, i) => {
    const c = nothing("cheques")[i];
    assert(Math.abs(q.US.U - c.US.U) < 0.1 && Math.abs(q.EU.U - c.EU.U) < 0.1, "quarter " + i);
  });
  // With the same money, it still makes the difference the game is about.
  const paid = (k: string) => repeat(E, { r: 0, qe: 6, stim: 2.5, mix: all(k) });
  assert(peak(paid("retention"), "US") < 6 && peak(paid("cheques"), "US") > 10);
});

Deno.test("06: no plan that spends nothing beats the decisions really taken", () => {
  const score = (s: string) => {
    const E = engineOf(s);
    const free: number[] = [];
    for (let r = 0; r <= 3; r += 0.5) for (let qe = 0; qe <= 12; qe += 1) for (const k of E.ARCH_KEYS) {
      free.push(E.scoreFromHist(repeat(E, { r, qe, stim: 0, mix: all(k) })).teamScore);
    }
    return { real: E.scoreFromHist(E.actualRun()).teamScore, free: Math.max(...free) };
  };
  const was = score(original), is = score(after);
  console.log("      real decisions / best plan that spends nothing: v2.5", was, " v2.6", is);
  assert(was.free > was.real, "the flaw this version fixes");
  assert(is.free < is.real);
});

Deno.test("06: the decisions really taken still give roughly the real unemployment peaks", () => {
  // Quarterly peaks: US 13.0% (BLS, 2020 Q2); euro area about 8.6% (Eurostat, September 2020, as revised).
  const h = engineOf(after).actualRun();
  assert(peak(h, "US") >= 10 && peak(h, "US") <= 13.5, "US peak " + peak(h, "US"));
  assert(Math.abs(peak(h, "EU") - 8.6) < 1, "euro-area peak " + peak(h, "EU"));
});

Deno.test("06 is served from two addresses; both files must stay identical", () => {
  assertEquals(Deno.readTextFileSync(ROOT + COPY), after);
});

Deno.test("06: no direct Anthropic calls remain in 03 or 06", () => {
  for (const f of [FILE, COPY, "03_jobs_vs_tasks.html", "artifacts/03_jobs_vs_tasks_decomposer.html"]) {
    const s = Deno.readTextFileSync(ROOT + f);
    assertEquals(/api\.anthropic\.com|claude-sonnet-4-6|CALL_LIMIT/.test(s), false, f);
    assertEquals(/^const AI_URL = "(https:\/\/[a-z0-9]+\.supabase\.co\/functions\/v1\/ai)?";/m.test(s), true, f);
  }
});

Deno.test("06: random extreme games always pass the server's validators", () => {
  // Load the engine from the page and play it with random slider positions.
  const src = after.slice(after.indexOf("/* =================== ENGINE"), after.indexOf("/* =================== SCORING"));
  // deno-lint-ignore no-explicit-any
  const E: any = new Function(src + "; return {newGame, resolveQuarter, QLABEL};")();
  const pick = (lo: number, hi: number, step: number) => lo + step * Math.floor(Math.random() * ((hi - lo) / step + 1));
  const dec = (corner?: number) => ({
    r: corner === undefined ? pick(0, 3, 0.25) : corner ? 3 : 0,
    qe: corner === undefined ? pick(0, 12, 0.5) : corner ? 12 : 0,
    stim: corner === undefined ? pick(0, 12, 0.5) : corner ? 12 : 0,
    mix: { cheques: pick(0, 100, 1), retention: pick(0, 100, 1), liquidity: pick(0, 100, 1), health: pick(0, 100, 1), infra: pick(0, 100, 1) },
  });
  const econ = (e: { Y: number; U: number; pi: number }) => ({ Y: e.Y, U: e.U, pi: e.pi });
  const strip = (d: ReturnType<typeof dec>) => ({ r: d.r, qe: d.qe, stim: d.stim, mix: { ...d.mix } });
  for (let game = 0; game < 3000; game++) {
    const g = E.newGame();
    const corner = game < 4 ? [undefined, 0, 1, undefined][game] : undefined;
    for (let t = 0; t < 8; t++) {
      const us = dec(corner), eu = dec(corner === undefined ? undefined : 1 - corner);
      E.resolveQuarter(g, us, eu);
      const r = g.hist[t];
      KINDS["06.briefing"].validate({
        quarter: t, decisions: { US: strip(us), EU: strip(eu) },
        gauges: { US: econ(r.US), EU: econ(r.EU), SPX: r.SPX, FX: r.FX, stress: r.stress, spread: r.spread },
        rationale: {
          US: { cb: { tags: ["Fear overheating"], note: "" }, gov: { tags: [], note: "" } },
          EU: { cb: { tags: [], note: "" }, gov: { tags: ["Defend the spread", "Save fiscal space"], note: "hold" } },
        },
      });
    }
    // deno-lint-ignore no-explicit-any
    KINDS["06.debrief"].validate({ path: g.hist.map((h: any) => ({ US: econ(h.US), EU: econ(h.EU) })) });
  }
});

Deno.test("03 is served from two addresses; both files must stay identical", () => {
  assertEquals(
    Deno.readTextFileSync(ROOT + "artifacts/03_jobs_vs_tasks_decomposer.html"),
    Deno.readTextFileSync(ROOT + "03_jobs_vs_tasks.html"),
  );
});

Deno.test("the league table (07) scores teams with exactly the game's rubric", () => {
  const league = Deno.readTextFileSync(ROOT + "artifacts/07_policy_room_league_table.html");
  assertEquals(line(league, "const NATURAL_S="), line(after, "const NATURAL_S="));
  // The league table returns fewer fields; compare the scoring body up to its return line.
  const body = (s: string) => { const b = block(s, "function scoreFromHist("); return b.slice(0, b.indexOf("  return {")); };
  assertEquals(body(league), body(after));
});

Deno.test("round trip: two games exported by 06 and loaded into the league table (07)", () => {
  // The game's engine, scoring and export code, taken from the page itself.
  const engine = after.slice(after.indexOf("/* =================== ENGINE"), after.indexOf("/* =================== CONTENT"));
  const exportSrc = block(after, "function exportJSON(");
  // deno-lint-ignore no-explicit-any
  const game: any = new Function(engine + "\n" + exportSrc + `
    ; return { newGame, resolveQuarter, scoreFromHist, run(G, team) {
        let out = null;
        const $ = (id) => ({ value: team });
        const Blob = function (parts) { out = parts.join(""); };
        const URL = { createObjectURL: () => "blob:x" };
        const document = { createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } };
        new Function("G", "$", "Blob", "URL", "document", "scoreFromHist", exportJSON.toString() + "; exportJSON();")(G, $, Blob, URL, document, scoreFromHist);
        return out;
      } };`)();
  const play = (euMix: Record<string, number>) => {
    const g = game.newGame();
    for (let t = 0; t < 8; t++) {
      game.resolveQuarter(g,
        { r: 0.25, qe: 6, stim: 6, mix: { cheques: 60, retention: 10, liquidity: 15, health: 10, infra: 5 } },
        { r: 0, qe: 5, stim: 6, mix: euMix });
    }
    return g;
  };
  const gF = play({ cheques: 5, retention: 70, liquidity: 10, health: 10, infra: 5 });
  const gT = play({ cheques: 70, retention: 5, liquidity: 10, health: 10, infra: 5 });
  const fileF = game.run(gF, "Table F"), fileT = game.run(gT, "Table T");
  assertEquals(JSON.parse(fileF).quarters.map((q: { gauges: { STOXX: number } }) => q.gauges.STOXX), gF.hist.map((h: { STOXX: number }) => h.STOXX));

  // The league table's own code, up to its rendering.
  const league = Deno.readTextFileSync(ROOT + "artifacts/07_policy_room_league_table.html");
  const src = league.slice(league.indexOf("/* ===== same rubric"), league.indexOf("function render(){"));
  // deno-lint-ignore no-explicit-any
  const table: any = new Function("alert", "function render(){}\n" + src + "; return { addFile, crossTeamComment, get TEAMS(){ return TEAMS; } };")(() => {});
  table.addFile(fileF, "f.json");
  table.addFile(fileT, "t.json");
  const [tF, tT] = table.TEAMS;
  assertEquals([tF.score.teamScore, tT.score.teamScore], [game.scoreFromHist(gF.hist).teamScore, game.scoreFromHist(gT.hist).teamScore]);
  assertEquals([tF.euLead, tT.euLead], ["retention", "cheques"]);
  assertEquals(tF.hist.map((h: { STOXX: number }) => h.STOXX), gF.hist.map((h: { STOXX: number }) => h.STOXX)); // the STOXX chart plots STOXX
  const html = table.crossTeamComment([...table.TEAMS].sort((a: { score: { teamScore: number } }, b: { score: { teamScore: number } }) => b.score.teamScore - a.score.teamScore));
  const div = html.match(/THE DIVERGENCE<\/span>(.*?)<\/p>/)?.[1] ?? "";
  console.log("      divergence:", div.replace(/<[^>]+>/g, "").trim());
  assertEquals(div.includes("Furlough-led teams held peak euro-area unemployment"), true);
});
