// The three debrief mistakes (supabase/functions/prepared-plant/mistakes.ts)
// against the players the honest gate uses: the hoarder and the always-warm
// player are caught, the informed and the day-job player are not.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { Bot, type Genes, randomGenes } from "../supabase/functions/prepared-plant/bots.ts";
import { type Rules, STEPS, type Team, World } from "../supabase/functions/prepared-plant/engine.ts";
import { type Kind, look, type Look, mistakesOf } from "../supabase/functions/prepared-plant/mistakes.ts";
import { RULES } from "../supabase/functions/prepared-plant/handler.ts";
import { GOLDEN, playGolden } from "./prepared_plant_play.ts";
import { Mulberry32 } from "../supabase/functions/prepared-plant/prng.ts";

const LINEUP = ["Halvoy", "Kaldvik", "Nodula", "Switchyard"]; // the ELPIS room

const POSTURE: Record<string, Partial<Genes>> = {
  hoard: { sstate: "idle", warm: false, test: false, timing: 1 },
  warm: { sstate: "dayjob", warm: true, test: false, timing: 1 },
  dayjob: { sstate: "dayjob", warm: false, test: false },
  informed: { sstate: "dayjob", warm: false, test: true, pivot: false },
};
// tests, then does the reverse of what the result says
class Contrary extends Bot {
  override choose(w: World, t: Team, r: number) {
    const known = t.band_known, sign = t.needs.map((n) => w.band[n]);
    if (known) t.needs.forEach((n, i) => w.band[n] = -sign[i]);
    const acts = super.choose(w, t, r);
    t.needs.forEach((n, i) => w.band[n] = sign[i]);
    return acts;
  }
}

function run(posture: string, games: number) {
  const n: Record<Kind, number> = { idle: 0, warm: 0, ignored: 0 };
  let owned = 0, missed = 0, seats = 0, any = 0;
  for (let g = 1; g <= games; g++) {
    for (let seat = 0; seat < 4; seat++) {
      const rng = new Mulberry32(500_000 + g);
      const genes = LINEUP.map((c) => randomGenes(RULES, c, rng));
      const set = { ...genes[seat], ...(POSTURE[posture] ?? POSTURE.informed) };
      const w = new World(LINEUP.map((c, i) => [c, i !== seat ? new Bot(c, genes[i]) : posture === "contrary" ? new Contrary(c, set) : new Bot(c, set)]), RULES as Rules, new Mulberry32(900_000 + g));
      const starts: Look[] = [], ends: Look[] = [];
      for (const r of [1, 2, 3]) {
        w.round = r;
        const ctx = w.beginRound(r);
        starts.push(look(w, seat, r));
        for (let k = 0; k < STEPS.length; k++) w.applyStep(ctx);
        ends.push(look(w, seat, r));
      }
      const found = mistakesOf(RULES, starts, ends);
      seats++;
      if (found.length) any++;
      if (ends[1].plant === "own" && starts[1].plant === "own" && starts[1].waiting) {
        owned++;
        if (!found.length) missed++;
      }
      for (const f of found) n[f.kind]++;
    }
  }
  return { seats, owned, missed, any, ...n };
}

Deno.test("mistakes: the gate's hoarder and always-warm player are caught, good play is not", () => {
  const out = Object.fromEntries(["hoard", "warm", "dayjob", "informed", "contrary"].map((p) => [p, run(p, 400)]));
  assertEquals(out.dayjob.any, 0);
  assertEquals(out.informed.any, 0);
  assertEquals([out.hoard.warm, out.hoard.ignored, out.warm.idle, out.warm.ignored], [0, 0, 0, 0]);
  assert(out.hoard.owned > 100);
  assertEquals(out.hoard.missed, 0, "every hoarder with a plant waiting from 2029 is caught");
  assert(out.warm.warm > 100 && out.contrary.ignored > 100);
});

Deno.test("mistakes: a team whose plant an event took away is not blamed for leaving it unready", () => {
  const at: Look = {
    path: "P7", tokens: 9, plant: "own", state: "dayjob", allyWarm: false, known: true, complete: true, ready: false, actions: 1, readyCost: 1,
    waiting: true, odds: 2, need: "aviation", base: 2, lost: false, spent: 0,
  };
  const quiet: Look = { ...at, known: false };
  const found = (lost: boolean) => mistakesOf(RULES, [quiet, quiet, at], [quiet, quiet, { ...at, lost }]).map((x) => x.kind);
  assertEquals(found(false), ["ignored"]);
  assertEquals(found(true), []);
});

Deno.test("mistakes: on the console after the reckoning, and nowhere a team can see", async () => {
  let seen = 0;
  for (const game of GOLDEN.games.slice(0, 5)) {
    const { send, room } = await playGolden(game);
    const c = (await send("GET", `/api/state?room=${room}`)).json;
    assertEquals(c.mistakes.map((x: { team: string }) => x.team), game.scripts.map((_: unknown, i: number) => `t${i}`));
    seen += c.mistakes.filter((x: { found: unknown[] }) => x.found.length).length;
    const code = c.codes.room;
    for (const team of [undefined, c.codes.teams.t0]) {
      const v = await send("GET", "/api/state", undefined, { code, team });
      assertEquals(v.status, 200);
      assert(!("mistakes" in v.json));
    }
    assert(!("mistakes" in (await send("GET", `/api/debrief?room=${room}&runs=5`)).json));
  }
  assert(seen > 0, "some golden team is flagged");
});

Deno.test("mistakes: none on the console while the game is on", async () => {
  const { setup } = await import("./prepared_plant_play.ts");
  const { send } = setup();
  await send("POST", "/api/room/create", { id: "m", seed: 3, teams: [{ id: "a", name: "A", company: "Halvoy", size: 4 }] });
  assertEquals((await send("GET", "/api/state?room=m")).json.mistakes, []);
});
