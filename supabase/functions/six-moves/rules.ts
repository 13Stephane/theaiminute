// Six Moves rules on the server: team codes, the hidden answers, and the check
// on every round a team submits. The engine is the page's own (engine.js, generated
// from artifacts/six-moves.html), so the server and the page cannot disagree on a
// rule. The server enforces only what the page already enforces before it lets a
// team submit (turnReady and checkSelection); it adds no rule of its own.

import { deriveCode } from "../_shared/classcode.ts";
// @ts-ignore: generated plain JavaScript, typed loosely below
import * as E from "./engine.js";

// deno-lint-ignore no-explicit-any
type Any = any;
const ENGINE: Any = E;
export const CASES: Record<string, Any> = ENGINE.GAME_DATA.cases;

export type Draw = { fav: boolean; bindBad: boolean };
export type Draws = Record<string, Draw>;

// A team's code: the game's own salt and the team's id, through the same HMAC as
// the class code. The code itself is never stored.
export function teamCode(pepper: string, gameSalt: string, teamId: string): Promise<string> {
  return deriveCode(pepper, gameSalt + "|six-moves|" + teamId);
}

// Drawn when a game is set up and kept with its settings, so that codes last the
// whole course: rotating the class code between days leaves them alone, and a new
// game gets new ones. It never leaves the server (teamSettings, settingsToStore).
export function newCodeSalt(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Draws used to live in the settings document, obfuscated with a salt the page
// also held. They now live in their own document, which only facilitators read.
// An older game's draws are still read from its settings until moved.
export function legacyDraws(settings: Any): Draws {
  const out: Draws = {};
  if (!settings || !settings.draws) return out;
  for (const k of Object.keys(settings.draws)) {
    const d = ENGINE.getDraw(settings, k);
    if (d && typeof d.fav === "boolean") out[k] = { fav: d.fav, bindBad: !!d.bindBad };
  }
  return out;
}

// What a team may see of the settings: everything but the hidden answers.
export function teamSettings(settings: Any, draws: Draws): Any {
  if (!settings) return null;
  const s = structuredClone(settings);
  delete s.draws;
  delete s.salt;
  delete s.codeSalt;
  s.drawn = Object.fromEntries(Object.keys(draws).map((k) => [k, true]));
  return s;
}

// Strip what a facilitator's settings write must not store: draws are written
// through /api/draw only.
export function settingsToStore(data: Any): Any {
  const s = structuredClone(data);
  delete s.draws;
  delete s.salt;
  delete s.drawn;
  delete s.codeSalt;
  return s;
}

export function draw(p: number, fav?: boolean, prev?: Draw): Draw {
  const u = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  return { fav: typeof fav === "boolean" ? fav : u() < p, bindBad: prev ? prev.bindBad : u() < 0.5 };
}

// The team's game as the server resolved it, with the hidden answer applied only
// where the rules have revealed it. The draw itself never leaves the server.
export function teamReplay(caseKey: string, doc: Any, draws: Draws): Any {
  const cs = CASES[caseKey];
  if (!cs || !doc) return null;
  const rep = ENGINE.replay(cs, doc, { draws: draws[caseKey] ? { [caseKey]: draws[caseKey] } : {} });
  return { rounds: rep.rounds, states: rep.states, final: rep.final, score: rep.score };
}

// The database keeps a document's fields in its own order, so a different order is not a change.
const inOrder = (_: string, v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null, inOrder) === JSON.stringify(b ?? null, inOrder);
const isInt = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) < hi;
const ADDED_LATER = ["feedback", "reflection"];

function withoutLater(t: Any) {
  const c = { ...t };
  for (const k of ADDED_LATER) delete c[k];
  return c;
}

// Takes back a team's last round, which must be `round`. The charter and the earlier
// rounds stay. The round itself is kept under `undone`, because the team has seen its
// results. The end-of-game debrief goes: it described a game that is no longer over.
// Returns null when `round` is not the last round.
export function undoRound(doc: Any, round: number, now: string): Any {
  const turns: Any[] = (doc && doc.turns) || [];
  if (!turns.length || turns.length !== round) return null;
  const next = structuredClone(doc);
  next.undone = (next.undone || []).concat([{ round, at: now, turn: next.turns.pop() }]);
  delete next.debrief;
  next.updatedAt = now;
  return next;
}

