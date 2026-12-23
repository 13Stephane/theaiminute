// The request handler for `after-game`: what people take away from a game, the
// same day and some weeks later. One service for every game. Independent of
// Supabase so the tests can run it on in-memory tables. It never calls a model.
//
// GET  /api/health
// GET  /api/form              player: the questions open today, and the player's own answers
// POST /api/answer            player {same_day: [text]} before later_on, {did, later} from later_on
// POST /api/forget            player: deletes the player's own answers
// GET  /api/sessions          facilitator: every session, its code and its counts, and the questions per game
// POST /api/session/create    facilitator {id, game, title, same_day, later, later_on, delete_by}
// GET  /api/results?session=  facilitator: the answers, without who gave them
// POST /api/session/later     facilitator {session}: ask the later question from today
// POST /api/session/delete    facilitator {session, confirm: <the session id>}
//
// Codes travel in headers, never in the address: x-code carries the facilitator
// code or the session code, x-person the personal code the player's phone made up.
//
// Fewer than FEW answers to a question are counted and never shown, so nobody
// is singled out in a small group. A session past its delete_by is deleted, with
// its answers, by the next request that reaches this function.

import { ALPHABET, deriveCode, newSalt, normalizeCode, sameCode } from "../_shared/classcode.ts";
import QUESTIONS from "./questions.json" with { type: "json" };

export const FEW = 5;
export const MAX_TEXT = 600;
export const MAX_PEOPLE = 200;
export const DID = ["yes", "part", "not_yet", "no"];

export type Session = { id: string; game: string; title: string; salt: string; same_day: string[]; later: string; later_on: string; delete_by: string; created_on: string };
export type Answer = { session_id: string; person: string; same_day: string[] | null; did: string | null; later: string | null };

export interface Db {
  sessions(): Promise<Session[]>;
  addSession(s: Session): Promise<void>;
  setLaterOn(id: string, day: string): Promise<void>;
  removeSession(id: string): Promise<void>; // takes its answers with it
  answers(session: string): Promise<Answer[]>;
  saveAnswer(session: string, person: string, patch: Partial<Answer>): Promise<void>; // changes only the columns given
  removeAnswer(session: string, person: string): Promise<number>;
}
export type Deps = { db: Db | null; facilitatorCode: string; pepper: string; allowedOrigins: string; now?: () => Date };

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
const fail = (status: number, msg: string): never => { throw new HttpError(status, msg); };

export const sessionCode = (pepper: string, s: Session) => deriveCode(pepper, "after-game:" + s.salt);

async function personKey(pepper: string, s: Session, code: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`after-game:${s.salt}:${code}`)));
  return Array.from(mac, (x) => x.toString(16).padStart(2, "0")).join("");
}
const PERSON_RE = new RegExp(`^[${ALPHABET}]{8}$`);

const text = (v: unknown, what: string, max = MAX_TEXT): string => {
  if (typeof v !== "string") return fail(400, `${what} must be text.`);
  const t = v.trim();
  return t.length > max ? fail(400, `${what} is longer than ${max} characters.`) : t;
};
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

// The answers to one question, in an order that says nothing about who came first.
const shown = (texts: string[]) => {
  const given = texts.filter(Boolean);
  return { people: given.length, texts: given.length >= FEW ? given : null };
};

