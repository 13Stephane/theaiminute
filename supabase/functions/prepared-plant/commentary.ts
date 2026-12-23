// The Prepared Plant: a finished game told again, step by step, with commentary.
//
//   game    for the room: each round's odds, moves, dice and money, then 2040
//   teams   for each team: where it stood, what it chose, what happened
//
// No model writes any of this. Every sentence is filled in from the engine's
// own state, so the commentary cannot say something that did not happen.
//
// chance is how often a team succeeds when the rest of the game is played again
// with new dice: people's actions as they sent them, the hidden leans and the
// events as they were. A bot decides again from the dice it meets. The points
// are before 2029, after 2029 and after 2033; after 2037 no dice are left, so
// the last one is the result. It differs from the debrief's odds, which draw
// the leans and the events again too.
//
// The whole game names teams and their pathways' needs, so only the
// facilitator gets it. A team's phone gets its own team, as `only`.

import { eventOddsMod, req, type RoundCtx, type Rules, STEPS, type World } from "./engine.ts";
import { type Bundle, COMP_NAMES, COMPANY_NAMES, eventText, NEED_SHORT, num, replay, STANCE_NAMES, wallMoves, YEARS } from "./game.ts";
import { informedOdds, seedsFor } from "./debrief.ts";
import { teamRecap } from "./recap.ts";
import { storyOf, wallFinal } from "./story.ts";

export const CHANCE_RUNS = 300;
const TURN = 0.15; // a smaller change in chance is not called a turning point
const DICE = STEPS.indexOf("shocks");

const need = (n: string) => NEED_SHORT[n] ?? n;
const low = (s: string) => s.toLowerCase();
const and = (xs: string[]) => xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1];
const tokens = (x: number) => `${num(x)} token${num(x) === 1 ? "" : "s"}`;
const sixth = (o: number) => `${o} in 6`;
/** To the nearest 5%: 300 games say no more than that. */
export const about = (p: number) => p < 0.025 ? "under 5%" : p > 0.975 ? "over 95%" : `about ${Math.round(p * 20) * 5}%`;

type Row = [number, string, string, number];
type Side = { name: string; text: string; bad?: boolean };
export type NeedNow = { id: string; name: string; odds: number; pool: number; landed: number | null; ready: number };
export type Frame = {
  year: number;
  kind: "open" | "moves" | "dice" | "money" | "stood" | "chose" | "happened" | "end";
  title: string;
  say: string[];
  needs?: NeedNow[];
  list?: Side[];
  standing?: { name: string; from: number; to: number; chance: number | null }[];
};

