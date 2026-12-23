// The replay's commentary, checked against the engine on every golden game.

import { assert, assertAlmostEquals, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { STEPS } from "../supabase/functions/prepared-plant/engine.ts";
import { type Bundle, replay } from "../supabase/functions/prepared-plant/game.ts";
import { about, commentary } from "../supabase/functions/prepared-plant/commentary.ts";
import { handle, RULES } from "../supabase/functions/prepared-plant/handler.ts";
import { GOLDEN, playGolden } from "./prepared_plant_play.ts";

// deno-lint-ignore no-explicit-any
const bundle = (t: any): Bundle => ({ room: t.rooms[0], teams: t.teams, seats: t.seats, rounds: t.rounds, submissions: t.submissions, estimates: t.estimates, taps: t.decision_taps, memos: t.memo_deals, tabled: t.tabled, log: t.events_log }) as Bundle;
const END = { round: 3, applied: STEPS.length, reckoned: true };

Deno.test("golden games: the replay says what the engine did, for the game and for each team", async () => {
  for (const g of GOLDEN.games) {
    const { db } = await playGolden(g), b = bundle(db.tables), c = commentary(RULES, b, 10), end = replay(RULES, b, END, false).world!;
    const names = [...b.teams].sort((x, y) => x.ord - y.ord).map((t) => t.name), at = `seed ${g.seed}`;
    const words = [c.game!, ...c.teams.map((t) => t.frames)].flat().flatMap((f) => [f.title, ...f.say, ...(f.list ?? []).flatMap((x) => [x.name, x.text])]);
    assertFalse(words.some((x) => / led this round/.test(x)), `${at}: a seat is named`);
    for (const x of words) assertFalse(/undefined|NaN|null|Infinity|\.\.|  |^$/.test(x), `${at}: "${x}"`);
    assertEquals(c.game!.map((f) => f.kind).join(), "open,moves,dice,money,open,moves,dice,money,open,moves,dice,money,end");

    for (const [r, year] of [2029, 2033, 2037].entries()) {
      const dice = c.game!.find((f) => f.year === year && f.kind === "dice")!, money = c.game!.find((f) => f.year === year && f.kind === "money")!;
      const landed = Object.keys(end.landed).filter((n) => end.landed[n] === r + 1);
      assertEquals(dice.needs!.filter((n) => n.landed === year).map((n) => n.id).sort(), landed.sort(), at);
      assertEquals(dice.list!.filter((x) => x.text.includes(": landed")).length, landed.length, at);
      const after = replay(RULES, b, { round: r + 1, applied: STEPS.length, reckoned: false }, false).world!;
      for (const x of money.standing!) assertAlmostEquals(x.to, after.teams[names.indexOf(x.name)].tokens, 0.006, at);
    }
    c.teams.forEach((t, i) => {
      assertEquals(t.frames.length, 10);
      assert(t.chance.every((p) => p >= 0 && p <= 1), at);
      assertEquals(t.chance[3], g.expected.results[i].ok ? 1 : 0, at);
      assertEquals(t.frames[9].title.includes("did not"), !g.expected.results[i].ok, at);
      for (const f of t.frames.filter((f) => f.kind === "happened")) { // the money adds up on screen
        const v = f.list!.map((x) => Number(x.text.replace("−", "-").replace(/ tokens?$/, "")));
        assertAlmostEquals(v.slice(0, -1).reduce((s, x) => s + x, 0), v[v.length - 1], 0.06, `${at}, ${t.name}, ${f.year}`);
      }
    });
  }
});

Deno.test("new dice from a round on leave every earlier round as it was", async () => {
  const { db } = await playGolden(GOLDEN.games[0]), b = bundle(db.tables);
  const early = (w: { landed: Record<string, number> }, r: number) => Object.entries(w.landed).filter(([, x]) => x < r).sort().join();
  const real = replay(RULES, b, END, false).world!, seen = new Set<string>();
  for (let seed = 1; seed <= 20; seed++) {
    const w = replay(RULES, b, END, false, { from: 3, seed }).world!;
    assertEquals([early(w, 3), w.band, w.deck], [early(real, 3), real.band, real.deck]);
    seen.add(JSON.stringify(w.landed));
  }
  assert(seen.size > 1);
  assertEquals([0, 0.5, 0.52, 1].map(about), ["under 5%", "about 50%", "about 50%", "over 95%"]);
});

Deno.test("the replay opens after 2040: all of it for the facilitator, its own game for a team, nothing for the wall", async () => {
  const { db } = await playGolden(GOLDEN.games[0]), room = db.tables.rooms[0] as { id: string; phase: string };
  const team = [...db.tables.teams].sort((x, y) => Number(x.ord) - Number(y.ord))[1] as { id: string; name: string };
  const deps = { db, facilitatorCode: "fac", pepper: "p", allowedOrigins: "http://x" };
  const get = (code: string, t = "", path = "replay") => handle(new Request(`http://x/api/${path}?room=${room.id}`, { headers: { "x-code": code, "x-team": t, Origin: "http://x" } }), deps);
  const codes = (await (await get("fac", "", "state")).json()).codes, wall = codes.room, mine = codes.teams[team.id];
  const all = await (await get("fac")).json();
  assertEquals([all.game.length, all.teams.length], [13, db.tables.teams.length]);
  assertEquals((await get(wall)).status, 403);
  // a team waits for the debrief; a rewind to a new reckoning closes it again
  const seen = async () => (await (await get(wall, mine, "state")).json()).me.replay;
  assertEquals([(await get(wall, mine)).status, await seen()], [409, false]);
  const insert = db.insert.bind(db), error = console.error;
  db.insert = () => Promise.reject(new Error("no write")), console.error = () => {};
  assertEquals([(await get("fac", "", "debrief")).status, await seen()], [200, false], "the debrief opens even if that can't be recorded");
  db.insert = insert, console.error = error;
  assertEquals((await get("fac", "", "debrief")).status, 200);
  assertEquals(await seen(), true);
  await get("fac", "", "debrief");
  assertEquals(db.tables.events_log.filter((e) => e.kind === "debrief").length, 1);
  const r = await get(wall, mine), one = await r.json();
  assertEquals([r.status, one.game, one.teams.map((t: { id: string }) => t.id)], [200, null, [team.id]], JSON.stringify(one).slice(0, 200));
  await db.insert("events_log", { room_id: room.id, at: "2026-12-23", actor: "facilitator", kind: "step", data: { round: 4, step: "reckoning" } });
  assertEquals([(await get(wall, mine)).status, await seen(), (await get("fac")).status], [409, false, 200]);
  room.phase = "resolved";
  assertEquals([(await get("fac")).status, (await get(wall, mine)).status], [409, 409]);
});
