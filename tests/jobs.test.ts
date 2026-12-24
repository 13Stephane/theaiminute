// Artifact 03: the headline follows the group's own numbers, and every example
// button works without live AI. Runs the page's whole script on a stand-in page.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { KINDS } from "../supabase/functions/ai/templates.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const html = Deno.readTextFileSync(ROOT + "03_jobs_vs_tasks.html");
const EXAMPLES = ["Radiologist", "Financial controller", "Marketing manager", "Recruiter", "Equity research analyst"];
type Task = { task: string; type: string; why: string; time: number; value: number };
type Row = [type: string, time: number, value: number];

// deno-lint-ignore no-explicit-any
type Any = any;
function el(): Any {
  const kids: Any[] = [];
  return {
    style: {}, dataset: {}, value: "", innerHTML: "", textContent: "", className: "", disabled: false, kids,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild(k: Any) { kids.push(k); return k; },
    addEventListener() {}, setAttribute() {}, focus() {}, select() {}, scrollIntoView() {},
    querySelectorAll: () => [], querySelector: () => null,
  };
}
function page() {
  const js = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
  const els: Record<string, Any> = {};
  const get = (id: string) => els[id] ??= el();
  const document = {
    getElementById: get, createElement: el, body: el(),
    querySelectorAll: () => [], querySelector: () => null, addEventListener() {},
  };
  const store = { getItem: () => null, setItem() {}, removeItem() {} };
  const offline = () => Promise.reject(new Error("offline"));
  const P = new Function("document", "localStorage", "fetch", "location", "window", "navigator",
    js + ";return {run,buildOwn,renderAll,FALLBACK,get tasks(){return tasks},set tasks(t){tasks=t},get own(){return ownMode}};",
  )(document, store, offline, { search: "", href: "", hostname: "x" }, { addEventListener() {}, localStorage: store }, {});
  const plain = (id: string) => String(els[id].innerHTML).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return {
    P, els, headline: () => plain("headline"),
    says(rows: Row[]) {
      P.tasks = rows.map(([type, time, value], i) => ({ task: "Task " + i, type, why: "", time, value }));
      P.renderAll();
      return plain("headline");
    },
    async role(job: string) { els.job.value = job; await P.run(); },
    own(lines: string[]) { get("job").value = "Head of procurement"; get("ownList").value = lines.join("\n"); P.buildOwn(); },
  };
}

Deno.test("03: 'only' and 'the worth concentrates' appear only when the numbers say so", () => {
  const { says } = page();
  const share = (t: number, v: number): Row[] => [["automate", t, v], ["human", 100 - t, 100 - v]];
  for (let t = 0; t <= 100; t += 5) {
    for (let v = 0; v <= 100; v += 5) {
      const s = says(share(t, v)), at = `${t}% of the week, ${v}% of the value: ${s}`;
      assertEquals(/but only|is where the worth concentrates/.test(s), v < t - 5 && v <= 50, at);
      assertEquals(/most of the worth sits in what AI can take over/.test(s), v > 50 && Math.abs(v - t) > 5, at);
      assertEquals(/worth more than the time it takes/.test(s), v > t + 5 && v <= 50, at);
      assertEquals(/in step/.test(s), Math.abs(v - t) <= 5, at);
    }
  }
});

Deno.test("03: all human, nothing automated and everything automated each get their own words", () => {
  const { says } = page();
  assert(says([["human", 50, 50], ["human", 50, 50]]).includes("You kept every task human."));
  assert(says([["augment", 50, 50], ["human", 50, 50]]).includes("You put no task under automate"));
  assert(says([["automate", 50, 50], ["automate", 50, 50]]).includes("You put every task under automate."));
});

Deno.test("03: 'the three views' are described as they are", () => {
  const { says } = page();
  assert(says([["automate", 50, 50], ["human", 50, 50]]).includes("give about the same answer"));
  assert(says([["automate", 50, 20], ["human", 50, 80]]).includes("differ by up to 30 points"));
  assert(says([["automate", 70, 20], ["human", 30, 80]]).includes("says a third"));
});

Deno.test("03: a group's own list gets no conclusion until it is sorted and weighted both ways", () => {
  const { P, els, own, headline } = page();
  own(["Run supplier tenders", "Negotiate contracts", "Coach the buyers"]);
  const waits = (words: string) => {
    P.renderAll();
    assert(headline().includes(words), headline());
    assert(!headline().includes("Exposed to AI"), headline());
    assertEquals(els.dividend.style.display, "none");
  };
  waits("0 of 3 tasks sorted.");
  P.tasks[0].type = "automate"; waits("1 of 3 tasks sorted.");
  P.tasks[1].type = "human"; P.tasks[2].type = "human"; waits("Now weight them by time.");
  P.tasks[0].time = 10; waits("Now weight them by value.");
  P.tasks[0].value = 90; P.renderAll();
  assert(headline().includes("most of the worth sits in what AI can take over"), headline());
  assertEquals(els.dividend.style.display, "");
});

Deno.test("03: every example button loads its own job without live AI", async () => {
  const { P, els } = page();
  assertEquals(els.examples.kids.map((b: Any) => b.textContent), EXAMPLES);
  const seen = new Set<string>();
  for (const b of els.examples.kids) {
    b.onclick();
    await new Promise((r) => setTimeout(r, 0));
    assertEquals(P.tasks, P.FALLBACK[b.textContent.toLowerCase()], b.textContent);
    assert(els.status.textContent.includes("loaded a worked example"), els.status.textContent);
    seen.add(P.tasks[0].task);
  }
  assertEquals(seen.size, EXAMPLES.length);
});

Deno.test("03: the three new examples add up to 100 and pass the server's checks", () => {
  const { P } = page();
  for (const job of EXAMPLES.slice(2)) {
    const tasks: Task[] = P.FALLBACK[job.toLowerCase()];
    for (const k of ["time", "value"] as const) assertEquals(tasks.reduce((a, t) => a + t[k], 0), 100, `${job} ${k}`);
    assertEquals(new Set(tasks.map((t) => t.task)).size, tasks.length);
    assertEquals(new Set(tasks.map((t) => t.type)).size, 3);
    const sent = tasks.map(({ task, type, time, value }) => ({ task, type, time, value }));
    assert(KINDS["03.review"].validate({ job, tasks: sent }), job);
  }
});

Deno.test("03: a role with no example never shows another job's cards", async () => {
  const { P, els, role } = page();
  await role("Finance teacher");
  assertEquals(P.tasks, []);
  assertEquals(els.results.style.display, "none");
  assertEquals(els.byo.style.display, "block");
  await role("Senior radiologist");
  assertEquals(P.tasks, P.FALLBACK["radiologist"]);
  assertEquals(els.results.style.display, "block");
});

Deno.test("03: a group's own list survives a role that can't be decomposed", async () => {
  const { P, els, own, role } = page();
  own(["Run supplier tenders", "Negotiate contracts", "Coach the buyers"]);
  await role("Head of purchasing");
  assertEquals(P.tasks.length, 3);
  assertEquals(P.own, true);
  assertEquals(els.results.style.display, "block");
  assert(els.status.textContent.includes("Your own list is still here."));
});
