// The Prepared Plant: playing a golden game through the HTTP endpoints, as a
// facilitator and six teams would play it. Shared by the server and debrief tests.

import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { type Action, type Policy, STEPS, World } from "../supabase/functions/prepared-plant/engine.ts";
import { cardOwner, leadFor } from "../supabase/functions/prepared-plant/game.ts";
import { handle, RULES } from "../supabase/functions/prepared-plant/handler.ts";
import { Mulberry32 } from "../supabase/functions/prepared-plant/prng.ts";
import { MemPlantDb } from "./prepared_plant_memdb.ts";

const ROOT = new URL("..", import.meta.url).pathname;
export const GOLDEN = JSON.parse(Deno.readTextFileSync(ROOT + "games/prepared-plant/golden_games.json"));
export const ORIGIN = "https://theaiminute.blog";
export const F = "facilitator-code", PEPPER = "test-pepper";

export type Script = {
  company: string;
  path: string;
  stance: string;
  accept_foreign: boolean;
  accept_us: boolean;
  actions: Record<string, Action[]>;
  plant_states: string[];
  ally_answers: boolean[];
};

export function setup() {
  const db = new MemPlantDb();
  const send = async (method: string, path: string, body?: unknown, h: { code?: string; team?: string; origin?: string | null } = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json", "x-code": h.code ?? F };
    if (h.team) headers["x-team"] = h.team;
    if (h.origin !== null) headers.Origin = h.origin ?? ORIGIN;
    const res = await handle(
      new Request("https://x.supabase.co/functions/v1/prepared-plant" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
      { db, facilitatorCode: F, pepper: PEPPER, allowedOrigins: ORIGIN + ",https://www.theaiminute.blog" },
    );
    return { status: res.status, headers: res.headers, json: res.status === 204 ? null : await res.json() };
  };
  return { db, send };
}

// What each scripted team did, round by round, as the engine resolved it:
// the actions after the stance filter, the plant state it chose, the
// alliances it accepted. This is what a live team sends.
export function liveScripts(game: { seed: number; scripts: Script[] }) {
  const rec = game.scripts.map(() => ({ plant: {} as Record<number, string>, allies: {} as Record<number, number[]>, acts: {} as Record<number, Action[]> }));
  let round = 1;
  const pols: Policy[] = game.scripts.map((s, i) => {
    let a = 0, b = 0;
    return {
      key: "script", path: s.path, stance: s.stance, accept_foreign: s.accept_foreign, accept_us: s.accept_us,
      choose: (_w, _t, r) => (s.actions[String(r)] ?? []).map((x) => [...x] as Action),
      scale_state: () => {
        const v = s.plant_states[a++];
        assert(rec[i].plant[round] === undefined, "two plant states in one round");
        rec[i].plant[round] = v;
        return v;
      },
      accept_ally: (_w, _me, o) => {
        const v = s.ally_answers[b++];
        if (v) (rec[i].allies[round] ??= []).push(o.i);
        return v;
      },
    };
  });
  const w = new World(game.scripts.map((s, i) => [s.company, pols[i]]), RULES, new Mulberry32(game.seed));
  for (const r of [1, 2, 3]) {
    round = r;
    w.round = r;
    const ctx = w.beginRound(r);
    for (const name of STEPS) {
      w.applyStep(ctx);
      if (name === "choose") for (const t of w.teams) rec[t.i].acts[r] = ctx.choices[t.i] ?? [];
    }
  }
  return rec;
}

export const SIZE = (i: number) => (i === 5 ? 3 : 4); // one three-player team in every room

// Each card from the seat that holds it.
export function cardsOf(acts: Action[], size: number) {
  return acts.map((a) => {
    const c: Record<string, unknown> = { seat: cardOwner(size, a[0]), card: a[0] };
    if (a.length > 1) c.target = typeof a[1] === "number" ? `t${a[1]}` : a[1];
    if (a.length > 2) c.amount = a[2];
    return c;
  });
}

export type Send = ReturnType<typeof setup>["send"];

// Every seat puts its own cards on the table.
export async function tableAll(send: Send, acts: Action[], size: number, round: number, who: { code: string; team: string }) {
  const by: Record<string, string[]> = {};
  for (const a of acts) (by[cardOwner(size, a[0])] ??= []).push(a[0]);
  for (const [seat, cards] of Object.entries(by)) {
    const res = await send("POST", "/api/round/table", { round, seat, cards }, who);
    assertEquals(res.status, 200, JSON.stringify(res.json));
  }
}

// What a team or the wall must never be handed.
export type View = { me?: { choices?: unknown; hand: { id: string; targets: unknown[] }[] } };
export function assertPrivate(view: View, mine: { paths: string[]; stance: string } | null, all: { paths: string[] }) {
  // a team's own company's pathways (to seal, or to pivot to) are its own to see
  const v = structuredClone(view);
  if (v.me) {
    delete v.me.choices;
    for (const c of v.me.hand) if (c.id === "Pivot") c.targets = [];
  }
  const j = JSON.stringify(v);
  for (const bad of ['"band"', '"deck"', '"seed"', '"codes"', '"world"', '"submissions"', '"true":', '"dice"', '"overrides"', '"teamsFull"']) {
    assertFalse(j.includes(bad), `view carries ${bad}`);
  }
  for (const p of all.paths) {
    if (mine && mine.paths.includes(p)) continue;
    assertFalse(j.includes(`"${p}"`), `view carries pathway ${p}: ${j.slice(Math.max(0, j.indexOf(`"${p}"`) - 300), j.indexOf(`"${p}"`) + 40)}`);
    assertFalse(j.includes(RULES.pathways[p].name), `view carries pathway name ${p}`);
  }
  const stances = (j.match(/"stance"/g) ?? []).length;
  assertEquals(stances, mine ? 1 : 0, "stances in view");
  assert((j.match(/"cards"/g) ?? []).length <= (mine ? 1 : 0), "another team's cards");
  if (!mine) for (const k of ['"slips"', '"memos"', '"estimates"', '"taps"']) assertFalse(j.includes(k), `wall carries ${k}`);
}

export async function playGolden(game: { seed: number; scripts: Script[] }, opts: { checkViews?: boolean } = {}) {
  const { db, send } = setup();
  const live = liveScripts(game);
  const teams = game.scripts.map((s, i) => ({ id: `t${i}`, name: s.company, company: s.company, size: SIZE(i) }));
  const c = await send("POST", "/api/room/create", { id: "room-g", name: "Golden", seed: game.seed, teams });
  assertEquals(c.status, 200, JSON.stringify(c.json));
  const room = c.json.room as string, code = c.json.codes.room as string, tcode = c.json.codes.teams as Record<string, string>;
  const asTeam = (i: number) => ({ code, team: tcode[`t${i}`] });

  for (const [i, s] of game.scripts.entries()) {
    for (const seat of SIZE(i) === 3 ? ["tech", "ops", "market"] : ["tech", "ops", "market", "finance"]) {
      assertEquals((await send("POST", "/api/room/join", { seat, device: `d${i}${seat}` }, asTeam(i))).status, 200);
    }
    assertEquals((await send("POST", "/api/team/seal", { path: s.path, stance: s.stance }, asTeam(i))).status, 200);
  }

  const check = async () => {
    if (!opts.checkViews) return;
    const st = (await send("GET", "/api/state?room=" + room)).json;
    const paths = st.world ? [...new Set([...game.scripts.map((s) => s.path), ...st.world.teams.map((t: { path: string }) => t.path)])] : game.scripts.map((s) => s.path);
    assertPrivate((await send("GET", "/api/state", undefined, { code })).json, null, { paths });
    for (const i of game.scripts.keys()) {
      const mine = [game.scripts[i].path, ...(st.world ? [st.world.teams[i].path] : [])];
      // a pathway a team pivots through stays its own knowledge
      for (const e of st.world?.teams[i].log.flat() ?? []) if (e.startsWith("Pivot(")) mine.push(e.slice(6, -1));
      // and so does the pivot its own lead is sending
      for (const acts of Object.values(live[i].acts)) for (const a of acts) if (a[0] === "Pivot") mine.push(a[1] as string);
      assertPrivate((await send("GET", "/api/state", undefined, asTeam(i))).json, { paths: mine, stance: game.scripts[i].stance }, { paths });
    }
  };

  await check();
  for (const r of [1, 2, 3]) {
    assertEquals((await send("POST", "/api/round/open", { room })).status, 200);
    for (const [i, s] of game.scripts.entries()) {
      const lead = leadFor(SIZE(i), r);
      await tableAll(send, live[i].acts[r], SIZE(i), r, asTeam(i));
      const sub = {
        round: r, seat: lead, cards: cardsOf(live[i].acts[r], SIZE(i)), plant_state: live[i].plant[r] ?? "idle",
        foreign: s.accept_foreign, us: s.accept_us, allies: (live[i].allies[r] ?? []).map((j) => `t${j}`),
      };
      const res = await send("POST", "/api/round/submit", sub, asTeam(i));
      assertEquals(res.status, 200, `round ${r} team ${i}: ${JSON.stringify(res.json)}`);
    }
    await check();
    assertEquals((await send("POST", "/api/round/lock", { room, round: r })).status, 200);
    for (const [k, name] of STEPS.entries()) {
      const res = await send("POST", name === "shocks" ? "/api/console/roll" : "/api/console/step", { room, expect: `${r}.${k}` });
      assertEquals(res.status, 200, JSON.stringify(res.json));
      assertEquals(res.json.step, name);
      if (name === "shocks" || name === "strings") await check();
    }
  }
  assertEquals((await send("POST", "/api/console/step", { room, expect: "3.12" })).json.step, "reckoning");
  await check();
  return { db, send, room, code, tcode, final: (await send("GET", "/api/state?room=" + room)).json };
}