// Returns null when a team may write `next` over `prev`, or the reason it may not.
// `submittedAt` on a new round is set by the server.
export function checkTeamWrite(o: {
  caseKey: string;
  prev: Any;
  next: Any;
  draws: Draws;
  openRound: number;
  now: string;
}): string | null {
  const cs = CASES[o.caseKey];
  if (!cs) return "This team has no case.";
  const prev = o.prev || {}, next = o.next;
  const before: Any[] = prev.turns || [], after: Any[] = next.turns || [];
  const locked = !!(prev.charter && prev.charter.locked);

  if (locked && !same(prev.charter, next.charter)) return "The charter is locked.";
  if (locked && !same(prev.players, next.players)) return "The team's names are fixed once the charter is locked.";
  if (!Array.isArray(after)) return "Bad request.";
  if (!same(prev.undone, next.undone)) return "Only facilitators can undo a round.";
  if (after.length < before.length) return "A submitted round cannot be removed.";
  for (let i = 0; i < before.length; i++) {
    if (!same(withoutLater(before[i]), withoutLater(after[i]))) return "A submitted round cannot be changed.";
    for (const k of ADDED_LATER) if (before[i][k] !== undefined && !same(before[i][k], after[i][k])) return "A submitted round cannot be changed.";
  }
  if (after.length === before.length) return null;
  if (after.length > before.length + 1) return "Submit one round at a time.";
  if (!locked) return "Lock the charter before playing a round.";

  const t = after[after.length - 1];
  const r = before.length + 1;
  if (!t || typeof t !== "object" || t.round !== r) return "This is not the next round.";
  const rep = ENGINE.replay(cs, prev, { draws: o.draws[o.caseKey] ? { [o.caseKey]: o.draws[o.caseKey] } : {} });
  if (rep.final.ended) return "The game is over for this team.";
  if (r === 2 && !o.draws[o.caseKey]) return "Round 2 opens once the facilitators have drawn the hidden answers.";
  if (r > Math.max(o.openRound || 0, 2)) return "Round " + r + " is not open yet.";
  if (rep.rounds.length !== before.length) return "This team's earlier rounds cannot be resolved.";

  // The cards, as the page builds them: known ids, a listed option, a route for a pivot.
  if (!Array.isArray(t.cards) || t.cards.length === 0) return "Choose your moves.";
  const ids = new Set<string>();
  for (const c of t.cards) {
    const card = c && typeof c.id === "string" ? ENGINE.findCard(cs, c.id) : null;
    if (!card) return "Unknown card.";
    if (ids.has(c.id)) return "A card can be played once a round.";
    ids.add(c.id);
    if (card.options && c.opt !== undefined && !card.options.some((x: Any) => x.id === c.opt)) return "Unknown option on " + card.name + ".";
    if (c.route !== undefined && !Object.hasOwn(cs.routes, c.route)) return "Unknown route.";
  }
  if (t.agreed !== "all" && t.agreed !== "ceo") return "Say how the team decided.";

  const last = before[before.length - 1];
  if (t.due !== undefined) {
    const p = last && last.promise;
    if (!p || p.none) return "No promise is due this round.";
    if (t.due.type === "decided") {
      const dec = p.kind === "decision" ? cs.decisions[p.target] : null;
      if (!dec || !dec.opts.includes(t.due.choice)) return "That answer is not one of the decision's options.";
    } else if (t.due.type === "release") {
      if (typeof t.due.reason !== "string" || t.due.reason.length > 200) return "Give a reason for releasing the promise.";
    } else return "Bad request.";
  }
  const st = ENGINE.preDue(cs, rep.final, last, t.due);
  const chk = ENGINE.checkSelection(cs, st, r, t.cards);
  if (!chk.ok) return chk.reasons[0];

  if (r >= 2) {
    if (!isInt(t.pm, 0, cs.pm[String(r)].options.length)) return "Answer the people moment.";
  } else if (t.pm !== undefined) return "There is no people moment in Round 1.";

  if (r < 3) {
    const p = t.promise;
    if (!p || typeof p !== "object") return "Make a promise, or choose no promise.";
    if (!p.none) {
      const players = (next.players || []).length || 3;
      if (!isInt(p.owner, 0, players)) return "Say who makes the promise.";
      if (p.kind === "card") {
        const played = new Set(st.played.map((x: Any) => x.id));
        if (typeof p.target !== "string" || !ENGINE.findCard(cs, p.target) || played.has(p.target) || ids.has(p.target)) return "Promise a card the team has not played.";
      } else if (p.kind === "decision") {
        const dec = isInt(p.target, 0, cs.decisions.length) ? cs.decisions[p.target] : null;
        if (!dec || !ENGINE.decisionOpen(cs, st, r, t.cards, dec)) return "That decision is not open.";
      } else return "Make a promise, or choose no promise.";
    }
  } else if (t.promise !== undefined) return "There is no promise in the last round.";

  t.submittedAt = o.now;
  const after2 = ENGINE.replay(cs, next, { draws: { [o.caseKey]: o.draws[o.caseKey] } });
  if (after2.rounds.length !== r) return "This round cannot be resolved.";
  return null;
}
