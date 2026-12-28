// The request handler for `prepared-plant`, the game server for The Prepared
// Plant. Independent of Supabase so the tests can run it on in-memory tables.
//
// GET  /api/health
// GET  /api/rooms                      facilitator: every room, with its codes
// GET  /api/state[?room=<id>][&seat=]  role-filtered: wall, team or console. A phone names its seat and gets
//                                      that seat's estimate and taps, never a teammate's. The team code is shared,
//                                      so this keeps answers off other phones; it does not prove who is asking.
// GET  /api/debrief?room=<id>[&runs=n] facilitator, after the reckoning
// POST /api/room/create                facilitator {name, seed?, plan_minutes?, fix_paths?, teams:[{id,name,company,size,bot?}]}
//                                      fix_paths: teams choose only among pathways on which every seat has a memo
//                                      bot: "novice" | "solid" | "strong" or a character (characters.ts) makes a bot table: it seals at once and plays itself
// GET  /api/replay                     facilitator {room}: the finished game with commentary, whole and team by team; a team gets its own only
// POST /api/room/join                  team {seat, device}
// POST /api/team/seal                  team {path, stance}, in setup only
// POST /api/round/open                 facilitator {room}: the next round's Plan starts
// POST /api/round/estimate             team {round, seat, value, kind?: "team", facts?}
// POST /api/round/taps                 team {round, seat, said, asked, agree}
// POST /api/round/table               team {round, seat, cards: [card]}: the seat's cards, for its lead
// POST /api/round/submit               team (the lead) or facilitator {round, seat, cards, plant_state, foreign, us, allies}
// POST /api/round/lock                 facilitator {room, round}
// POST /api/console/step               facilitator {room, expect: "<round>.<applied>"}
// POST /api/console/roll               facilitator {room, expect}: the shocks step, with its dice
// POST /api/console/override           facilitator {room, team, tokens, reason}
// POST /api/console/replay             facilitator {room, round, rewind?}
// POST /api/console/delete-seat        facilitator {room, team, seat}: one player's estimates, taps, tabled cards and
//                                      device; the team's moves, its team estimate and its result stay
// POST /api/console/delete-room        facilitator {room, confirm: <the room id>}: the room and everything in it
//
// Codes, as in Six Moves: x-code carries the facilitator code (a secret of its
// own) or a room code; x-team carries a team code. A room code alone is the
// wall. Room and team codes are never stored: each is HMAC(CLASS_CODE_PEPPER,
// the room's salt [+ team id]) mapped to six characters, so the database alone
// cannot yield them. No endpoint calls a model, so nothing here spends money;
// the AI debrief, when it comes, goes through the live room's spend control
// like Six Moves.
//
// The browser never reaches the tables: RLS is on with no policies. Role
// filtering happens here, in game.ts's three views, and the tests check that
// no team view carries another team's pathway, stance, memo, slip or the
// hidden band.

import { deriveCode, newSalt, normalizeCode, sameCode } from "../_shared/classcode.ts";
import { STEPS, type Rules } from "./engine.ts";
import {
  type Bundle,
  cardOwner,
  consoleView,
  type EstimateRow,
  leadFor,
  type LogRow,
  type Override,
  debriefOpened,
  progressOf,
  replay,
  type RoomRow,
  type RoundRow,
  seatsFor,
  type SubmissionRow,
  type TapRow,
  teamView,
  toActions,
  type TeamRow,
  wallView,
  withBots,
} from "./game.ts";
import { type BotKind, genesFor, LEVELS } from "./bots.ts";
import { CHARACTERS } from "./characters.ts";
import RULES_JSON from "./rules.json" with { type: "json" };
import { dealTeam, memoPaths } from "./memos.ts";
import { debrief, RUNS } from "./debrief.ts";
import { mistakes } from "./mistakes.ts";
import { CHANCE_RUNS, commentary } from "./commentary.ts";

export const RULES = RULES_JSON as unknown as Rules;

// Shown by /api/health and on the console, to tell what is live. Raise it on every deploy.
export const BUILD = "pp-0.10";

export type Table = "rooms" | "teams" | "seats" | "rounds" | "submissions" | "estimates" | "memo_deals" | "decision_taps" | "tabled" | "events_log";
export type Row = Record<string, unknown>;