export function results(s: Session, answers: Answer[]) {
  const rows = [...answers].sort((a, b) => a.person < b.person ? -1 : 1);
  const back = rows.filter((a) => a.did);
  const enough = back.length >= FEW;
  const day = s.same_day.map((q, i) => ({ asks: q, ...shown(rows.map((a) => a.same_day?.[i] ?? "")) }));
  return {
    few: FEW,
    same_day: day,
    later: {
      asks: s.later,
      people: back.length,
      did: enough ? Object.fromEntries(DID.map((d) => [d, back.filter((a) => a.did === d).length])) : null,
      // what a person planned beside what came of it
      pairs: enough ? back.map((a) => ({ did: a.did, planned: s.same_day.map((_, i) => day[i].texts ? a.same_day?.[i] ?? "" : ""), happened: a.later || "" })) : null,
    },
  };
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/after-game(?=\/|$)/, "") || "/";
  const origin = req.headers.get("Origin") || "";
  const allowed = deps.allowedOrigins.split(",").map((s) => s.trim()).filter(Boolean);
  const okOrigin = allowed.includes(origin);
  const cors: Record<string, string> = {
    "Access-Control-Allow-Origin": okOrigin ? origin : (allowed[0] || ""),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-code, x-person",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
  };
  const reply = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" } });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (path === "/api/health") return reply({ ok: true, database: !!deps.db, codes: !!(deps.facilitatorCode && deps.pepper), originAllowed: okOrigin });
  if (!okOrigin) return reply({ error: "This page's address is not allowed." }, 403);
  if (!deps.db || !deps.facilitatorCode || !deps.pepper) return reply({ error: "The server is not set up yet." }, 500);
  const db = deps.db, pepper = deps.pepper;

  try {
    const today = (deps.now?.() ?? new Date()).toISOString().slice(0, 10);
    let all = await db.sessions();
    for (const s of all) if (s.delete_by <= today) await db.removeSession(s.id);
    all = all.filter((s) => s.delete_by > today);

    const code = req.headers.get("x-code") || "", at = `${req.method} ${path}`;
    let body: Record<string, unknown> = {};
    if (req.method === "POST") {
      const raw = await req.text();
      if (raw.length > 20000) fail(413, "That is too long.");
      try { body = JSON.parse(raw || "{}"); } catch { fail(400, "Not valid JSON."); }
      if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "Not valid JSON.");
    }

    if (code && sameCode(code, deps.facilitatorCode)) {
      const find = (id: unknown): Session => all.find((s) => s.id === id) ?? fail(404, "No such session.");
      if (at === "GET /api/sessions") {
        const sessions = await Promise.all(all.map(async (s) => {
          const a = await db.answers(s.id);
          const { salt: _, ...open } = s;
          return { ...open, code: await sessionCode(pepper, s), asking: today >= s.later_on ? "later" : "same-day", same_day_people: a.filter((x) => x.same_day?.some(Boolean)).length, later_people: a.filter((x) => x.did).length };
        }));
        return reply({ today, sessions: sessions.sort((a, b) => a.created_on < b.created_on ? 1 : -1), questions: QUESTIONS });
      }
      if (at === "GET /api/results") {
        const s = find(url.searchParams.get("session"));
        return reply(results(s, await db.answers(s.id)));
      }
      if (at === "POST /api/session/create") {
        const id = text(body.id, "The label", 40);
        if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) fail(400, "The label takes small letters, digits and dashes, such as room-1.");
        if (all.some((s) => s.id === id)) fail(409, "There is already a session with that label.");
        if (typeof body.game !== "string" || !Object.hasOwn(QUESTIONS, body.game)) fail(400, "Choose a game.");
        const asks = (Array.isArray(body.same_day) ? body.same_day : []).map((q) => text(q, "A question", 200)).filter(Boolean);
        if (!asks.length || asks.length > 3) fail(400, "Ask one to three questions on the day.");
        const title = text(body.title, "The title", 80) || fail(400, "Give the title people will see.");
        const later = text(body.later, "The later question", 200) || fail(400, "Write the later question.");
        if (!isDay(body.later_on) || !isDay(body.delete_by)) return fail(400, "Give both dates.");
        if (body.later_on <= today) fail(400, "The later question must come after today.");
        if (body.delete_by <= body.later_on) fail(400, "The deletion date must come after the later question.");
        if (Date.parse(body.delete_by) - Date.parse(today) > 366 * 864e5) fail(400, "Answers can be kept for one year at most.");
        const s: Session = { id, game: body.game as string, title, salt: newSalt(), same_day: asks, later, later_on: body.later_on, delete_by: body.delete_by, created_on: today };
        // a code shared by two sessions would mix their answers
        const taken = await Promise.all(all.map((x) => sessionCode(pepper, x)));
        while (taken.includes(await sessionCode(pepper, s))) s.salt = newSalt();
        await db.addSession(s);
        return reply({ id, code: await sessionCode(pepper, s) });
      }
      if (at === "POST /api/session/later") {
        const s = find(body.session);
        if (s.later_on > today) await db.setLaterOn(s.id, today);
        return reply({ ok: true });
      }
      if (at === "POST /api/session/delete") {
        const s = find(body.session);
        if (body.confirm !== s.id) fail(400, "Type the session's label to delete it.");
        await db.removeSession(s.id);
        return reply({ ok: true });
      }
      return reply({ error: "Not found." }, 404);
    }

    let s: Session | undefined;
    const typed = normalizeCode(code);
    if (typed) for (const x of all) if (sameCode(typed, await sessionCode(pepper, x))) s = x;
    if (!s) return reply({ error: "That code was not recognised. The form may have closed." }, 401);
    const asking = today >= s.later_on ? "later" : "same-day";
    const personal = normalizeCode(req.headers.get("x-person"));
    if (personal && !PERSON_RE.test(personal)) fail(400, "A personal code has eight letters and digits.");
    const person = personal ? await personKey(pepper, s, personal) : "";

    if (at === "GET /api/form") {
      const mine = person ? (await db.answers(s.id)).find((a) => a.person === person) : undefined;
      return reply({
        title: s.title, asking, same_day: s.same_day, later: s.later, later_on: s.later_on, delete_by: s.delete_by, few: FEW, max: MAX_TEXT,
        mine: mine ? { same_day: mine.same_day, did: mine.did, later: mine.later } : null,
      });
    }
    if (!person) fail(400, "The personal code is missing.");
    if (at === "POST /api/answer") {
      if (body.asking !== asking) fail(409, "The question changed. Reload the page.");
      const before = await db.answers(s.id);
      if (!before.some((a) => a.person === person) && before.length >= MAX_PEOPLE) fail(429, "This form is full.");
      if (asking === "same-day") {
        const given = Array.isArray(body.same_day) ? body.same_day : fail(400, "Write at least one answer.");
        if (given.length !== s.same_day.length) fail(400, "The questions changed. Reload the page.");
        const texts = given.map((t: unknown) => text(t, "An answer"));
        if (!texts.some(Boolean)) fail(400, "Write at least one answer.");
        await db.saveAnswer(s.id, person, { same_day: texts });
      } else {
        if (!DID.includes(body.did as string)) fail(400, "Choose one of the four answers.");
        await db.saveAnswer(s.id, person, { did: body.did as string, later: text(body.later ?? "", "The answer") });
      }
      return reply({ ok: true });
    }
    if (at === "POST /api/forget") return reply({ deleted: await db.removeAnswer(s.id, person) });
    return reply({ error: "Not found." }, 404);
  } catch (e) {
    if (e instanceof HttpError) return reply({ error: e.message }, e.status);
    console.error("after-game", e instanceof Error ? e.message : "failed"); // never the request: it holds what a person wrote
    return reply({ error: "Something went wrong on the server. Try again." }, 500);
  }
}
