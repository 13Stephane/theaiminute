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

const RULES = JSON.parse(await Deno.readTextFile(new URL("../supabase/functions/prepared-plant/rules.json", import.meta.url)));
const DEBRIEF_ONLY = "For the debrief only. It doesn't change the game.";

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
    need(!/board firm/i.test(t), `${p.name}: it still says "board firm"`);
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
  const kept = [false, false]; // unfinished actions that survived a reload, and a change of seat
  let held = false; // a tap that lasted through a redraw still counted
  const ended = new Map<number, number>(); // each table's tokens at the end of the last round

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
    await desk.until(`S && S.room.phase === "setup" && document.body.innerText.includes(${JSON.stringify(`Waiting for ${TABLES.slice(0, 3).map((t) => t[0]).join(", ")} and 1 more to seal`)})`, "the new room, naming the tables that have not sealed");
    ({ roomCode, codes, links } = await desk.js(`({ roomCode: S.codes.room, codes: S.teamsFull.map((t) => S.codes.teams[t.id]), links: [...document.querySelectorAll("a")].filter((a) => a.innerText === "join link").map((a) => a.href) })`));
    need(links.length === 4 && codes.length === 4, "Console: it does not show a code and a join link for each table");
    need(new Set([...codes, roomCode]).size === 5, "Console: two codes are the same");
    const shown = await desk.js<string>(`document.querySelector("#codes").innerText`);
    need([roomCode, ...codes].every((c) => shown.includes(c)), "Console: a code is missing from the codes panel");
    return "room and four team codes shown";
  });

  await step("The wall opens with the room code", async () => {
    await wall.goto(PP + "wall.html?live");
    await wall.type("#rc", roomCode, "the room code field");
    await wall.click(`document.querySelector("form button")`, "the wall's button");
    await wall.until(`!!document.querySelector("#stage")`, "the wall");
    const name = await desk.js<string>(`S.room.name`), seen = await wall.text();
    need(seen.includes(name) && seen.includes(roomCode.toUpperCase()), "Wall: it does not say which room it shows");
    need(!codes.some((c) => seen.includes(c)), "Wall: it shows a team's code");
    await wall.press("Change room");
    await wall.type("#rc", roomCode, "the room code field after leaving the room");
    await wall.click(`document.querySelector("form button")`, "the wall's button");
    await wall.until(`!!document.querySelector("#stage")`, "the wall again");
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
      const told = await p.js<{ stance: boolean; path: boolean }>(`({ stance: [...document.querySelectorAll('[onclick*="seal(\\'stance\\'"]')].every((b) => /you can't:.{8}/i.test(b.innerText) && /you gain:.{8}/i.test(b.innerText)), path: S.me.choices.pathways.every((x) => x.note && document.body.innerText.includes(x.note)) })`);
      need(told.stance, `${p.name}: a stance does not say what it rules out and what it gains`);
      need(told.path, `${p.name}: a pathway does not say what it means`);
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
      await each(phones, async (p) => { // what the phone was sent, not only what it shows
        const sent = await p.page.js<string[]>(`S.me.memos.map((m) => m.reader)`);
        need(sent.length && sent.every((x) => x === p.seat), `${p.page.name}: the phone was sent the memos of ${sent.join(", ") || "nobody"}`);
      });
    });

    await step(`${year}: the screens say who does what, what estimates are for, and that odds can shift`, async () => {
      await each(phones, async (p) => {
        const x = await p.page.js(`({ how: document.querySelector("#how")?.innerText ?? "", lead: seatName(S.me.lead), mine: isLead(), text: document.body.innerText })`);
        need(/alone:/i.test(x.how) && /together:/i.test(x.how), `${p.page.name}: it does not say when to work alone and when to talk`);
        need(x.mine ? /you decide:/i.test(x.how) : /the lead decides:/i.test(x.how) && x.how.includes(x.lead), `${p.page.name}: it does not say who decides`);
        need(x.text.includes(DEBRIEF_ONLY), `${p.page.name}: the estimate does not say what it is for`);
        const bid = await p.page.js<{ note: string; to: string[]; path: string } | null>(`(() => { const h = myHand().find((c) => c.id === "Bid"); return h && { note: h.note, to: h.targets.map((t) => t.id), path: S.me.path }; })()`);
        if (bid) {
          need(/pays you \d/.test(bid.note), `${p.page.name}: the Bid card does not say what a contract pays`);
          const wrong = bid.to.filter((n) => !RULES.pathways[bid.path].needs.includes(n));
          need(!wrong.length, `${p.page.name}: it can bid for ${wrong.join(", ")}, which its pathway does not serve`);
        }
      });
      const odds = await wall.js(`(() => { const e = document.querySelector(".odds"); if (!e) return null; const b = e.getBoundingClientRect(); return { text: e.innerText, seen: b.top > 0 && b.bottom <= innerHeight }; })()`);
      need(odds?.seen && /hidden/i.test(odds.text), "Wall: it does not say that something hidden can shift the odds");
      need(/early/i.test(odds.text) === /late/i.test(odds.text), "Wall: it says which way a need leans"); // its strength may be shown, its direction may not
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
            const seen = await p.js<string>(`(() => { const o = document.querySelector("#opt-" + draft.slots[${n}].card); if (!o) return "missing"; const b = o.getBoundingClientRect(); return b.top >= -1 && b.top < innerHeight - 40 ? "" : "off the screen, at " + Math.round(b.top); })()`);
            need(!seen, `${p.name}: the options for ${c} are ${seen}`);
            if (i < 2 && !kept[i]) { // table one reloads with the action unfinished, table two leaves the seat and returns
              if (i === 0) { await p.cdp("Page.reload"); await sleep(300); }
              else { await sleep(600); await p.press("Change seat"); await p.until(`!seat`, "the list of seats"); await p.press(NAMES[id]); }
              await p.until(`typeof S !== "undefined" && S && seat === "${id}" && !!document.querySelector(".status")`, "the lead's page to come back");
              const back = await p.js<string>(`draft && draft.slots[${n}] && draft.slots[${n}].id === "${c}" && missing(draft) ? "" : JSON.stringify(draft && draft.slots)`);
              need(!back, `${p.name}: after ${i ? "a change of seat" : "a reload"}, the unfinished ${c} is lost: ${back}`);
              kept[i] = true;
            }
            const chip = `document.querySelector('[onclick^="act.target(${n},"]')`;
            if (i === 2 && !held && await p.js(`!!${chip}`)) { // table three's finger is down while the page saves: the tap must still count
              await p.click(`document.querySelector('[onclick="act.unplace(${n})"]')`, `${c}, to take it back`);
              await sleep(600);
              await p.click(`document.querySelector('[onclick="act.place(\\'${c}\\')"]')`, `the tabled card ${c}`);
              await p.until(`!!${chip}`, `the options for ${c}`);
              await p.hold(chip, 600);
              await sleep(200);
              need(!await p.js(`!!missing(draft)`), `${p.name}: a tap on an option for ${c} was lost, because the page redrew under the finger`);
              held = true;
            }
            if (await p.js(`!!missing(draft) && !!${chip}`)) await p.click(chip, `a target for ${c}`);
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
        const lock = await p.page.js(`({ facts: S.me.facts.length, lead: isLead(), times: document.body.innerText.split(${JSON.stringify(DEBRIEF_ONLY)}).length - 1 })`);
        need(lock.lead ? lock.facts > 0 : !lock.facts, `${p.page.name}: ${lock.lead ? "the lead has no memo facts to tick" : "a seat that doesn't lead was sent the memo facts"}`);
        need(lock.times === (lock.lead ? 3 : 1), `${p.page.name}: "for the debrief only" shows ${lock.times} times after the lock`);
        for (const [k, key] of ["said", "asked", "agree"].entries()) {
          if (k === 1 && r === 1 && i % 5 === 0) { // a reload between two answers
            await p.page.cdp("Page.reload");
            await sleep(300);
            await p.page.until(`typeof S !== "undefined" && S && seat === "${p.seat}" && !!document.querySelector('[onclick^="act.tap("]')`, "the three statements after a reload");
            need(await p.page.js(`!!local.taps && typeof local.taps.said === "boolean"`), `${p.page.name}: a reload lost the first of the three answers`);
          }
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

    // Rounds one and three use the console's three presses; round two goes one step at a time.
    const single = r === 2;
    await step(`${year}: the console resolves the round, ${single ? "one step at a time" : "in three presses"}`, async () => {
      if (await desk.js<boolean>(`document.querySelector("#one").checked`) !== single) await desk.click(`document.querySelector("#one")`, "the one-step box");
      await desk.until(`/every seat has answered/i.test(document.querySelector("#missing")?.innerText ?? "")`, "the console to say every seat has answered");
      const n = await desk.js<number>(`S.steps.length`), dice = await desk.js<number>(`S.steps.indexOf("shocks")`);
      const stops = single ? Array.from({ length: n }, (_, k) => k + 1) : [dice, dice + 1, n];
      let at = 0;
      for (const to of stops) {
        need((await room()).applied === at, `Console: the round is at step ${(await room()).applied}, not ${at}`);
        const label = await desk.js<string>(`document.querySelector('[onclick="act.next()"]').innerText`);
        need(/roll the dice/i.test(label) === (at === dice), `Console: before step ${at + 1} the button says "${label}"`);
        await desk.click(`document.querySelector('[onclick="act.next()"]')`, `the press to step ${to}`);
        await desk.until(`!busy && S.room.applied >= ${to}`, `step ${to} to be applied`);
        at = to;
      }
      need((await room()).applied === n, "Console: the round went past its last step");
      need((await room()).phase === "resolved", "Console: the round is not resolved after its last step");
      await desk.press("Replay the round");
      await desk.until(`msg.includes("the same state")`, "the replay to match");
      await each(phones, (p) => p.page.until(`S.room.phase === "resolved"`, "the resolved round"));
      await wall.until(`S.room.phase === "resolved"`, "the resolved round");
      await healthy(pages);
      const over = await wall.js<string[]>(`[...document.querySelectorAll("#stage *")].filter((e) => e.children.length === 0 && e.textContent.trim() && (e.offsetTop + e.offsetHeight > 1082 || e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== "inline")).map((e) => e.textContent.trim().slice(0, 50))`);
      if (over.length) warnings.add(`Wall, ${year}: text runs off the screen: ${over[0]}`);
      if (r === 2) { await wall.shot(OUT + "/4-wall-resolved.png"); await desk.shot(OUT + "/5-console-resolved.png"); }
      return `${stops.length} presses, and the replay gives the same result`;
    });

    await step(`${year}: each phone sums up its own round, and the wall names nobody who was paid`, async () => {
      await each(phones, async (p) => {
        const x = await p.page.js(`({ c: S.me.recap, tokens: S.me.state.tokens, sent: S.me.submission ? S.me.submission.cards.length : 0, text: document.querySelector(".recap")?.innerText ?? "" })`);
        need(x.c && x.text, `${p.page.name}: there is no summary of the round`);
        const sum = x.c.start + [...x.c.actions, ...x.c.other].reduce((t: number, a: { tokens: number }) => t + a.tokens, 0);
        need(Math.abs(sum - x.c.end) < 0.011, `${p.page.name}: the summary's lines add up to ${sum}, not ${x.c.end}`);
        need(Math.abs(x.c.end - x.tokens) < 0.011, `${p.page.name}: the summary ends at ${x.c.end} tokens, but the team has ${x.tokens}`);
        need(x.c.actions.length === x.sent, `${p.page.name}: ${x.sent} actions sent, ${x.c.actions.length} in the summary`);
        const last = ended.get(p.table);
        need(last === undefined || p.seat !== "tech" || Math.abs(last - x.c.start) < 0.011, `${p.page.name}: the round starts at ${x.c.start} tokens, but the last one ended at ${last}`);
      });
      for (const p of phones) ended.set(p.table, await p.page.js<number>(`S.me.recap.end`));
      const w = await wall.js(`({ recap: S.recap, names: S.teams.flatMap((t) => [t.name, t.companyName]).filter(Boolean), text: document.body.innerText })`);
      need(w.recap && /what the room saw/i.test(w.text), "Wall: there is no summary of the round");
      const named = w.names.find((n: string) => JSON.stringify(w.recap).includes(n));
      need(!named, `Wall: the summary of who was paid names ${named}`);
      if (r === 1) { await wall.shot(OUT + "/4a-wall-recap.png"); await phones[0].page.shot(OUT + "/4b-phone-recap.png"); }
      // The pause: two questions on every screen after rounds one and two, none after round three.
      const screens = [desk, wall, ...phones.map((p) => p.page)];
      const pauses = await each(screens, (p) => p.js(`({ data: S.pause, text: document.querySelector("#pause")?.innerText ?? "", left: document.querySelector("#pause .pauseLeft")?.innerText ?? "" })`)) as { data: { until: string; questions: string[] } | null; text: string; left: string }[];
      for (const [k, x] of pauses.entries()) {
        const who = screens[k].name;
        if (r === 3) { need(!x.data && !x.text, `${who}: there is a pause after the last round`); continue; }
        need(x.data && x.text, `${who}: the pause is missing`);
        need(x.data!.questions.length === 2 && x.data!.until === pauses[0].data!.until, `${who}: the pause differs from the console's`);
        need(/^[0-2]:[0-5][0-9]$/.test(x.left), `${who}: the countdown says "${x.left}"`);
        if (k > 0) need(x.data!.questions.every((q) => x.text.includes(q)), `${who}: a question is missing from the pause`);
      }
      if (r < 3) await each(phones, async (p) => {
        const x = await p.page.js(`({ next: seatName(S.me.nextLead), text: document.querySelector("#pause").innerText })`);
        need(x.next && x.text.includes(x.next), `${p.page.name}: the pause does not name the next lead`);
      });
      const failedCards = await each(phones.filter((p) => p.seat === "tech"), (p) => p.page.js(`S.me.recap.actions.filter((a) => !a.ok).map((a) => a.label + ": " + a.text)`));
      const no = (failedCards as string[][]).flat();
      return no.length ? `did not work: ${no.join("; ")}` : "every action worked";
    });
  }

  await step("Unfinished actions came back, and a slow tap still counted", async () => {
    need(kept[0] && kept[1] && held, "No lead had an unfinished action to test, so this run proves nothing about it");
  });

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