// Each table's primary key; upsert replaces the row with the same key.
export const KEYS: Record<Table, string[]> = {
  rooms: ["id"],
  teams: ["room_id", "id"],
  seats: ["room_id", "team_id", "seat"],
  rounds: ["room_id", "round"],
  submissions: ["room_id", "team_id", "round"],
  estimates: ["room_id", "team_id", "round", "seat"],
  memo_deals: ["room_id", "team_id", "round", "seat"],
  decision_taps: ["room_id", "team_id", "round", "seat"],
  tabled: ["room_id", "team_id", "round", "seat"],
  events_log: ["id"],
};

export interface Db {
  select(t: Table, where: Row): Promise<Row[]>;
  insert(t: Table, row: Row): Promise<void>;
  upsert(t: Table, row: Row): Promise<void>;
  // Returns how many rows changed.
  update(t: Table, where: Row, patch: Row): Promise<number>;
  // Deletes the rows that match, and what hangs on them; returns how many matched. Never call it without a key.
  remove(t: Table, where: Row): Promise<number>;
}

export type Deps = {
  db: Db | null;
  facilitatorCode: string;
  pepper: string;
  allowedOrigins: string;
  now?: () => Date;
  random?: () => number; // seeds for rooms created without one
};

const ID_RE = /^[a-z0-9-]{1,40}$/;

class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly extra: Row = {}) {
    super(message);
  }
}
const fail = (status: number, msg: string, extra: Row = {}): never => {
  throw new HttpError(status, msg, extra);
};

export const roomCode = (pepper: string, salt: string) => deriveCode(pepper, salt);
export const teamCode = (pepper: string, salt: string, team: string) => deriveCode(pepper, salt + ":" + team);

// ------------------------------------------------------------------ loading

async function bundle(db: Db, roomId: string): Promise<Bundle> {
  const [room] = await db.select("rooms", { id: roomId });
  if (!room) fail(404, "No such room.");
  const w = { room_id: roomId };
  const [teams, seats, rounds, submissions, estimates, taps, memos, tabled, log] = await Promise.all([
    db.select("teams", w),
    db.select("seats", w),
    db.select("rounds", w),
    db.select("submissions", w),
    db.select("estimates", w),
    db.select("decision_taps", w),
    db.select("memo_deals", w),
    db.select("tabled", w),
    db.select("events_log", w),
  ]);
  return {
    room: room as RoomRow,
    teams: (teams as TeamRow[]).sort((a, b) => a.ord - b.ord),
    seats: seats as Bundle["seats"],
    rounds: rounds as RoundRow[],
    submissions: submissions as SubmissionRow[],
    estimates: estimates as EstimateRow[],
    taps: taps as TapRow[],
    memos: memos as Bundle["memos"],
    tabled: tabled as Bundle["tabled"],
    log: (log as LogRow[]).sort((a, b) => (a.id ?? 0) - (b.id ?? 0)),
  };
}

async function codesOf(pepper: string, b: Bundle) {
  const teams: Record<string, string> = {};
  for (const t of b.teams) teams[t.id] = await teamCode(pepper, b.room.salt, t.id);
  return { room: await roomCode(pepper, b.room.salt), teams };
}

type Who = { role: "facilitator" } | { role: "wall"; room: string } | { role: "team"; room: string; team: string };

// Room and team codes are typed off a card: case, spaces and dashes do not matter.
async function identify(db: Db, deps: Deps, code: string, team: string): Promise<Who | null> {
  if (code && code === deps.facilitatorCode) return { role: "facilitator" };
  const c = normalizeCode(code), tc = normalizeCode(team);
  if (!c) return null;
  const rooms = (await db.select("rooms", {})) as RoomRow[];
  for (const r of rooms) {
    if (!sameCode(c, await roomCode(deps.pepper, r.salt))) continue;
    if (!tc) return { role: "wall", room: r.id };
    for (const t of (await db.select("teams", { room_id: r.id })) as TeamRow[]) {
      if (sameCode(tc, await teamCode(deps.pepper, r.salt, t.id))) return { role: "team", room: r.id, team: t.id };
    }
    return null;
  }
  return null;
}

// Moves the room on, unless someone else moved it first.
async function bump(db: Db, room: RoomRow, patch: Partial<RoomRow>) {
  const n = await db.update("rooms", { id: room.id, version: room.version }, { ...patch, version: room.version + 1 });
  if (n !== 1) fail(409, "The room moved on just now. Reload and try again.");
}

