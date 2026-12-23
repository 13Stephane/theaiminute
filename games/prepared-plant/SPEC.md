# The Prepared Plant · build spec for Claude Code (v0.2)

A three-screen game app for the ELPIS course "Lead the Biorevolution" (DTU, 25–28 January 2027). Built on the same stack and pattern as Six Moves: a static page on theaiminute.blog, a Supabase Edge Function for the game server, Postgres for state, facilitator and team codes, admin-controlled spend. No LLM is needed to run a game; every effect is a number.

## 1. What is in this folder

| File | What it is |
| --- | --- |
| `SPEC.md` | This document |
| `PROMPT.md` | The prompt to paste into Claude Code |
| `reference/` | The Python reference engine (`engine.py`, `rules.py`, `policy.py`, `prng.py`) — the source of truth for every rule |
| `rules.json` | Every number in the game, exported from `rules.py`. The server reads it; nothing is hard-coded |
| `golden_games.json` | 40 seeded games, 30 with six teams and 10 with four: scripted actions + seed → expected tokens, landings, logs and results. The TypeScript engine must reproduce all 40 exactly |
| `canvas.md` | Link and notes for the three screen designs |

## 2. Screens

Designs: https://claude.ai/artifact/CAZ6ZrJbPjkg7huDLGbgZf (team screen, facilitator console, wall). Colours: cream #ECEBE3, ink #193C3F, gold #C6A553 (fills only, never text on cream); card families build #B5560F, learn #1E5AA8, deal #2E7340, steer #0E4A4F, pivot #8E1B3E. Fonts IBM Plex Sans and Serif.

**Team screen (phone, one per player).**
- Join with room code + team code; pick a seat (Technology, Operations, Market and policy, Finance; 3-player teams merge Finance into Market).
- Shows: company, pathway (sealed to other teams), stance, tokens, the four complements and plant state, private slips (Test, Scout). A Test slip gives the odds with the lean for each round left. A second tab, Company, shows the money: cash by round, what is owed and on what terms, cuts, and the gap to success.
- Shows the seat's private memo for the round. The memo disappears when the round locks.
- Before acting, each seat enters a private estimate: "chance our need lands by 2037" (0–100).
- Only the seat holder can table its cards. The lead (rotates each round) assembles three actions, sets targets (complement, bid amount, money source, plant state) and sends. Disabled cards show the reason.
- At lock: the lead enters the team estimate and ticks which memo facts the decision used; every seat answers three taps (said what I thought / was asked / agree).

**Facilitator console (laptop).** Room setup (teams, companies, seeds); sealed choices; submission status with countdown; resolution steps in the fixed order with "apply step", override and replay; shock odds including hidden bands; pools waiting; event of the round; flags for debrief moments (e.g. two teams opening the same market).

**Wall (projector, 1920×1080, large type).** Year, event, six needs (landed or not, public odds, pool, mandate holder), public moves, feedstock track, rental slots (three plant and two channel lines; one of each with four tables or fewer). Never shows hidden bands or sealed pathways.

## 3. Game flow

1. Day 1: each team draws a company (dealt by the facilitator) and seals pathway + stance on the team screen.
2. Day 2: three rounds, 12 minutes each: Plan (8 min) → Lock → Resolve (engine, step by step on the console) → Shocks → Upkeep → Slips out.
3. 2040 reckoning, then the debrief screens.

The resolution order, every cost and every payout are exactly those in `reference/engine.py`. Do not reinterpret the rules from this spec: port the engine.

## 4. Server

- Supabase Edge Function `prepared-plant`, Deno, TypeScript. Endpoints: `room/create`, `room/join`, `team/seal`, `round/estimate`, `round/submit`, `round/lock`, `console/step` (one step, or with `through` all of them up to the dice or to the end of the round), `console/override`, `console/roll`, `state` (role-filtered), `debrief`.
- Tables: rooms, teams, seats, rounds, submissions, estimates, memo_deals, decision_taps, events_log. Row-level security: a team reads only its own private fields; the wall reads only public fields; the facilitator reads all.
- Engine: a pure TypeScript port of `engine.py` using the `Mulberry32` RNG in `prng.py` (same method semantics: `random`, `randint`, `choice`, `shuffle` Fisher–Yates from the end, `sample` = shuffled copy's first k). One seed per room.
- State is the engine's state serialised after each step; every step is replayable from seed + submissions.

## 5. Memos

- Memo bank: one JSON file per company, each memo keyed by `{company, seat, round, variant}`; variant keys are `band_early|band_late`, `route_slow|route_normal`, `landed|not_landed`. Bracketed sentences have conditions (e.g. `rival_on_path`); slots `[EVENT LINE]` and `[CROP_PLANTS]` are filled from state.
- Halvøy Nitrogen's memos are drafted in the Claude doc "The Prepared Plant · Halvøy Nitrogen: dossier and memos". Build the dealing for Halvøy first; the other seven companies follow the same keys.

## 6. Debrief

All computed server-side from stored data, no LLM:
1. Decision quality vs outcome: replay each team's submitted actions 1,000 times with fresh seeds (other teams' actions fixed), giving the team's pre-dice odds. Plot all teams on a 2×2 (odds high/low × won/lost).
2. Calibration: seat estimates, team estimate and truth per team per round.
3. What reached the lead: memo facts ticked vs facts available; list the untouched ones.
4. Process by lead: the three taps per seat, by round (and therefore by lead).

Optional, later: an AI voice for the debrief summary and for the Day 4 mandate-holder Q&A, behind the existing spend limits.

## 7. Acceptance

- All 30 golden games pass (tokens to 1e-6, landings, logs, results).
- A full room of six phone clients plus console plus wall completes three rounds in under 40 minutes of play.
- A team never receives another team's sealed pathway, memo, slip or the hidden band.
- The console can replay any round from seed + submissions and gets the same state.
- Works offline-tolerant: if a phone drops, the lead can submit from any seat's device.
