// The Prepared Plant: seat memos. Each company has a memo bank
// (memos/<company>.json); at round open every seat of every team whose
// company has a bank is dealt the memo whose variant matches the hidden
// state. Nobody sees a number: the variant chosen carries the odds.
//
// Variants: route_normal | route_slow (Technology), band_early | band_late
// and landed | not_landed (Market and policy; landed also in 2033 where the
// bank has one), one (the rest). A text part
// shown only under a condition is {if, text}. Slots in brackets are filled
// from the state. Memos and facts are stored on prepared_plant_memo_deals;
// the team view shows them to their own team only.

import type { Rules, World } from "./engine.ts";
import type { MemoRow, TeamRow } from "./game.ts";
import HALVOY from "./memos/Halvoy.json" with { type: "json" };
import KALDVIK from "./memos/Kaldvik.json" with { type: "json" };
import NODULA from "./memos/Nodula.json" with { type: "json" };
import SWITCHYARD from "./memos/Switchyard.json" with { type: "json" };

type Part = string | { if: string; text: string };
export type MemoFact = { id: string; text: string; key?: boolean; if?: string };
export type Memo = { seat: string; round: number; variant: string; paths?: string[]; title: string; text: Part[]; facts: MemoFact[] };
export type MemoBank = { company: string; need: string; event_lines: Record<string, string>; memos: Memo[] };

export const BANKS: Record<string, MemoBank> = {
  Halvoy: HALVOY as MemoBank, Kaldvik: KALDVIK as MemoBank, Nodula: NODULA as MemoBank, Switchyard: SWITCHYARD as MemoBank,
};

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];

// What a memo may know about the world at the start of round r, for team i.
export function memoState(rules: Rules, w: World, i: number, r: number, need: string) {
  const t = w.teams[i];
  const rivals = w.teams.filter((o) => o.i !== i && !o.failed && (o.path === t.path || o.needs.some((n) => t.needs.includes(n))));
  const users = w.teams.filter((o) => !o.failed && o.crop && w.has_S(o, r) && !rules.companies[o.co].feed_exempt).length;
  const threshold = rules.params.crowd_threshold;
  const next = w.deck[r]; // the event the round after this one brings
  return {
    path: t.path,
    route: t.route_slow ? "route_slow" : "route_normal",
    routeNow: t.route_slow && !t.tested ? "route_slow" : "route_normal", // a Test settles it
    band: (w.band[need] ?? 0) >= 0 ? "band_early" : "band_late",
    landed: need in w.landed ? "landed" : "not_landed",
    when: {
      rival_on_path: rivals.length > 0,
      rival_has_channel: rivals.some((o) => o.comp.C !== null),
      rival_quiet: rivals.length > 0 && !rivals.some((o) => o.comp.C !== null),
      crowd_reached: users >= threshold,
      crowd_next: threshold - users === 1,
      crowd_far: threshold - users >= 2,
      one_line: w.slots_S === 1,
      many_lines: w.slots_S > 1,
      event_line: r < 3 && next !== undefined,
    } as Record<string, boolean>,
    slots: {
      "[CROP_PLANTS]": WORDS[users] ?? String(users),
      "[CROP_GAP]": WORDS[Math.max(0, threshold - users)] ?? String(threshold - users),
      "[CROP_THRESHOLD]": String(threshold),
      "[EVENT_NEXT]": next ?? "",
    } as Record<string, string>,
  };
}

// The variant a seat's memo takes this round.
// The pathways of a company on which every seat has a memo. A company without a
// bank keeps them all.
export function memoPaths(rules: Rules, co: string): string[] {
  const bank = BANKS[co], nat = rules.companies[co].nat;
  return bank ? nat.filter((p) => bank.memos.some((m) => m.seat === "tech" && (!m.paths || m.paths.includes(p)))) : nat;
}

function variantFor(seat: string, r: number, s: ReturnType<typeof memoState>): string {
  if (seat === "tech") return r === 1 ? s.route : r === 2 ? s.routeNow : "one";
  if (seat === "market") return r === 3 ? s.landed : s.band;
  return "one";
}

function fill(text: string, s: ReturnType<typeof memoState>, bank: MemoBank): string {
  let out = text.replace("[EVENT LINE]", bank.event_lines[s.slots["[EVENT_NEXT]"]] ?? "");
  for (const [k, v] of Object.entries(s.slots)) out = out.split(k).join(v);
  return out;
}

// The memos one team is dealt at the start of round r: one row per seat that
// has a memo. On a 3-player team the Finance memo is dealt too; the merged
// Market and policy seat reads it.
export function dealTeam(rules: Rules, w: World, i: number, team: TeamRow, r: number): MemoRow[] {
  const bank = BANKS[team.company];
  if (!bank) return [];
  const s = memoState(rules, w, i, r, bank.need);
  const rows: MemoRow[] = [];
  for (const seat of ["tech", "ops", "market", "finance"]) {
    const find = (v: string) => bank.memos.find((m) => m.seat === seat && m.round === r && m.variant === v && (!m.paths || m.paths.includes(s.path)));
    let v = variantFor(seat, r, s), m = find(v);
    // A need can land in 2029: the 2033 signal is then old news. Banks that have a memo for it deal that one.
    if (seat === "market" && r === 2 && s.landed === "landed" && find("landed")) m = find(v = "landed");
    if (!m) continue;
    const shown = (p: Part) => typeof p === "string" || s.when[p.if];
    const body = m.text.filter(shown).map((p) => fill(typeof p === "string" ? p : p.text, s, bank)).filter((x) => x).join(" ");
    const facts = m.facts.filter((f) => !f.if || s.when[f.if]).map((f) => ({ id: f.id, text: fill(f.text, s, bank), ...(f.key ? { key: true } : {}) }));
    rows.push({ room_id: team.room_id, team_id: team.id, round: r, seat, memo_key: `${bank.company}.${seat}.${r}.${v}`, text: m.title + "\n" + body, facts });
  }
  return rows;
}
