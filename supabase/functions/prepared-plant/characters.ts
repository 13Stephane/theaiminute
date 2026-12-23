// The Prepared Plant: the four characters a bot table can play. A character is
// a gene set (characters.json, one per company), a name, and one line a round.
//
// The line is chosen by code, from templates, and only from publicMoves: what
// the wall already names this team for. It is never given a pathway, stance,
// hidden lean, memo, test or scout result, so it cannot repeat one. What the
// wall counts without a name (a market started, a contract won) is left out
// too. Names say nothing about how a character plays: the wall's data carries them.

import type { World } from "./engine.ts";

export const CHARACTERS = ["vera", "magnus", "sofia", "otto"] as const;
export type Character = typeof CHARACTERS[number];
export const CHARACTER_NAMES: Record<Character, string> = { vera: "Vera Lind", magnus: "Magnus Holt", sofia: "Sofia Reyes", otto: "Otto Brink" };
export const isCharacter = (x: unknown): x is Character => (CHARACTERS as readonly unknown[]).includes(x);

// In the order a line prefers them.
export const KINDS = ["ally", "market", "pivot", "us", "abroad", "lost", "plant", "approval", "raise", "retire", "none"] as const;
export type Move = { kind: typeof KINDS[number]; who?: string };

// What the wall names team i for, between the start and the end of a round:
// the same comparisons as wallMoves in game.ts, for one team.
export function publicMoves(a: World, b: World, i: number, r: number, teamName: (j: number) => string, needName: (n: string) => string): Move[] {
  const x = a.teams[i], y = b.teams[i], out: Move[] = [], pivots = y.pivoted && !x.pivoted;
  if (y.ally !== null && y.ally !== x.ally) out.push({ kind: "ally", who: teamName(y.ally) });
  for (const n of b.created) {
    if (a.created.includes(n)) continue;
    const maker = b.teams.find((t) => t.log[r - 1].includes("MarketMade") && t.log[r - 1].includes(`Market(${n})`));
    if (maker?.i === i) out.push({ kind: "market", who: needName(n) });
  }
  if (pivots) out.push({ kind: "pivot" });
  if (x.s_loc === "eu" && y.s_loc === "us") out.push({ kind: "us" });
  if (x.s_loc === null && y.s_loc === "foreign") out.push({ kind: "abroad" });
  if (x.s_loc === "foreign" && y.s_loc === null) out.push({ kind: "lost" });
  if (x.s_loc === null && y.s_loc === "eu") out.push({ kind: "plant" });
  if (!pivots && x.comp.A !== "own" && y.comp.A === "own") out.push({ kind: "approval" });
  if (y.raises.length > x.raises.length) out.push({ kind: "raise" });
  if (y.legacy < x.legacy) out.push({ kind: "retire" });
  return out;
}

// What can happen more than once has a line for each round, so nobody repeats themselves.
// No line may say again, more or still: it is picked by the round, not by what came before.
export const LINES: Record<Character, Record<Move["kind"], string | string[]>> = {
  vera: {
    ally: "We have allied with {who}. I read the agreement twice.", market: "We made the {who} market. It took some patience.",
    pivot: "We pivoted. I would rather say so plainly.", us: "Our plant has moved to the US.", abroad: "We took a plant abroad.",
    lost: "We lost our plant abroad.", plant: "We built a plant. You can all see it now.", approval: "We filed for approval. The papers are in order.",
    raise: ["We raised money. Every token is written down.", "Money came in. The ledger is up to date.", "We raised money. I have the receipts."],
    retire: ["We closed a legacy unit. It had its time.", "A legacy unit is closed. The file is closed too.", "We closed a legacy unit, by the book."],
    none: ["The wall has nothing new under our name.", "No news from us on the wall. I checked.", "The wall does not mention us. That is accurate."],
  },
  magnus: {
    ally: "We allied with {who}. Good company to keep.", market: "We made the {who} market. Somebody had to.",
    pivot: "We pivoted. On we go.", us: "We moved our plant to the US.", abroad: "We took a plant abroad.",
    lost: "Our plant abroad is gone.", plant: "Our plant is up. Come and have a look.", approval: "We filed for approval. Done.",
    raise: ["We raised money. Next.", "Money raised. Good.", "We raised money. That was quick."],
    retire: ["We closed a legacy unit. No speeches.", "A legacy unit is gone. On we go.", "We closed a legacy unit. Mind the dust."],
    none: ["Nothing on the wall from us.", "The wall skipped us. Fine.", "No headline from us."],
  },
  sofia: {
    ally: "{who} and we are allies now. Say hello to both of us.", market: "We made the {who} market. You are welcome.",
    pivot: "We pivoted. Ask me about it at the break.", us: "Our plant went to the US.", abroad: "We took a plant abroad.",
    lost: "We lost our plant abroad. It stings.", plant: "We built a plant. Visitors welcome.", approval: "We filed for approval.",
    raise: ["We raised money. Thank you to those who gave it.", "Somebody put money in. Welcome.", "We raised money. I will write the thank-you notes."],
    retire: ["We closed a legacy unit, with thanks to its people.", "A legacy unit is closed. We said a proper goodbye.", "We closed a legacy unit. There was cake."],
    none: ["The wall is quiet about us.", "No news of us on the wall. How are all of you?", "The wall left us out. Come and say hello anyway."],
  },
  otto: {
    ally: "We allied with {who}. We shook hands on it.", market: "We made the {who} market.",
    pivot: "We pivoted. It happens.", us: "Our plant is in the US now.", abroad: "We took a plant abroad.",
    lost: "The plant abroad is lost. Pity.", plant: "We built a plant. There it stands.", approval: "We filed for approval. The stamp was extra.",
    raise: ["We raised money. I counted it.", "Money raised. I counted it twice.", "We raised money. It is in the drawer."],
    retire: ["We closed a legacy unit. Lights off.", "A legacy unit is closed. I kept the chairs.", "We closed a legacy unit. Somebody take the sign down."],
    none: ["You will not find us on the wall.", "Looking for us on the wall? Look elsewhere.", "The wall has no line for us. Lines are free, too."],
  },
};

export function lineFor(who: Character, moves: Move[], r: number): string {
  const m = KINDS.map((k) => moves.find((x) => x.kind === k)).find((x) => x) ?? { kind: "none" as const };
  const x = LINES[who][m.kind];
  return (typeof x === "string" ? x : x[(r - 1) % x.length]).replace("{who}", () => m.who ?? "");
}
