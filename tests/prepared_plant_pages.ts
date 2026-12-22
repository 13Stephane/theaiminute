// The Prepared Plant, played through its real pages before a room: a console,
// a wall and a phone per seat (four tables of four), three rounds, the
// reckoning, the debrief and the deletions. It runs on this computer only: the
// real game server with in-memory tables (tests/dev_server.ts), never Supabase.
// It does not check the database, its migrations or the deployed function.
//
//   deno run --allow-net --allow-read --allow-write --allow-env --allow-run tests/prepared_plant_pages.ts
//
//   --out=<folder>   where the pictures go (default: a new temporary folder)
//   --seed=<n>       the room's dice (default 2027)
//
// It stops at the first step that breaks, says what the page showed, and exits
// with 1. Warnings are things a person would trip over that don't stop a game.

import { Chrome, type Page, sleep } from "./chrome.ts";

const arg = (k: string, d: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const OUT = arg("out", "") || await Deno.makeTempDir({ prefix: "prepared-plant-pages-" });
const SEED = arg("seed", "2027");
await Deno.mkdir(OUT, { recursive: true });

const TABLES = [["Halvøy table", "Halvoy"], ["Kaldvik table", "Kaldvik"], ["Nodula table", "Nodula"], ["Switchyard table", "Switchyard"]];
const SEATS = ["tech", "ops", "market", "finance"];
const NAMES: Record<string, string> = { tech: "Technology", ops: "Operations", market: "Market and policy", finance: "Finance" };
// what a sensible table reaches for first; the rest of the hand follows
const WANT: Record<number, string[]> = { 1: ["Test", "Build", "Raise"], 2: ["Build", "Rent", "Ready"], 3: ["Build", "Rent", "Ready"] };

type Phone = { page: Page; table: number; seat: string };
const warnings = new Set<string>();
const report: string[] = [];
let pages: Page[] = [], current = "";

function need(ok: unknown, what: string) { if (!ok) throw new Error(what); }
const each = <T>(xs: T[], fn: (x: T, i: number) => Promise<unknown>) => Promise.all(xs.map(fn));

async function step(name: string, fn: () => Promise<string | void>) {
  current = name;
  const t = Date.now(), note = await fn();
  const line = `Passed  ${name}${note ? " · " + note : ""}  (${((Date.now() - t) / 1000).toFixed(1)} s)`; // a slow step is a slow computer, or a page to look at
  report.push(line);
  console.log(line);
}

// What no page should show or do, at any moment.
async function healthy(ps: Page[]) {
  await each(ps, async (p) => {
    need(!p.problems.length, `${p.name}: ${p.problems[0]}`);
    const t = await p.text();
    const bad = t.match(/\bundefined\b|\bNaN\b|\[object |\bnull\b/i);
    need(!bad, `${p.name}: the page shows "${bad?.[0]}" near "${t.slice(Math.max(0, (bad?.index ?? 0) - 40), (bad?.index ?? 0) + 30).replace(/\s+/g, " ")}"`);
    if (p.name.includes(" · ")) {
      const wide = await p.js<number>("document.documentElement.scrollWidth - window.innerWidth");
      if (wide > 1) warnings.add(`${p.name}: the phone page is ${wide} px wider than the screen`);
    }
  });
}

const port = (() => { const l = Deno.listen({ hostname: "127.0.0.1", port: 0 }); const p = (l.addr as Deno.NetAddr).port; l.close(); return p; })();
const site = `http://127.0.0.1:${port}`, PP = site + "/artifacts/prepared-plant/";
const server = new Deno.Command(Deno.execPath(), {
  args: ["run", "--allow-net", "--allow-read", "--allow-env", "--allow-run=git", new URL("dev_server.ts", import.meta.url).pathname],
  env: { PORT: String(port), REAL: "" }, stdout: "null", stderr: "null",
}).spawn();
const chrome = await Chrome.start().catch(async (e) => { server.kill(); await server.status; throw e; });

let failed = "";
try {
  for (let i = 0; ; i++) {
    try { await (await fetch(PP + "pp.js")).body?.cancel(); break; } catch { need(i < 150, "The local server did not start."); await sleep(100); }
  }
  const desk = await chrome.device("Console", 1440, 900), wall = await chrome.device("Wall", 1920, 1080);
  pages = [desk, wall];
  const phones: Phone[] = [];
  const room = () => desk.js("S && S.room");
  const table = (i: number) => phones.filter((p) => p.table === i);
  const seatAt = (i: number, id: string) => table(i).find((p) => p.seat === id)!;
  let roomCode = "", codes: string[] = [], links: string[] = [];

  await step("The console refuses a wrong code and accepts the right one", async () => {
    await desk.goto(PP + "console.html?live");
    await desk.type("#fc", "not-the-code", "the code field");
    await desk.press("Enter");
    await desk.until(`document.body.innerText.includes("not recognised")`, "the wrong code to be refused");
    desk.problems = [];
    await desk.type("#fc", "dev-facilitator", "the code field");
    await desk.press("Enter");
    await desk.until(`document.body.innerText.includes("New room")`, "the rooms page");
  });

  await step("The console creates a room for four tables", async () => {
    await desk.pick(`document.querySelector("#rt")`, "4", "the number of tables");
    for (const [i, [name, company]] of TABLES.entries()) {
      const row = `document.querySelectorAll("tbody")[document.querySelectorAll("tbody").length - 1].rows[${i}]`;
      await desk.js(`(() => { const e = ${row}.querySelector("input"); e.value = ${JSON.stringify(name)}; e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await desk.pick(`${row}.querySelector('[aria-label="Company"]')`, company, name);
    }
    await desk.type("#rs", SEED, "the seed");
    need(await desk.js(`document.querySelector("#rf").checked`), "Console: pathways are not fixed by default, so a seat could be left without a memo");
    await desk.press("Create the room");
    await desk.until(`S && S.room.phase === "setup" && document.body.innerText.includes("Waiting for every team to seal")`, "the new room");
    ({ roomCode, codes, links } = await desk.js(`({ roomCode: S.codes.room, codes: S.teamsFull.map((t) => S.codes.teams[t.id]), links: [...document.querySelectorAll("a")].filter((a) => a.innerText === "join link").map((a) => a.href) })`));
    need(links.length === 4 && codes.length === 4, "Console: it does not show a code and a join link for each table");
    need(new Set([...codes, roomCode]).size === 5, "Console: two codes are the same");
    return "room and four team codes shown";
  });

  await step("The wall opens with the room code", async () => {
    await wall.goto(PP + "wall.html?live");
    await wall.type("#rc", roomCode, "the room code field");
    await wall.click(`document.querySelector("form button")`, "the wall's button");
    await wall.until(`!!document.querySelector("#stage")`, "the wall");
  });

  await step("Sixteen phones join, one per seat", async () => {
    await each(TABLES.flatMap((_, i) => SEATS.map((seat) => ({ i, seat }))), async ({ i, seat }) => {
      const page = await chrome.device(`${TABLES[i][0]} · ${NAMES[seat]}`, 390, 844, true);
      phones.push({ page, table: i, seat });
      if (seat === "tech") { // one phone per table types the codes from the card; the others use the link
        await page.goto(PP + "team.html?live");
        await page.type("#rc", roomCode.toLowerCase(), "the room code field");
        await page.type("#tc", codes[i].toLowerCase(), "the team code field");
        await page.press("Join");
      } else await page.goto(links[i]);
      await page.until(`document.body.innerText.toLowerCase().includes("pick your seat")`, "the list of seats");
      await page.press(NAMES[seat]);
      await page.until(`seat === "${seat}" && S && S.me.joined.includes("${seat}")`, "the seat to be taken");
    });
    phones.sort((a, b) => a.table - b.table || SEATS.indexOf(a.seat) - SEATS.indexOf(b.seat)); // the same order in every run
    pages.push(...phones.map((p) => p.page));
    await desk.until(`S.teamsFull.every((t) => t.joined.length === 4)`, "all sixteen seats on the console");
    return "typed codes and join links both work";
  });

  await step("Every table seals its choices", async () => {
    await each([0, 1, 2, 3], async (i) => {
      const p = table(i)[0].page;
      if (await p.js(`S.me.choices.pathways.length > 1`)) await p.click(`document.querySelector('[onclick*="seal(\\'path\\'"]')`, "the first pathway");
      await p.click(`document.querySelectorAll('[onclick*="seal(\\'stance\\'"]')[${i % 2}]`, "a stance");
      await p.until(`S.me.sealed && document.body.innerText.includes("Sealed.")`, "the choices to be sealed");
    });
    await desk.until(`S.teams.every((t) => t.sealed)`, "four sealed tables on the console");
    await healthy(pages);
  });

  for (const r of [1, 2, 3]) {
    const year = [0, 2029, 2033, 2037][r];
    await step(`${year}: the round opens on every screen`, async () => {
      await desk.press(`Open round ${r}`);
      await each(phones, (p) => p.page.until(`S.room.round === ${r} && S.room.phase === "plan"`, `round ${r}`));
      await wall.until(`S.room.round === ${r} && document.body.innerText.includes("${year}")`, `${year} on the wall`);
      await healthy(pages);
    });

    await step(`${year}: every seat has a memo of its own`, async () => {
      const texts = await each(phones, async (p) => {
        const t = await p.page.js<string | null>(`document.querySelector(".memo") && document.querySelector(".memo").innerText`);
        need(t && t.length > 40, `${p.page.name}: no memo in ${year}`);
        return t;
      }) as string[];
      need(new Set(texts).size === phones.length, `Two seats have the same memo in ${year}`);
    });

    const tabled = [0, 0, 0, 0]; // cards each table put down this round
    await step(`${year}: every seat sends an estimate and tables cards`, async () => {
      await each(phones, async (p, i) => {
        if (r === 1 && i === 0) { // the slider already stands at 50, so only the button can send it
          await p.page.press("Send 50%");
          await p.page.until(`!!myEst()`, "the estimate of 50% to be sent");
        } else await p.page.click(`document.querySelector("#est")`, "the estimate slider", [0.2, 0.35, 0.65, 0.8][(i + r) % 4]);
        await p.page.until(`!!myEst() && document.body.innerText.includes("Sent. Only you and the debrief see it.")`, "the estimate to be sent");
        const cards = await p.page.js<string[]>(`(() => { const want = ${JSON.stringify(WANT[r])}, on = myHand().filter((h) => !h.off); return [...on.filter((h) => want.includes(h.id)), ...on.filter((h) => !want.includes(h.id) && h.id !== "Pivot")].slice(0, 2).map((h) => h.card); })()`);
        for (const card of new Set(cards)) {
          await p.page.click(`document.querySelector('[onclick="act.table(\\'${card}\\')"]:not([disabled])')`, `the ${card} card`);
          await p.page.until(`(S.me.tabled[seat] || []).includes("${card}")`, `${card} on the table`);
          tabled[p.table]++;
        }
      });
    });

    if (r === 1) await step(`${year}: a phone that was scrolled still shows a teammate's change`, async () => {
      const a = seatAt(3, await phones[0].page.js(`S.me.lead`)).page, b = seatAt(3, "finance").page;
      await a.js(`document.addEventListener("pointercancel", () => (window.cancelled = true))`);
      await a.scroll(-300);
      need(await a.js(`!!window.cancelled`), `${a.name}: the scroll did not cancel the touch, so this step proves nothing`);
      const card = await b.js<string>(`S.me.tabled.finance[0]`);
      for (const on of [false, true]) { // taken back, then tabled again
        await b.click(`document.querySelector('[onclick="act.table(\\'${card}\\')"]:not([disabled])')`, `the ${card} card`);
        await a.until(`(S.me.tabled.finance || []).includes("${card}") === ${on} && lastJSON === JSON.stringify(S)`, `the page to redraw after a teammate's change`);
      }
    });

    await step(`${year}: a phone that loses the network or reloads carries on`, async () => {
      const a = seatAt(1, "ops").page, b = seatAt(2, "market").page;
      await a.setOffline(true);
      await a.until(`document.body.innerText.includes("You are offline")`, "the offline message");
      await a.setOffline(false);
      a.problems = [];
      await a.until(`!document.body.innerText.includes("You are offline")`, "the page to recover");
      await b.cdp("Page.reload");
      await sleep(300);
      await b.until(`typeof S !== "undefined" && S && seat === "market" && !!myEst()`, "the same seat and estimate after a reload");
    });

    await step(`${year}: each lead sends the table's actions`, async () => {
      const sent = await each([0, 1, 2, 3], async (i) => {
        const id = await table(i)[0].page.js<string>(`S.me.lead`), p = seatAt(i, id).page;
        await p.until(`Object.values(S.me.tabled).flat().length === ${tabled[i]}`, `the ${tabled[i]} tabled cards`);
        const ids = await p.js<string[]>(`(() => { const want = ${JSON.stringify(WANT[r])}, seen = new Set(); const hs = Object.values(S.me.tabled).flat().map(handOf).filter((h) => h && !h.off && !seen.has(h.card) && seen.add(h.card)); return hs.sort((x, y) => want.includes(y.id) - want.includes(x.id)).map((h) => h.id); })()`);
        let n = 0;
        for (const c of ids) {
          if (n === 3) break;
          await p.click(`document.querySelector('[onclick="act.place(\\'${c}\\')"]')`, `the tabled card ${c}`);
          await p.until(`draft.slots.some((s) => s.id === "${c}")`, `${c} in an action slot`);
          if (await p.js(`!!missing(draft)`)) {
            const chip = `document.querySelector('[onclick^="act.target(${n},"]')`;
            if (await p.js(`!!${chip}`)) await p.click(chip, `a target for ${c}`);
          }
          await p.until(`!missing(draft) && (draft.msg || document.body.innerText.includes("of 3 actions"))`, `${c} to be sent`);
          await sleep(500);
          await p.until(`draft.msg || document.body.innerText.includes("Sent · ")`, `an answer about ${c}`);
          if (await p.js(`!!draft.msg`)) {
            await p.click(`document.querySelector('[onclick="act.unplace(${n})"]')`, `${c}, to take it back`);
            p.problems = p.problems.filter((x) => x !== "HTTP 400 from /prepared-plant/api/round/submit");
            await p.until(`document.body.innerText.includes("Sent · ")`, "the remaining actions to be sent");
          } else n++;
        }
        if (n < 3) warnings.add(`${TABLES[i][0]}, ${year}: it could send ${n} of three actions (${ids.length} cards tabled, ${await p.js(`tok(S.me.state.tokens)`)} tokens)`);
        return n;
      }) as number[];
      need(sent.some((n) => n > 0), `No table could send an action in ${year}`);
      const playing = sent.filter((n) => n > 0).length;
      await desk.until(`S.submissions.filter((s) => s.round === ${r} && s.cards.length).length === ${playing}`, `${playing} sent tables on the console`);
      await healthy(pages);
      return `${sent.join(", ")} actions`;
    });

    if (r === 1) {
      await phones[0].page.shot(OUT + "/1-phone-plan.png");
      await desk.shot(OUT + "/2-console-plan.png");
      await wall.shot(OUT + "/3-wall-plan.png");
    }

    await step(`${year}: a phone receives only its own answers`, async () => {
      await each(phones, async (p) => {
        const seen = await p.page.js<string[]>(`S.me.estimates.concat(S.me.taps).map((e) => e.seat)`);
        need(seen.every((s) => s === p.seat || s === "team"), `${p.page.name}: the phone was sent the answers of ${seen.join(", ")}`);
      });
    });

    await step(`${year}: the round locks, and every seat answers the three statements`, async () => {
      await desk.press("Lock the round");
      await each(phones, async (p, i) => {
        await p.page.until(`S.room.phase === "locked"`, "the lock");
        need(!await p.page.js(`!!document.querySelector(".memo")`), `${p.page.name}: the memo is still there after the lock`);
        for (const [k, key] of ["said", "asked", "agree"].entries()) {
          await p.page.click(`document.querySelector('[onclick="act.tap(\\'${key}\\',${(i + k + r) % 3 !== 0})"]')`, `an answer to "${key}"`);
        }
        await p.page.until(`!!myTaps()`, "the three answers to be sent");
        if (await p.page.js(`isLead()`)) {
          await p.page.click(`document.querySelector("#test")`, "the team estimate slider", 0.7);
          await p.page.until(`!!teamEst()`, "the team estimate to be sent");
          await p.page.click(`document.querySelector('[onclick^="act.fact("]')`, "a memo fact");
          await p.page.until(`teamEst().facts.length === 1`, "the memo fact to be saved");
        }
      });
      await healthy(pages);
    });

    await step(`${year}: the console resolves the round, step by step`, async () => {
      const n = await desk.js<number>(`S.steps.length`);
      for (let k = 0; k < n; k++) {
        need((await room()).applied === k, `Console: step ${k} was skipped or applied twice`);
        await desk.click(`document.querySelector('[onclick="act.next()"]')`, `step ${k + 1}`);
        await desk.until(`!busy && S.room.applied === ${k + 1}`, `step ${k + 1} to be applied`);
      }
      need((await room()).phase === "resolved", "Console: the round is not resolved after its last step");
      await desk.press("Replay the round");
      await desk.until(`msg.includes("the same state")`, "the replay to match");
      await each(phones, (p) => p.page.until(`S.room.phase === "resolved"`, "the resolved round"));
      await wall.until(`S.room.phase === "resolved"`, "the resolved round");
      await healthy(pages);
      const over = await wall.js<string[]>(`[...document.querySelectorAll("#stage *")].filter((e) => e.children.length === 0 && e.textContent.trim() && (e.offsetTop + e.offsetHeight > 1082 || e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== "inline")).map((e) => e.textContent.trim().slice(0, 50))`);
      if (over.length) warnings.add(`Wall, ${year}: text runs off the screen: ${over[0]}`);
      if (r === 2) { await wall.shot(OUT + "/4-wall-resolved.png"); await desk.shot(OUT + "/5-console-resolved.png"); }
      return `${n} steps, and the replay gives the same result`;
    });
  }

  await step("2040: the reckoning gives every table a result", async () => {
    await desk.press("The 2040 reckoning");
    await desk.until(`S.room.phase === "done" && S.results && S.results.length === 4`, "four results");
    await each(phones, (p) => p.page.until(`S.room.phase === "done"`, "the end of the game"));
    await wall.until(`document.body.innerText.toLowerCase().includes("the 2040 reckoning")`, "the end of the game");
    need((await desk.text()).toLowerCase().includes("what to ask each team"), "Console: the questions for the debrief are missing");
    await healthy(pages);
    await desk.shot(OUT + "/6-console-results.png");
    const flags = await desk.js<number>(`S.mistakes.reduce((n, x) => n + x.found.length, 0)`);
    return `${flags} question${flags === 1 ? "" : "s"} for the facilitator`;
  });

  await step("The debrief opens and all five parts draw", async () => {
    await desk.press("Open the debrief");
    await desk.until(`location.pathname.includes("debrief") && typeof D !== "undefined" && !!D`, "the debrief", 40000);
    for (let k = 0; k < 5; k++) {
      await desk.click(`document.querySelectorAll(".tabs button")[${k}]`, `part ${k + 1}`);
      await desk.until(`part === ${k} && document.querySelector(".wrap h1")`, `part ${k + 1}`);
      const t = await desk.text();
      for (const [name] of TABLES) need(t.includes(name), `Debrief, part ${k + 1}: ${name} is missing`);
      await healthy([desk]);
      await desk.shot(`${OUT}/7-debrief-${k + 1}.png`);
    }
  });

  await step("The debrief counts the three answers and never says whose they were", async () => {
    const ok = await desk.js(`D.taps.length === 4 && D.taps.every((t) => t.rounds.every((x) => x.of === 4 && !("seats" in x)))`);
    need(ok, "Debrief: the answers are missing, or their data still names the seats");
    await desk.click(`document.querySelectorAll(".tabs button")[3]`, "part 4");
    need(!await desk.js(`!!document.querySelector(".wrap td[title]")`), "Debrief: pointing at a count still shows who answered what");
  });

  await step("The console deletes one player's entries, and only those", async () => {
    await desk.goto(PP + "console.html?live");
    await desk.until(`S && S.room.phase === "done"`, "the room");
    const results = await desk.js<string>(`JSON.stringify(S.results)`);
    await desk.click(`document.querySelector("#dd summary")`, `"Delete one player's entries"`);
    await desk.pick(`document.querySelector("#ds")`, "t2|ops", "the player");
    await desk.click(`document.querySelector('[onclick="act.delSeat()"]')`, "the delete button");
    await desk.until(`!busy && !S.estimates.some((e) => e.team_id === "t2" && e.seat === "ops")`, "the entries to go");
    need(desk.dialogs.length === 1, "Console: it deleted without asking first");
    const left = await desk.js(`({ e: S.estimates.length, t: S.taps.length, ops: S.taps.some((x) => x.team_id === "t2" && x.seat === "ops"), r: JSON.stringify(S.results) })`);
    need(!left.ops, "Console: the player's three answers are still there");
    need(left.e === 57 && left.t === 45, `Console: ${left.e} estimates and ${left.t} answers are left, not 57 and 45`);
    need(left.r === results, "Console: deleting one player's entries changed the results");
    await healthy([desk]);
  });

  await step("The console deletes the room, and every device is signed out", async () => {
    await healthy(pages);
    await desk.click(`document.querySelector('[onclick="act.rooms()"]')`, `"Rooms"`);
    await desk.until(`rooms && rooms.length === 1 && document.body.innerText.includes("New room")`, "the list of rooms");
    await desk.click(`document.querySelector('[onclick^="act.delRoom("]')`, "the delete button");
    await desk.until(`!busy && rooms && rooms.length === 0`, "the room to go");
    need(desk.dialogs.length === 2, "Console: it deleted the room without asking first");
    await each(phones, (p) => p.page.until(`!codes && !!document.querySelector("#rc")`, "the phone to be signed out"));
    await wall.until(`!codes && !!document.querySelector("#rc")`, "the wall to be signed out");
  });
} catch (e) {
  failed = (e as Error).message;
  console.log(`FAILED  ${current}\n        ${failed}`);
  const who = pages.find((p) => failed.startsWith(p.name + ":")) ?? pages[0];
  if (who) {
    try {
      await who.shot(OUT + "/failed.png");
      const toast = await who.js<string>(`(document.querySelector("#toast.show") || {}).textContent || ""`);
      if (toast) console.log(`        Its last message: ${toast}`);
      for (const x of who.problems.slice(0, 3)) if (!failed.includes(x)) console.log(`        Also: ${x}`);
      console.log(`        ${who.name} showed: ${(await who.text()).replace(/\s+/g, " ").slice(0, 300)}`);
    } catch { /* the page is gone */ }
  }
} finally {
  await chrome.stop();
  try { server.kill(); } catch { /* already gone */ }
  await server.status;
}

for (const w of warnings) console.log("Warning " + w);
console.log(failed ? `\nDo not open the room. ${report.length} steps passed before this one broke.` : `\nAll ${report.length} steps passed, with ${warnings.size} warning${warnings.size === 1 ? "" : "s"}.`);
console.log("Pictures: " + OUT);
Deno.exit(failed ? 1 : 0);