const log = (db: Db, room: string, at: string, actor: string, kind: string, data: Row) =>
  db.insert("events_log", { room_id: room, at, actor, kind, data });

// ------------------------------------------------------------------ handler

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const clock = deps.now ?? (() => new Date());
  const url = new URL(req.url);
  // Supabase serves this at /functions/v1/prepared-plant/...
  const path = url.pathname.replace(/^.*?\/prepared-plant(?=\/|$)/, "") || "/";
  const origin = req.headers.get("Origin") || "";
  const allowed = deps.allowedOrigins.split(",").map((s) => s.trim()).filter(Boolean);
  const okOrigin = allowed.includes(origin);
  const cors: Record<string, string> = {
    "Access-Control-Allow-Origin": okOrigin ? origin : (allowed[0] || ""),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-code, x-team",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
  };
  const reply = (obj: unknown, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" } });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (path === "/api/health") {
    return reply({
      ok: true, build: BUILD, database: !!deps.db, codes: !!(deps.facilitatorCode && deps.pepper), originAllowed: okOrigin,
      steps: STEPS.length, needs: Object.keys(RULES.needs).length,
    });
  }
  if (!okOrigin) return reply({ error: "This page's address is not allowed. Add it to PREPARED_PLANT_ALLOWED_ORIGINS." }, 403);
  if (!deps.db) return reply({ error: "No database configured." }, 500);
  if (!deps.facilitatorCode || !deps.pepper) return reply({ error: "Codes are not set on the server." }, 500);
  const db = deps.db;

  try {
    const who = await identify(db, deps, req.headers.get("x-code") || "", req.headers.get("x-team") || "");
    if (!who) return reply({ error: "Wrong code." }, 401);
    const now = clock().toISOString();
    const isF = who.role === "facilitator";
    let body: Row = {};
    if (req.method === "POST") {
      try {
        body = await req.json();
      } catch {
        return reply({ error: "Bad request." }, 400);
      }
      if (!body || typeof body !== "object") return reply({ error: "Bad request." }, 400);
      if (JSON.stringify(body).length > 20000) return reply({ error: "Too large." }, 413);
    }
    const roomId = isF ? String(body.room ?? url.searchParams.get("room") ?? "") : who.room;
    const onlyF = () => {
      if (!isF) fail(403, "Only the facilitator can do this.");
    };
    const route = `${req.method} ${path}`;

    // ---- facilitator: rooms and setup
    if (route === "GET /api/rooms") {
      onlyF();
      const rooms = (await db.select("rooms", {})) as RoomRow[];
      return reply({
        rooms: await Promise.all(rooms.map(async (r) => ({ id: r.id, name: r.name, phase: r.phase, round: r.round, created_at: r.created_at, code: await roomCode(deps.pepper, r.salt) }))),
      });
    }
    if (route === "POST /api/room/create") {
      onlyF();
      const teams = body.teams as { id: string; name: string; company: string; size: number; bot?: string | null }[];
      if (!Array.isArray(teams) || teams.length < 1 || teams.length > Object.keys(RULES.companies).length) fail(400, "A room needs one to eight teams.");
      const ids = new Set<string>(), cos = new Set<string>();
      for (const t of teams) {
        if (!t || !ID_RE.test(String(t.id)) || ids.has(t.id)) fail(400, "Each team needs its own id: lowercase letters, digits and dashes.");
        if (!(t.company in RULES.companies) || cos.has(t.company)) fail(400, "Each team needs its own company from the rules.");
        if (t.size !== 3 && t.size !== 4) fail(400, "A team has three or four players.");
        if (t.bot != null && !([...LEVELS, ...CHARACTERS] as string[]).includes(t.bot)) fail(400, "A bot is novice, solid, strong or one of the characters.");
        ids.add(t.id);
        cos.add(t.company);
      }
      const seed = Number.isInteger(body.seed) ? (body.seed as number) >>> 0 : Math.floor((deps.random ?? Math.random)() * 2 ** 32) >>> 0;
      const id = ID_RE.test(String(body.id ?? "")) ? String(body.id) : "room-" + newSalt().slice(0, 8);
      if ((await db.select("rooms", { id })).length) fail(409, "That room id is taken.");
      const room: RoomRow = {
        id, name: String(body.name ?? "The Prepared Plant").slice(0, 80), seed, salt: newSalt(), phase: "setup", round: 0, applied: 0,
        plan_minutes: Number.isInteger(body.plan_minutes) ? Math.max(1, Math.min(60, body.plan_minutes as number)) : 8, version: 1, created_at: now,
      };
      await db.insert("rooms", room);
      for (const [ord, t] of teams.entries()) {
        const row: TeamRow = { room_id: id, id: t.id, name: String(t.name ?? t.id).slice(0, 40), company: t.company, size: t.size, ord, path: null, stance: null, sealed_at: null };
        const paths = memoPaths(RULES, t.company);
        if (body.fix_paths === true && paths.length < RULES.companies[t.company].nat.length) row.paths = paths;
        if (t.bot) {
          const g = genesFor(RULES, t.company, t.bot as BotKind, seed, ord);
          Object.assign(row, { bot: t.bot, path: !row.paths || row.paths.includes(g.path) ? g.path : row.paths[0], stance: g.stance, sealed_at: now });
        }
        await db.insert("teams", row);
      }
      await log(db, id, now, "facilitator", "create", { seed, teams: teams.map((t) => t.id) });
      const b = await bundle(db, id);
      return reply({ room: id, seed, codes: await codesOf(deps.pepper, b) });
    }

    if (!roomId) fail(400, "Which room?");
    const b = await bundle(db, roomId);
    const room = b.room;

    // ---- the views
    if (route === "GET /api/state") {
      if (isF) {
        const all = withBots(RULES, b);
        // what to ask each team in the debrief: here only, never on the wall, the phones or the projected debrief
        const asks = room.phase === "done" ? mistakes(RULES, all) : [];
        return reply({ role: "facilitator", ...consoleView(RULES, all, await codesOf(deps.pepper, b)), mistakes: asks });
      }
      if (who.role === "wall") return reply({ role: "wall", ...wallView(RULES, b) });
      return reply({ role: "team", ...teamView(RULES, b, who.team, url.searchParams.get("seat")) });
    }
    if (route === "GET /api/debrief") {
      onlyF();
      if (room.phase !== "done") fail(409, "The debrief opens after the 2040 reckoning.");
      const runs = Math.max(0, Math.min(RUNS, Number(url.searchParams.get("runs") ?? RUNS) || 0));
      // the phones' replay opens now; if this can't be recorded the debrief still opens, and the next opening tries again
      if (!debriefOpened(b)) await log(db, room.id, now, "facilitator", "debrief", {}).catch((e) => console.error("prepared-plant:", e));
      return reply(debrief(RULES, withBots(RULES, b), runs));
    }
    if (route === "GET /api/replay") {
      if (who.role === "wall") fail(403, "The wall cannot do this.");
      if (room.phase !== "done") fail(409, "The replay opens after the 2040 reckoning.");
      if (!isF && !debriefOpened(b)) fail(409, "Your replay opens with the debrief.");
      const all = commentary(RULES, withBots(RULES, b), CHANCE_RUNS, who.role === "team" ? who.team : undefined);
      return reply({ role: isF ? "facilitator" : "team", ...all });
    }

    // ---- teams
    const myTeam = () => {
      const t = who.role === "team" ? b.teams.find((t) => t.id === who.team) : isF ? b.teams.find((t) => t.id === body.team) : undefined;
      if (!isF && who.role !== "team") return fail(403, "The wall cannot do this.");
      if (!t) return fail(404, "No such team.");
      if (t.bot) fail(409, "A bot plays this table.");
      return t;
    };
    const seatOf = (t: TeamRow) => {
      const s = String(body.seat ?? "");
      if (!seatsFor(t.size).includes(s)) fail(400, "No such seat on this team.");
      return s;
    };
    const roundOf = () => {
      if (body.round !== room.round) fail(409, "That round is not the current one.");
      return room.round;
    };

    if (route === "POST /api/room/join") {
      const t = myTeam(), seat = seatOf(t);
      const device = String(body.device ?? "").slice(0, 64);
      await db.upsert("seats", { room_id: room.id, team_id: t.id, seat, device, joined_at: now });
      return reply({ ok: true, team: t.id, seat, lead: leadFor(t.size, room.round) });
    }

    if (route === "POST /api/team/seal") {
      const t = myTeam();
      if (room.phase !== "setup") fail(409, "Pathways are sealed before round 1 opens.");
      const co = RULES.companies[t.company];
      if (!(t.paths ?? co.nat).includes(String(body.path))) fail(400, t.paths ? "This room fixes your pathway." : "Pick one of the company's pathways.");
      if (!RULES.stances.includes(String(body.stance))) fail(400, "Pick a stance.");
      await db.update("teams", { room_id: room.id, id: t.id }, { path: body.path, stance: body.stance, sealed_at: now });
      await log(db, room.id, now, who.role, "seal", { team: t.id }); // the pathway stays out of the log
      return reply({ ok: true });
    }

    if (route === "POST /api/round/estimate") {
      const t = myTeam(), seat = seatOf(t), r = roundOf();
      const v = body.value;
      if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 100) fail(400, "An estimate is a whole number from 0 to 100.");
      if (body.kind === "team") {
        // The team estimate: the lead, at lock, with the memo facts the decision used.
        if (seat !== leadFor(t.size, r)) fail(403, "Only this round's lead enters the team estimate.");
        if (!afterLockBeforeShocks(room)) fail(409, "The team estimate is entered at lock, before the dice.");
        const facts = Array.isArray(body.facts) ? (body.facts as unknown[]).map(String).slice(0, 40) : [];
        await db.upsert("estimates", { room_id: room.id, team_id: t.id, round: r, seat: "team", value: v, facts, at: now });
      } else {
        if (room.phase !== "plan") fail(409, "Seat estimates are entered during Plan, before acting.");
        await db.upsert("estimates", { room_id: room.id, team_id: t.id, round: r, seat, value: v, facts: [], at: now });
      }
      return reply({ ok: true });
    }

    if (route === "POST /api/round/taps") {
      const t = myTeam(), seat = seatOf(t), r = roundOf();
      if (!afterLockBeforeShocks(room)) fail(409, "The three taps are answered at lock, before the dice.");
      const bool = (k: string) => {
        if (typeof body[k] !== "boolean") fail(400, "Each tap is yes or no.");
        return body[k] as boolean;
      };
      await db.upsert("decision_taps", { room_id: room.id, team_id: t.id, round: r, seat, said: bool("said"), asked: bool("asked"), agree: bool("agree"), at: now });
      return reply({ ok: true });
    }

    if (route === "POST /api/round/table") {
      const t = myTeam(), seat = seatOf(t), r = roundOf();
      if (room.phase !== "plan") fail(409, "Cards are tabled during Plan.");
      const cards = Array.isArray(body.cards) ? [...new Set((body.cards as unknown[]).map(String))] : null;
      if (!cards || cards.length > 4) fail(400, "Bad cards.");
      for (const c of cards!) if (!RULES.actions.includes(c) || cardOwner(t.size, c) !== seat) fail(400, `${c} is not this seat's card.`);
      await db.upsert("tabled", { room_id: room.id, team_id: t.id, round: r, seat, cards, at: now });
      return reply({ ok: true });
    }

    if (route === "POST /api/round/submit") {
      const t = myTeam(), r = roundOf();
      const by = isF ? "facilitator" : seatOf(t);
      if (!isF && by !== leadFor(t.size, r)) fail(403, "Only this round's lead sends the team's actions.");
      const open = room.phase === "plan" || (isF && room.phase === "locked" && room.applied === 0);
      if (!open) fail(409, "This round is locked.");
      const acts = toActions(RULES, b.teams, t, body.cards, true);
      if (!Array.isArray(acts)) fail(400, acts.error);
      if (!isF) {
        // only the seat holder tables its cards: the lead sends what the seats put on the table
        for (const c of body.cards as SubmissionRow["cards"]) {
          const on = b.tabled.find((x) => x.team_id === t.id && x.round === r && x.seat === c.seat);
          if (!on || !on.cards.includes(c.card)) fail(400, `${c.card} is not on the table: its seat tables it first.`);
        }
      }
      const ps = (body.plant_state ?? "idle") as SubmissionRow["plant_state"];
      if (ps !== "idle" && ps !== "dayjob") fail(400, "A new plant starts idle or on a day job.");
      const allies = Array.isArray(body.allies) ? (body.allies as unknown[]).map(String).filter((x) => b.teams.some((o) => o.id === x && o.id !== t.id)) : [];
      const row: SubmissionRow = {
        room_id: room.id, team_id: t.id, round: r, cards: body.cards as SubmissionRow["cards"], plant_state: ps, foreign: body.foreign === true, us: body.us === true,
        allies, by, at: now,
      };
      await db.upsert("submissions", row);
      if (isF) await log(db, room.id, now, "facilitator", "submit-for", { team: t.id, round: r });
      return reply({ ok: true });
    }

    // ---- facilitator: the round
    if (route === "POST /api/round/open") {
      onlyF();
      const next = room.round + 1;
      if (room.phase === "setup") {
        if (b.teams.some((t) => !t.sealed_at)) fail(409, "Every team seals a pathway and a stance first.");
      } else if (room.phase !== "resolved" || next > 3) fail(409, "The current round is not resolved yet, or the game is at its last round.");
      const at = clock();
      const deadline = new Date(at.getTime() + room.plan_minutes * 60_000).toISOString();
      await bump(db, room, { phase: "plan", round: next, applied: 0 });
      await db.upsert("rounds", { room_id: room.id, round: next, opened_at: now, deadline, locked_at: null, steps: [] });
      // deal each seat its memo for the round, from the state the round starts in
      const { world: w } = replay(RULES, b, { round: next, applied: 0, reckoned: false });
      const dealt = w ? b.teams.flatMap((t, i) => t.bot ? [] : dealTeam(RULES, w, i, t, next)) : [];
      for (const m of dealt) await db.upsert("memo_deals", m);
      await log(db, room.id, now, "facilitator", "open", { round: next, memos: dealt.map((m) => `${m.team_id}:${m.memo_key}`) });
      return reply({ ok: true, round: next, deadline });
    }

    if (route === "POST /api/round/lock") {
      onlyF();
      const r = roundOf();
      if (room.phase !== "plan") fail(409, "This round is not in Plan.");
      await bump(db, room, { phase: "locked" });
      await db.update("rounds", { room_id: room.id, round: r }, { locked_at: now });
      await log(db, room.id, now, "facilitator", "lock", { round: r, submitted: b.submissions.filter((s) => s.round === r).map((s) => s.team_id) });
      return reply({ ok: true });
    }

    if (route === "POST /api/console/step" || route === "POST /api/console/roll") {
      onlyF();
      const at = `${room.round}.${room.applied}`;
      if (body.expect !== at) fail(409, "The console is behind: another step was applied. Reload.", { at });
      if (room.phase === "resolved" && room.round === 3) {
        // the 2040 reckoning
        if (route === "POST /api/console/roll") fail(409, "There are no dice at the reckoning.");
        await bump(db, room, { phase: "done" });
        await log(db, room.id, now, "facilitator", "step", { round: 4, step: "reckoning" });
        return reply({ ok: true, step: "reckoning" });
      }
      if (room.phase !== "locked" && room.phase !== "resolving") fail(409, "Lock the round before resolving it.");
      const name = STEPS[room.applied];
      if (route === "POST /api/console/roll" && name !== "shocks") fail(409, `The next step is ${name}, not the dice.`);
      // one step, or with `through` every step up to the dice, or from there to the end of the round
      const dice = STEPS.indexOf("shocks");
      if (body.through && name === "shocks") fail(409, "The dice are next: roll them.");
      const applied = body.through ? (room.applied < dice ? dice : STEPS.length) : room.applied + 1;
      const pr = { round: room.round, applied, reckoned: false };
      const { snapshots, ctx } = replay(RULES, b, pr);
      await bump(db, room, { applied, phase: applied === STEPS.length ? "resolved" : "resolving" });
      const prev = b.rounds.find((x) => x.round === room.round);
      await db.update("rounds", { room_id: room.id, round: room.round }, { steps: [...(prev?.steps ?? []).slice(0, room.applied), ...snapshots.slice(room.applied)] });
      const names = STEPS.slice(room.applied, applied);
      for (const step of names) await log(db, room.id, now, "facilitator", "step", { round: room.round, step });
      return reply({ ok: true, step: names[names.length - 1], steps: names, dice: name === "shocks" ? ctx!.dice : undefined });
    }

    if (route === "POST /api/console/override") {
      onlyF();
      if (room.round < 1) fail(409, "There is nothing to correct before round 1.");
      const t = b.teams.find((t) => t.id === body.team);
      if (!t) fail(404, "No such team.");
      const tokens = Number(body.tokens);
      if (!Number.isFinite(tokens) || tokens === 0 || Math.abs(tokens) > 50) fail(400, "An override moves tokens: a number, not zero.");
      const reason = String(body.reason ?? "").trim().slice(0, 200);
      if (!reason) fail(400, "Say why, for the debrief.");
      if (room.phase === "done") fail(409, "The game is over.");
      // Applied after the last step applied; a round still in Plan or just locked gets it after the previous round's last step.
      const o: Override = room.applied > 0
        ? { round: room.round, after: room.applied, team: t!.id, tokens, reason }
        : { round: room.round - 1, after: STEPS.length, team: t!.id, tokens, reason };
      if (o.round < 1) fail(409, "Corrections start once round 1 has a step applied.");
      await log(db, room.id, now, "facilitator", "override", o as unknown as Row);
      // The stored snapshot after that step now includes the correction, so a replay still matches.
      const nb = await bundle(db, room.id);
      const { snapshots } = replay(RULES, nb, { round: o.round, applied: o.after, reckoned: false });
      const rr = nb.rounds.find((x) => x.round === o.round);
      if (rr) await db.update("rounds", { room_id: room.id, round: o.round }, { steps: [...rr.steps.slice(0, o.after - 1), snapshots[o.after - 1]] });
      return reply({ ok: true, override: o });
    }

    if (route === "POST /api/console/replay") {
      onlyF();
      const r = Number(body.round);
      const pr = progressOf(room);
      if (!(r >= 1 && r <= pr.round)) fail(400, "Replay a round that has started.");
      const n = r < pr.round ? STEPS.length : pr.applied;
      const { snapshots } = replay(RULES, b, { round: r, applied: n, reckoned: false });
      const stored = b.rounds.find((x) => x.round === r)?.steps ?? [];
      // The database keeps a snapshot's fields in its own order, so a different order is not a difference.
      const inOrder = (_: string, v: unknown) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v;
      const same = snapshots.map((s, k) => JSON.stringify(s, inOrder) === JSON.stringify(stored[k], inOrder));
      if (body.rewind === true) {
        if (r !== room.round || room.phase === "plan" || room.phase === "done") fail(409, "Only the round being resolved can be rewound.");
        await bump(db, room, { phase: "locked", applied: 0 });
        await db.update("rounds", { room_id: room.id, round: r }, { steps: [] });
        await log(db, room.id, now, "facilitator", "rewind", { round: r });
      }
      return reply({ ok: true, round: r, steps: STEPS.slice(0, n).map((s, k) => ({ step: s, same: same[k] })), same: same.every(Boolean) && stored.length === n });
    }

    // ---- deletion, as the participant notice promises
    if (route === "POST /api/console/delete-seat") {
      onlyF();
      const t = myTeam(), seat = seatOf(t);
      const mine = { room_id: room.id, team_id: t.id, seat };
      const removed: Record<string, number> = {};
      for (const table of ["estimates", "decision_taps", "tabled", "seats"] as const) removed[table] = await db.remove(table, mine);
      await log(db, room.id, now, "facilitator", "delete-seat", { team: t.id, seat });
      return reply({ ok: true, removed });
    }
    if (route === "POST /api/console/delete-room") {
      onlyF();
      if (body.confirm !== room.id) fail(400, "Confirm with the room's id. This cannot be undone.");
      if (await db.remove("rooms", { id: room.id }) !== 1) fail(409, "The room was already gone.");
      return reply({ ok: true, deleted: room.id });
    }

    return reply({ error: "Not found." }, 404);
  } catch (e) {
    if (e instanceof HttpError) return reply({ error: e.message, ...e.extra }, e.status);
    console.error("prepared-plant:", e);
    return reply({ error: "The server could not answer. Try again." }, 500);
  }
}

// Lock to the dice: the team estimate and the three taps belong here.
function afterLockBeforeShocks(room: RoomRow): boolean {
  return (room.phase === "locked" || room.phase === "resolving") && room.applied <= STEPS.indexOf("shocks");
}
