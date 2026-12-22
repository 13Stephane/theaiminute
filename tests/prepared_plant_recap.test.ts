// The round summaries (supabase/functions/prepared-plant/recap.ts) and the
// console's three presses. The golden games are the check that matters: in
// every round of every game, each team's summary goes from its balance at the
// start to its balance at the end with every token explained.

import { assert, assertAlmostEquals, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { STEPS } from "../supabase/functions/prepared-plant/engine.ts";
import { type Bundle, type Card, replay, YEARS } from "../supabase/functions/prepared-plant/game.ts";
import { teamRecap, wallRecap } from "../supabase/functions/prepared-plant/recap.ts";
import { RULES } from "../supabase/functions/prepared-plant/handler.ts";
import { GOLDEN, playGolden, setup } from "./prepared_plant_play.ts";

// deno-lint-ignore no-explicit-any
const bundle = (t: any): Bundle => ({ room: t.rooms[0], teams: t.teams, seats: t.seats, rounds: t.rounds, submissions: t.submissions, estimates: t.estimates, taps: t.decision_taps, memos: t.memo_deals, tabled: t.tabled, log: t.events_log }) as Bundle;

Deno.test("golden games: every team's round adds up, every token is explained, every outcome matches the board", async () => {
  const seen: Record<string, Set<boolean>> = {};
  const failures = new Set<string>();
  for (const game of GOLDEN.games) {
    const { db } = await playGolden(game);
    const b = bundle(db.tables), teams = [...b.teams].sort((x, y) => x.ord - y.ord);
    for (const r of [1, 2, 3]) {
      const a = replay(RULES, b, { round: r, applied: 0, reckoned: false }, false).world!;
      const z = replay(RULES, b, { round: r, applied: STEPS.length, reckoned: false }, false).world!;
      teams.forEach((t, i) => {
        const c = teamRecap(RULES, b, i, r), at = `seed ${game.seed}, ${t.id}, round ${r}`;
        assertEquals(c.year, YEARS[r - 1]);
        const moved = [...c.actions, ...c.other].reduce((s, x) => s + x.tokens, 0);
        assertAlmostEquals(c.start, a.teams[i].tokens, 0.006, at);
        assertAlmostEquals(c.end, z.teams[i].tokens, 0.006, at);
        assertAlmostEquals(c.start + moved, c.end, 0.05, at);
        // an engine item name here is a token nobody explained, or an action called a failure that was paid for
        for (const o of c.other) assertFalse(/^[a-z_]+(:|$)/.test(o.label), `${at}: unexplained ${o.label}`);
        const cards: Card[] = b.submissions.find((s) => s.team_id === t.id && s.round === r)?.cards ?? [];
        assertEquals(c.actions.length, cards.length, at);
        const x = a.teams[i], y = z.teams[i];
        cards.forEach((k, n) => {
          const o = c.actions[n], what = `${at}: ${o.label}: ${o.text}`;
          (seen[k.card] ??= new Set()).add(o.ok);
          if (!o.ok) { assertEquals(o.tokens, 0, what); failures.add(o.text.replace(/^\S+ (was not free|did not agree)/, "X $1")); }
          if (k.card === "Bid") assertEquals(o.ok, y.log[r - 1].includes("WonBid"), what);
          if (k.card === "Retire" || k.target === "retire") assertEquals(o.ok, y.legacy < x.legacy, what);
          if (k.card === "Pivot") assertEquals(o.ok, y.pivoted && !x.pivoted, what);
          if (k.card === "Ally" && k.target!.startsWith("t")) assertEquals(o.ok, y.ally === teams.findIndex((q) => q.id === k.target), what);
          if (k.card === "Build" && o.ok) assertEquals(y.comp[k.target as "P"], "own", what);
        });
      });
      const w = wallRecap(RULES, z, r);
      for (const n of w.landed) assertEquals(n.paid, z.teams.filter((t) => t.ready_at_landing[n.id] === "surge").length);
    }
  }
  // the golden games must keep exercising both outcomes, or the checks above prove little
  for (const k of ["Ally", "Bid", "Build", "Market", "Position", "Rent"]) assertEquals(seen[k]?.size, 2, `${k}: ${[...(seen[k] ?? [])]}`);
  assert(failures.size >= 6, [...failures].join(" | "));
});

async function room(id: string) {
  const { db, send } = setup();
  const c = await send("POST", "/api/room/create", { id, seed: 77, teams: [{ id: "north", name: "North", company: "Halvoy", size: 4 }, { id: "south", name: "South", company: "Nodula", size: 3 }] });
  const code = c.json.codes.room, tc = c.json.codes.teams;
  const north = { code, team: tc.north }, south = { code, team: tc.south };
  await send("POST", "/api/team/seal", { path: "P3", stance: "VCH" }, north);
  await send("POST", "/api/team/seal", { path: "P2", stance: "IP" }, south);
  await send("POST", "/api/round/open", { room: id });
  await send("POST", "/api/round/table", { round: 1, seat: "ops", cards: ["Build"] }, north);
  await send("POST", "/api/round/submit", { round: 1, seat: "tech", cards: [{ seat: "ops", card: "Build", target: "S" }] }, north);
  await send("POST", "/api/round/lock", { room: id, round: 1 });
  return { db, send, id, code, north, south };
}

Deno.test("three presses a round give the same game as twelve", async () => {
  const one = await room("r1"), three = await room("r1");
  for (let k = 0; k < STEPS.length; k++) assertEquals((await one.send("POST", "/api/console/step", { room: "r1", expect: `1.${k}` })).status, 200);
  const press = (path: string, expect: string, through = true) => three.send("POST", "/api/console/" + path, { room: "r1", expect, ...(through ? { through } : {}) });
  assertEquals((await press("step", "1.0")).json.steps, STEPS.slice(0, 8));
  assertEquals((await press("step", "1.8")).status, 409); // never past the dice
  assertEquals(Object.keys((await press("roll", "1.8", false)).json.dice).length, 6);
  assertEquals((await press("step", "1.9")).json.steps, STEPS.slice(9));
  assertEquals((await press("step", "1.9")).status, 409); // a double press does nothing
  const state = async (x: typeof one) => (await x.send("GET", "/api/state?room=r1")).json;
  const a = await state(one), b = await state(three);
  assertEquals(b.room.phase, "resolved");
  assertEquals(b.world, a.world);
  assertEquals(three.db.tables.rounds[0].steps, one.db.tables.rounds[0].steps);
  assertEquals(three.db.tables.events_log.filter((e) => e.kind === "step").length, STEPS.length);
  assertEquals((await three.send("POST", "/api/console/replay", { room: "r1", round: 1 })).json.same, true);
  // and from the middle, after a few single steps
  const mid = await room("r1");
  for (let k = 0; k < 3; k++) await mid.send("POST", "/api/console/step", { room: "r1", expect: `1.${k}` });
  assertEquals((await mid.send("POST", "/api/console/step", { room: "r1", expect: "1.3", through: true })).json.steps, STEPS.slice(3, 8));
});

Deno.test("the console names who is missing until the dice, and only the console", async () => {
  const { send, id, north, code } = await room("r2");
  await send("POST", "/api/room/join", { seat: "tech", device: "d" }, north);
  type M = { team: string; seat: string; what: string[] };
  const missing = async (): Promise<M[]> => (await send("GET", "/api/state?room=" + id)).json.missing;
  const m = await missing();
  assertEquals(m.length, 7); // four seats and three
  const lead = m.find((x) => x.team === "north" && x.seat === "tech")!;
  assert(lead.what.includes("the team estimate") && lead.what.includes("the three answers"));
  assertFalse(lead.what.includes("no phone joined"));
  assert(m.find((x) => x.seat === "ops")!.what.includes("no phone joined"));
  await send("POST", "/api/round/taps", { round: 1, seat: "tech", said: true, asked: true, agree: true }, north);
  await send("POST", "/api/round/estimate", { round: 1, seat: "tech", value: 50, kind: "team", facts: [] }, north);
  const after = (await missing()).find((x) => x.team === "north" && x.seat === "tech");
  assert(!after || after.what.join() === "the memo facts");
  for (const who of [north, { code }]) assertFalse("missing" in (await send("GET", "/api/state", undefined, who)).json);
  await send("POST", "/api/console/step", { room: id, expect: "1.0", through: true });
  assert((await missing()).length > 0); // still open before the dice
  await send("POST", "/api/console/roll", { room: id, expect: "1.8" });
  assertEquals(await missing(), []);
});

Deno.test("a team's summary waits for the end of the round and stays its own; the wall counts and never names", async () => {
  const { send, id, north, south, code } = await room("r3");
  const get = async (who: Record<string, string>) => (await send("GET", "/api/state", undefined, who)).json;
  await send("POST", "/api/console/step", { room: id, expect: "1.0", through: true });
  await send("POST", "/api/console/roll", { room: id, expect: "1.8" });
  assertEquals((await get(north)).me.recap, null);
  assertEquals((await get({ code })).recap, null);
  await send("POST", "/api/console/step", { room: id, expect: "1.9", through: true });
  const n = (await get(north)).me.recap, s = (await get(south)).me.recap, wall = await get({ code });
  assertEquals(n.actions[0].label, "Build: plant");
  assertEquals(n.actions[0].ok, true);
  assertEquals(n.actions[0].tokens < 0, true);
  assertEquals(s.actions, []);
  assertEquals(wall.recap.year, 2029);
  assertEquals(Object.keys(wall.recap).sort(), ["landed", "late", "waiting", "year"]);
  for (const x of wall.recap.landed) assertEquals(Object.keys(x).sort(), ["id", "name", "paid"]);
  await send("POST", "/api/round/open", { room: id });
  assertEquals((await get(north)).me.recap.year, 2029); // still there to read while planning
  assertEquals((await get({ code })).recap, null);
});

Deno.test("the pause: two questions and two minutes after rounds 1 and 2, never after 3, and it never blocks", async () => {
  const { send, id, north, south, code, db } = await room("r4");
  const get = async (who: Record<string, string>) => (await send("GET", "/api/state", undefined, who)).json;
  assertEquals((await get(north)).pause, null);
  const leads: string[] = [];
  for (const r of [1, 2, 3]) {
    if (r > 1) {
      assertEquals((await send("POST", "/api/round/open", { room: id })).status, 200); // at once: the time is not up
      assertEquals((await get(north)).pause, null);
      assertEquals((await get(north)).me.lead, leads[r - 2]); // the lead the phone announced
      await send("POST", "/api/round/lock", { room: id, round: r });
    }
    await send("POST", "/api/console/step", { room: id, expect: `${r}.0`, through: true });
    await send("POST", "/api/console/roll", { room: id, expect: `${r}.8` });
    await send("POST", "/api/console/step", { room: id, expect: `${r}.9`, through: true });
    const n = await get(north), w = await get({ code });
    if (r === 3) { assertEquals([n.pause, w.pause, n.me.nextLead], [null, null, null]); continue; }
    assertEquals(n.pause.questions.length, 2);
    assertEquals([w.pause, (await get(south)).pause], [n.pause, n.pause]); // one clock for the whole room
    const end = db.tables.events_log.filter((e) => e.kind === "step").at(-1)!;
    assertEquals(new Date(n.pause.until).getTime() - new Date(end.at as string).getTime(), 120_000);
    leads.push(n.me.nextLead);
  }
});

Deno.test("a team can bid only for a need its pathway serves: the card says so, and a bid sent anyway is refused", async () => {
  const { send, db } = setup(), at = "r5";
  const c = await send("POST", "/api/room/create", { id: at, seed: 77, teams: [{ id: "north", name: "North", company: "Halvoy", size: 4 }, { id: "south", name: "South", company: "Switchyard", size: 4 }] });
  const who = (t: string) => ({ code: c.json.codes.room, team: c.json.codes.teams[t] });
  await send("POST", "/api/team/seal", { path: "P3", stance: "VCH" }, who("north")); // serves nitrogen, which has no buyer
  await send("POST", "/api/team/seal", { path: "P4", stance: "DIS" }, who("south")); // serves pandemic and critical medicines
  await send("POST", "/api/round/open", { room: at });
  // deno-lint-ignore no-explicit-any
  const bid = async (t: string) => (await send("GET", "/api/state", undefined, who(t))).json.me.hand.find((h: any) => h.id === "Bid");
  assertEquals((await bid("north")).off, "No buyer yet for what you serve");
  // deno-lint-ignore no-explicit-any
  assertEquals((await bid("south")).targets.map((x: any) => x.id).sort(), ["medicines", "pandemic"]);
  // both hold an EU plant in time, so only the pathway separates them
  assertEquals((await send("POST", "/api/round/submit", { room: at, team: "north", round: 1, cards: [{ seat: "ops", card: "Build", target: "S" }, { seat: "market", card: "Bid", target: "medicines", amount: 3 }], plant_state: "idle" })).status, 200);
  assertEquals((await send("POST", "/api/round/submit", { room: at, team: "south", round: 1, cards: [{ seat: "ops", card: "Rent", target: "S" }, { seat: "market", card: "Bid", target: "medicines", amount: 1 }] })).status, 200);
  await send("POST", "/api/round/lock", { room: at, round: 1 });
  await send("POST", "/api/console/step", { room: at, expect: "1.0", through: true });
  const b = bundle(db.tables), w = replay(RULES, b, { round: 1, applied: STEPS.length, reckoned: false }, false).world!;
  assertEquals(w.teams.map((t) => Object.keys(t.contract)), [[], ["medicines"]]); // the higher bid does not count
  const o = teamRecap(RULES, b, 0, 1).actions[1];
  assertEquals([o.ok, o.tokens, o.text], [false, 0, "Your pathway doesn't serve that need."]);
});

Deno.test("making a market gives its maker the contract only for a need its pathway serves; the pool grows either way", async () => {
  for (const [target, holds] of [["nitrogen", true], ["water", false]] as const) {
    const { send, db } = setup(), at = "r6";
    const c = await send("POST", "/api/room/create", { id: at, seed: 1, teams: [{ id: "north", name: "North", company: "Halvoy", size: 4 }, { id: "south", name: "South", company: "Switchyard", size: 4 }] });
    const who = (t: string) => ({ code: c.json.codes.room, team: c.json.codes.teams[t] });
    await send("POST", "/api/team/seal", { path: "P3", stance: "VCH" }, who("north"));
    await send("POST", "/api/team/seal", { path: "P4", stance: "VCH" }, who("south"));
    for (const r of [1, 2]) {
      await send("POST", "/api/round/open", { room: at });
      assertEquals((await send("POST", "/api/round/submit", { room: at, team: "north", round: r, cards: [{ seat: "market", card: "Market", target }] })).status, 200);
      await send("POST", "/api/round/lock", { room: at, round: r });
      await send("POST", "/api/console/step", { room: at, expect: `${r}.0`, through: true });
      if (r === 1) {
        await send("POST", "/api/console/roll", { room: at, expect: "1.8" });
        await send("POST", "/api/console/step", { room: at, expect: "1.9", through: true });
      }
    }
    const b = bundle(db.tables), w = replay(RULES, b, { round: 2, applied: STEPS.indexOf("market") + 1, reckoned: false }, false).world!;
    assertEquals([w.landed[target], w.created, w.holders.includes(target), Object.keys(w.teams[0].contract)], [undefined, [target], true, holds ? [target] : []]);
    const text = teamRecap(RULES, b, 0, 2).actions[0].text;
    assert(text.endsWith(holds ? "You hold its contract." : "Your pathway doesn't serve it, so its contract is open to bids."), text);
  }
});