export function commentary(rules: Rules, b: Bundle, runs = CHANCE_RUNS, only?: string) {
  const teams = [...b.teams].sort((x, y) => x.ord - y.ord), name = (i: number) => teams[i].name;
  const ids = Object.keys(rules.needs), here = teams.map((t) => t.company);
  const cache = new Map<string, { w: World; ctx: RoundCtx }>();
  const at = (round: number, applied: number, reckoned = false) => {
    const k = `${round}.${applied}.${reckoned}`;
    if (!cache.has(k)) {
      const x = replay(rules, b, { round, applied, reckoned }, false);
      cache.set(k, { w: x.world!, ctx: x.ctx! });
    }
    return cache.get(k)!;
  };
  const start = (r: number) => at(r, 0).w, after = (r: number) => at(r, STEPS.length).w, end = at(3, STEPS.length, true).w;
  const results = end.results();

  // chance[i]: before 2029, after 2029, after 2033, and the result
  const chance = teams.map((_, i) => [0, 0, 0, results[i].ok ? 1 : 0]);
  for (const from of [1, 2, 3]) {
    for (const seed of seedsFor(b.room.seed + from, runs)) {
      replay(rules, b, { round: 3, applied: STEPS.length, reckoned: true }, false, { from, seed }).world!.results().forEach((x, i) => {
        if (x.ok) chance[i][from - 1] += 1 / runs;
      });
    }
  }
  // the round that changed a team's chance most, if any did
  const turn = (i: number) => {
    const d = [1, 2, 3].map((r) => ({ r, by: chance[i][r] - chance[i][r - 1] })).sort((x, y) => Math.abs(y.by) - Math.abs(x.by))[0];
    return Math.abs(d.by) >= TURN ? d : null;
  };

  const publicOdds = (w: World, n: string, r: number) => Math.max(0, Math.min(6, rules.needs[n].odds[r - 1] + (eventOddsMod(w.deck[r - 1])[n] ?? 0)));
  const realOdds = (w: World, n: string, r: number) => Math.max(0, Math.min(6, rules.needs[n].odds[r - 1] + (eventOddsMod(w.deck[r - 1])[n] ?? 0) + w.band[n]));
  const needsNow = (w: World, r: number): NeedNow[] => ids.map((n) => ({
    id: n, name: need(n), odds: publicOdds(w, n, r), pool: num(w.pool(n)),
    landed: w.landed[n] <= 3 ? YEARS[w.landed[n] - 1] : null,
    ready: w.teams.filter((t) => t.ready_at_landing[n] === "surge").length,
  }));
  const paid = (w: World, i: number, n: string, r: number) => num((w.teams[i].ledger as Row[]).filter(([k, , item]) => k === r && item.startsWith(`payout:${n}:`)).reduce((s, x) => s + x[3], 0));
  const lean = (w: World, n: string) => w.band[n] > 0 ? "early" : w.band[n] < 0 ? "late" : null;

  function game(): Frame[] {
    const out: Frame[] = [];
    for (const r of [1, 2, 3]) {
      const w0 = start(r), z = after(r), year = YEARS[r - 1], ev = eventText(rules, w0.deck[r - 1], here);
      const open = ids.filter((n) => !(n in w0.landed));

      // the round opens
      const say = [`${ev.title}. ${ev.text}`];
      if (r === 1) {
        const early = ids.filter((n) => lean(w0, n) === "early"), late = ids.filter((n) => lean(w0, n) === "late");
        if (early.length) say.push(`What nobody was told: ${and(early.map(need))} leaned early.`);
        if (late.length) say.push(`${early.length ? "" : "What nobody was told: "}${and(late.map(need))} leaned late.`);
        const same = ids.map((n) => ({ n, who: w0.teams.filter((t) => t.needs.includes(n)).map((t) => name(t.i)) })).filter((x) => x.who.length > 1);
        for (const x of same) say.push(`${and(x.who)} prepared for the same need: ${low(need(x.n))}.`);
      } else {
        const set = w0.teams.filter((t) => !t.failed && t.needs.some((n) => open.includes(n)) && w0.complete(t, r)).map((t) => name(t.i));
        say.push(set.length ? `${and(set)} had everything in place as the round opened.` : "No team had everything in place as the round opened.");
      }
      out.push({ year, kind: "open", title: r === 1 ? "2029: the race begins" : `${year} opens`, say, needs: needsNow(w0, r) });

      // the moves
      const recaps = teams.map((_, i) => teamRecap(rules, b, i, r)), before = at(r, DICE).w;
      const seen = wallMoves(rules, teams, w0, before, r);
      const failed = recaps.reduce((s, c) => s + c.actions.filter((a) => !a.ok).length, 0), sent = recaps.reduce((s, c) => s + c.actions.length, 0);
      out.push({
        year, kind: "moves", title: `${year}: what the teams chose`,
        say: [
          seen.length ? `What the room saw: ${seen.join(". ")}.` : "The room saw no public move.",
          !sent ? "No team sent an action." : failed ? `${failed} of the ${sent} actions did not work.` : `All ${sent} actions worked.`,
        ],
        list: recaps.map((c, i) => ({ name: name(i), text: c.actions.map((a) => a.label + (a.ok ? "" : " (did not work)")).join(", ") || "Nothing sent" })),
      });

      // the dice
      const { w: d, ctx } = at(r, DICE + 1), lines: string[] = [], list: Side[] = [];
      const landed = open.filter((n) => d.landed[n] === r);
      lines.push(landed.length ? `${and(landed.map(need))} landed.` : "Nothing landed.");
      for (const n of open) {
        const { odds, die } = ctx.dice[n], hit = landed.includes(n);
        const wall = publicOdds(d, n, r), gap = odds !== wall ? ` The wall said ${sixth(wall)}.` : "";
        list.push({ name: need(n), text: odds === 0 ? `Could not land this round.${gap}` : `Real odds ${sixth(odds)}, rolled ${die}: ${hit ? "landed" : "not yet"}.${gap}` });
        if (hit && odds <= 1) lines.push(`${need(n)} came against the odds: only ${sixth(odds)}.`);
        if (!hit && odds >= 4) lines.push(`${need(n)} did not come, although the real odds were ${sixth(odds)}.`);
        if (!hit && odds > 0 && die === odds + 1) lines.push(`${need(n)} missed by one.`);
      }
      for (const n of landed) {
        const got = teams.map((_, i) => i).filter((i) => paid(d, i, n, r) > 0);
        const missed = d.teams.filter((t) => !t.failed && t.needs.includes(n) && !got.includes(t.i)).map((t) => name(t.i));
        const all = got.length ? `${need(n)} paid ${and(got.map((i) => `${name(i)} ${tokens(paid(d, i, n, r))}`))}.` : `Nobody was paid for ${low(need(n))}.`;
        lines.push(all + (missed.length ? ` ${and(missed)} served it and ${missed.length > 1 ? "were" : "was"} not ready.` : ""));
      }
      for (const n of ids.filter((n) => d.landed[n] === r - 1)) {
        const got = teams.map((_, i) => i).filter((i) => paid(d, i, n, r) > 0);
        if (got.length) lines.push(`Late, for ${low(need(n))}: ${and(got.map((i) => `${name(i)} ${tokens(paid(d, i, n, r))}`))}.`);
      }
      out.push({ year, kind: "dice", title: `${year}: the dice`, say: lines, needs: needsNow(d, r), list });

      // the money, and what the round did to each team's chances
      const row = z.teams.map((t, i) => ({ name: name(i), from: num(w0.teams[i].tokens), to: num(t.tokens), chance: chance[i][r], i }));
      const top = Math.max(...row.map((x) => x.to)), lead = row.filter((x) => x.to === top).map((x) => x.name);
      const money = [`${and(lead)} held the most tokens at the end of ${year}: ${num(top)}.`];
      const out3 = z.teams.filter((t) => t.failed && !w0.teams[t.i].failed).map((t) => name(t.i));
      if (out3.length) money.push(`${and(out3)} went bankrupt.`);
      const controlled = z.teams.filter((t) => t.vc === "control" && w0.teams[t.i].vc !== "control").map((t) => name(t.i));
      if (controlled.length) money.push(`Investors took control of ${and(controlled)}: no plant by 2033.`);
      if (r < 3) {
        const big = row.map((x) => ({ ...x, by: chance[x.i][r] - chance[x.i][r - 1] })).sort((x, y) => Math.abs(y.by) - Math.abs(x.by))[0];
        if (Math.abs(big.by) >= TURN) money.push(`${year} changed most for ${big.name}: its chance of success went from ${about(chance[big.i][r - 1])} to ${about(chance[big.i][r])}. ${since(big.i, r, false)}`.trim());
      }
      out.push({
        year, kind: "money", title: `${year}: where that left them`, say: money,
        standing: row.map(({ i: _, ...x }) => ({ ...x, chance: r < 3 ? x.chance : null })).sort((x, y) => y.to - x.to),
      });
    }

    const f = wallFinal(rules, end, teams.map((t) => t.name)), hit = ids.filter((n) => end.landed[n] <= 3), k = hit.filter((n) => end.teams.some((t) => t.ready_at_landing[n] === "surge"));
    const say = [
      f.won === 0 ? "No team succeeded." : f.won === teams.length ? "Every team succeeded." : `${f.won} of ${teams.length} teams succeeded: ${and(f.results.filter((x) => x.ok).map((x) => x.name))}.`,
      hit.length ? `${hit.length} of ${ids.length} needs had landed by 2037. ${k.length ? `A team was ready for ${k.length === hit.length ? (hit.length === 1 ? "it" : "each of them") : `${k.length} of them`}` : "Nobody was ready"} when ${k.length === 1 || hit.length === 1 ? "it" : "they"} came.` : "No need had landed by 2037.",
    ];
    const t = teams.map((_, i) => ({ i, d: turn(i) })).filter((x) => x.d).sort((x, y) => Math.abs(y.d!.by) - Math.abs(x.d!.by))[0];
    if (t) say.push(`The turning point of the game: ${YEARS[t.d!.r - 1]}, for ${name(t.i)}. ${turnSays(t.i, t.d!, false)}`);
    out.push({ year: 2040, kind: "end", title: "2040: the reckoning", say, needs: needsNow(end, 3), list: f.results.map((x) => ({ name: x.name, text: `${x.ok ? "Succeeded" : "Did not succeed"}, value ${num(x.value)}` })) });
    return out;
  }

  function turnSays(i: number, d: { r: number; by: number }, you: boolean): string {
    const was = about(chance[i][d.r - 1]), whose = you ? "Your" : "Its";
    return d.r === 3 ? `${whose} chance was ${was} before the last round, and ${you ? "you" : "it"} ${results[i].ok ? "succeeded" : "did not succeed"}.` : `${whose} chance of success went from ${was} to ${about(chance[i][d.r])}. ${since(i, d.r, you)}`.trim();
  }

  // what became of the team's needs in that round: stated beside the change in chance, not as its proven cause
  function since(i: number, r: number, you: boolean): string {
    const w0 = start(r), z = after(r), it = you ? "you" : "it", open = w0.teams[i].needs.filter((n) => !(n in w0.landed));
    const came = open.filter((n) => z.landed[n] === r), got = came.filter((n) => paid(z, i, n, r) > 0);
    if (got.length) return `${and(got.map(need))} landed and paid ${it}.`;
    if (came.length) return `${and(came.map(need))} landed, and ${it} ${you ? "were" : "was"} not ready.`;
    if (!open.length) return "";
    const early = chance[i][r] > chance[i][r - 1] && !z.complete(z.teams[i], r);
    return `${and(open.map(need))} did not land${early ? ` before ${you ? "you were" : "the team was"} ready` : ""}.`;
  }

  function team(i: number) {
    const me = teams[i], story = storyOf(rules, b, end, i), frames: Frame[] = [];
    for (const r of [1, 2, 3]) {
      const w0 = start(r), t0 = w0.teams[i], z = after(r).teams[i], x = story.rounds[r - 1], year = YEARS[r - 1];
      const needs = t0.needs, waiting = needs.filter((n) => !(n in w0.landed));
      const { w: d, ctx } = at(r, DICE + 1), c = teamRecap(rules, b, i, r);

      // where the team stood
      const lack = req(t0).filter((k) => !w0.has(t0, k, r)).map((k) => low(COMP_NAMES[k])), stood: string[] = [];
      stood.push(`You had ${tokens(t0.tokens)}. ${lack.length ? `Still missing: ${and(lack)}.` : "You had every complement in place."}`);
      for (const n of waiting) {
        const wall = publicOdds(w0, n, r), real = realOdds(w0, n, r);
        stood.push(`${need(n)}: the wall said ${sixth(wall)}${real === wall ? ", and that was true" : `. The real odds were ${sixth(real)}, because it leaned ${lean(w0, n)}`}.`);
      }
      for (const n of needs.filter((n) => n in w0.landed)) stood.push(`${need(n)} had already landed in ${YEARS[w0.landed[n] - 1]}.`);
      if (!me.bot && waiting.length === needs.length && needs.length) {
        const informed = Math.round(informedOdds(rules, w0, needs, r) * 100);
        stood.push(x.believed === null ? "You sent no team estimate." : `You said ${x.believed}% for ${low(and(needs.map(need)).replace(" and ", " or "))} by 2037. Knowing the lean, it was ${informed}%.`);
      }
      frames.push({ year, kind: "stood", title: `${year}: where you stood`, say: stood });

      // what it chose
      const worked = c.actions.filter((a) => a.ok).length;
      frames.push({
        year, kind: "chose", title: `${year}: what you chose`,
        say: [
          ...(me.bot ? ["A bot played this table."] : []), // never which seat led: that points to a person
          !c.actions.length ? "No action was sent." : worked === c.actions.length ? (worked === 1 ? "Your action worked." : worked === 2 ? "Both of your actions worked." : `All ${worked} of your actions worked.`) : `${worked} of your ${c.actions.length} actions worked.`,
        ],
        list: c.actions.map((a) => ({ name: a.label, text: a.text + (a.tokens ? ` ${a.tokens < 0 ? "Cost" : "Brought"} ${tokens(Math.abs(a.tokens))}.` : ""), ...(a.ok ? {} : { bad: true }) })),
      });

      // what happened
      const said = [...x.happened];
      for (const n of waiting) {
        const { odds, die } = ctx.dice[n];
        if (d.landed[n] === r && odds <= 1) said.push(`It came against the odds: only ${sixth(odds)}.`);
        if (d.landed[n] !== r && odds > 0 && die === odds + 1) said.push(`${need(n)} missed by one: it needed ${odds === 1 ? "a 1" : `${odds} or less`} and rolled ${die}.`);
      }
      if (t0.failed) said.push("Your company was already out of the game.");
      else if (z.failed) said.push("Your company went bankrupt this round.");
      if (z.vc === "control" && t0.vc !== "control") said.push("Your investors took control: you had no plant by 2033.");
      const p0 = chance[i][r - 1], p1 = chance[i][r];
      if (r < 3 && Math.abs(p1 - p0) >= TURN) said.push(`This round changed your game: your chance of success went from ${about(p0)} to ${about(p1)}.`);
      else if (r < 3) said.push(`Your chance of success ${Math.abs(p1 - p0) < 0.05 ? `stayed ${/^a/.test(about(p1)) ? "at " : ""}${about(p1)}` : `moved from ${about(p0)} to ${about(p1)}`}.`);
      frames.push({
        year, kind: "happened", title: `${year}: what happened`, say: said,
        list: [
          { name: "Started with", text: tokens(c.start) },
          { name: "Your actions", text: signed(c.actions.reduce((s, a) => s + a.tokens, 0)) },
          ...c.other.map((o) => ({ name: o.label, text: signed(o.tokens) })),
          { name: "Ended with", text: tokens(c.end) },
        ],
      });
    }
    const f = story.final, d = turn(i);
    frames.push({
      year: 2040, kind: "end", title: f.ok ? "2040: you succeeded" : "2040: you did not succeed",
      say: [f.toYou, d ? `Your turning point was ${YEARS[d.r - 1]}. ${turnSays(i, d, true)}` : "No single round changed your chances much.", f.means],
      list: [...f.lines.map((l) => ({ name: l.label, text: signed(l.tokens) })), { name: "What you started with", text: signed(-f.start) }, { name: "Value created", text: tokens(f.value) }],
    });
    return {
      id: me.id, name: me.name, bot: me.bot ?? null, company: COMPANY_NAMES[me.company] ?? me.company,
      pathway: rules.pathways[me.path!]?.name ?? "", stance: STANCE_NAMES[me.stance!] ?? "",
      chance: chance[i].map(num), frames,
    };
  }

  return {
    room: { id: b.room.id, name: b.room.name },
    runs,
    game: only === undefined ? game() : null,
    teams: teams.map((_, i) => i).filter((i) => only === undefined || teams[i].id === only).map(team),
  };
}

const signed = (x: number) => `${num(x) < 0 ? "−" : "+"}${Math.abs(num(x))}`;
