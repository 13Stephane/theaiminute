# The Prepared Plant · honest gate

Reference engine, rules in `reference/rules.py`. 764 s, full run. Every contrast holds the seed, the rival teams and the other genes equal.

The claims are inferred from the engine's mechanics and the Halvoy memos; the repo holds no design brief that states them. Confirm or rewrite each before trusting the gate.

Tables: 6. Rules in force: `band=2`, `late_share=0.35`, `carry_idle=2`, `carry_warm=1`, `ready_cost=1`, `success_T=1`.

| Gate | Claim | Rule | Result |
|---|---|---|---|
| G1 | Thinking beats chance | gap > 0, interval excludes zero | PASS |
| G2 | Information is worth an action | gap > 0, interval excludes zero | PASS |
| G3 | Ready on signal beats hoarding | informed beats hoard and dayjob, intervals exclude zero | PASS |
| G4 | Learn, then commit | informed beats blind early and blind late, intervals exclude zero | PASS |
| G5 | Making a market is a public good | others' mean value rises, interval excludes zero | PASS |
| G6 | No one recipe wins every seat | no archetype above the field everywhere; hoarder above the field nowhere | PASS |
| G7 | Every company can be played well | best between 35% and 90%; field between 15% and 60%, for every company | **FAIL** |
| G8 | Luck leaves the debrief something to say | each quadrant >= 8%; lucky + unlucky between 15% and 45% | **FAIL** |

## G1 · Thinking beats chance · PASS

A heuristic player succeeds more often than a random legal player in the same seat.

| Play | Success |
|---|---|
| heuristic | 31.6% |
| random legal | 3.6% |

Success gap: +28.0 pp [+27.4 pp, +28.7 pp]. Value gap: +6.11 [+6.00, +6.22] tokens. n = 20000 paired games.

## G2 · Information is worth an action · PASS

Same genes, Test on beats Test off.

| Play | Success |
|---|---|
| test on | 35.4% |
| test off | 27.8% |

Success gap: +7.5 pp [+6.9 pp, +8.2 pp]. Value gap: +1.35 [+1.27, +1.44] tokens. n = 20000 paired games.

## G3 · Ready on signal beats hoarding · PASS

Keep capacity earning, test, warm it when the band says the need is near.

| Play | Success | Informed minus this | Value gap |
|---|---|---|---|
| informed | 36.1% | | |
| hoard | 23.9% | +12.2 pp [+11.5 pp, +12.9 pp] | +3.26 [+3.16, +3.36] |
| dayjob | 32.8% | +3.3 pp [+2.7 pp, +3.9 pp] | +0.34 [+0.26, +0.42] |
| warm | 28.8% | +7.3 pp [+6.7 pp, +7.9 pp] | +1.05 [+0.96, +1.13] |

n = 20000 paired games per row.

## G4 · Learn, then commit · PASS

Test first and let the band set timing and readiness, against committing to a warm plant blind, early or late.

| Play | Success | Informed minus this | Value gap |
|---|---|---|---|
| informed | 36.1% | | |
| blind early | 31.4% | +4.7 pp [+4.0 pp, +5.4 pp] | +0.89 [+0.80, +0.99] |
| blind late | 28.8% | +7.3 pp [+6.6 pp, +7.9 pp] | +0.58 [+0.49, +0.67] |

n = 20000 paired games per row.

## G5 · Making a market is a public good · PASS

A team that makes the market lifts the other teams' value; its own return is the free-rider question.

| Play | Success |
|---|---|
| maker, market on | 38.6% |
| maker, market off | 28.1% |

Success gap: +10.6 pp [+10.1 pp, +11.0 pp]. others' mean value gap: +0.05 [+0.03, +0.06] tokens. n = 20000 paired games.

## G6 · No one recipe wins every seat · PASS

No archetype beats the field in every company; the idle hoarder beats it in none.

| Company | field | Always ally | Idle hoarder | Milker | Plan and execute | Pre-empter |
|---|---|---|---|---|---|---|
| Halvoy | 37.5% | 36.0% | 9.7% | 25.1% | 42.0% | 53.8% |
| Kaldvik | 27.7% | 0.0% | 14.4% | 19.8% | 27.6% | 43.7% |
| Aldersund | 31.1% | 33.4% | 17.5% | 17.5% | 50.2% | 37.5% |
| Fjordmark | 32.7% | 5.9% | 4.2% | 8.0% | 10.6% | 18.2% |
| Nodula | 26.7% | 59.9% | 11.7% | n/a | 52.6% | 26.8% |
| Grundstof | 20.6% | 68.6% | 14.5% | n/a | 2.1% | 30.3% |
| Methanor | 27.8% | 50.7% | 7.4% | n/a | 33.5% | 23.8% |
| Switchyard | 20.3% | 6.4% | 3.5% | n/a | 46.5% | 23.5% |

Above the field in every company: none. Idle hoarder above the field in: none. n = 4000 per cell.

## G7 · Every company can be played well · FAIL

The best play found for each company gives it a fair chance; no company is a gift or a trap.

| Company | Field | Best found | Best genes (stance, path, S/A/C modes, test, warm, scale state) |
|---|---|---|---|
| Halvoy | 36.9% | 87.1% | VCH, P3, build/ally/ally, test True, warm False, dayjob |
| Kaldvik | 25.8% | 61.4% | VCH, P7, build/ally/rent, test True, warm True, dayjob |
| Aldersund | 30.7% | 90.3% | VCH, P4, build/build/build, test False, warm False, dayjob |
| Fjordmark | 33.5% | 79.0% | ARC, P1, build/build/build, test False, warm False, dayjob |
| Nodula | 26.4% | 76.8% | VCH, P3, build/ally/build, test False, warm False, dayjob |
| Grundstof | 20.2% | 82.4% | IP, P9, ally/build/ally, test False, warm False, dayjob |
| Methanor | 28.1% | 78.2% | VCH, P1, build/ally/build, test False, warm False, dayjob |
| Switchyard | 20.1% | 75.9% | VCH, P9, build/build/ally, test True, warm True, dayjob |

## G8 · Luck leaves the debrief something to say · FAIL

Decision quality and outcome disagree often enough to discuss, not so often that play feels pointless.

| Quadrant | Share of teams |
|---|---|
| earned (odds high, won) | 12.6% |
| unlucky (high, lost) | 6.9% |
| lucky (low, won) | 15.4% |
| expected (low, lost) | 65.2% |

Lucky plus unlucky: 22.3%. Odds before the dice, min / median / max: 0.00 / 0.23 / 0.99. n = 3000 teams.

## From v0.1 to v0.2

| Gate | v0.1 | v0.2 |
|---|---|---|
| G1 Thinking beats chance | PASS (35% vs 5%) | PASS (29% vs 3%) |
| G2 Information is worth an action | FAIL (test on 1.8 pp worse) | PASS (+6.0 pp) |
| G3 Ready on signal beats hoarding | FAIL (day job beat informed by 10.6 pp) | PASS (informed beats day job +1.4 pp, always warm +6.2, hoard +10.8) |
| G4 Learn, then commit | FAIL as first written (blind early vs late) | PASS (+4.4 pp over blind early, +5.1 over blind late) |
| G5 Market making | PASS, weak | PASS, weak (others +0.04 tokens) |
| G6 No one recipe wins every seat | PASS | PASS |
| G7 Every company can be played well | FAIL (four companies above 90%) | FAIL (Aldersund at 90.6%) |
| G8 Luck leaves the debrief something to say | PASS | FAIL (unlucky 6.2%, floor 8%) |

What changed, and why each change is in the game's own terms:

1. **A warm plant costs 1 a year** (`carry_warm`, new). Halvoy's ops memo already says the plant "can earn a day job or stay warm for our product, not both"; in v0.1 warm cost nothing after the first token, so it was idle without the bill.
2. **The hidden band is ±2, was ±1.** At ±1 knowing the band rarely changed the best move, so a test was worth little. The memos describe the band in words (early, late), so none changes.
3. **A need nobody was ready for pays 35% a round later, was 75%.** At 75% waiting was cheap and won.
4. **Pools are about 30% larger** (23, 29, 14, 12, 10, 16; were 18, 22, 11, 9, 8, 12), to hold success rates up after the cut.

What the search tried and dropped: a warm-up lead time ("cannot switch overnight"), a carrying cost on a board partner's warm plant, and a Day-1 pilot. None helped the lesson; each made the informed player worse or changed nothing. The search also corrected its own judge twice: the informed player first idled its plant on an early band, then warmed by a fixed round; it now warms only in a round when its need's known odds reach 2 in 6. A gate is only as good as the players it uses.

Still open: G7 is one company 0.6 points over a bound set by this gate's author; G8 needs more teams with high odds, which larger pools or a lower success threshold would give, at the cost of the information margin over the day job (1.4 pp, the thinnest number in the table). v0.1's full report is in git history.

## Nitrogen's odds, 23 December 2026

Nitrogen goes from 1, 2, 2 to 1, 2, 3 in 6. A late lean takes 2 off every round, so at 1, 2, 2 a late nitrogen could not land by 2037 unless an event added to its odds, and Halvoy and Nodula serve nothing else on the pathway they are offered.

| | 1, 2, 2 | 1, 2, 3 | 1, 3, 3 |
|---|---|---|---|
| ELPIS rooms where nitrogen cannot land by 2037 | 38.0% | 0.0% | 0.0% |
| Lands by 2037 | 49.0% | 58.9% | 66.0% |
| Lands by 2037 when it leans late | 3.9% | 20.7% | 33.9% |
| Four characters, all 24 seatings, lowest and highest | 40% to 73% | 40% to 74% | 35% to 70% |
| Test on minus test off, four tables | +7.1 pp | +7.1 pp | +7.5 pp |

6,000 ELPIS rooms of novice tables per column. No gate changes its result, at four tables or six. G7 and G8 fail as before, for the same companies and the same quadrant. The section "From v0.1 to v0.2" above keeps the numbers of its day.

## Rental lines in small rooms, 23 December 2026

With four tables or fewer the room has one plant line and one channel line to rent, not three and two. Larger rooms keep three and two, so nothing measured at six tables changes. In the ELPIS room nobody was ever refused a rental, so teams had one reason fewer to watch each other.

| Four ELPIS companies, pathways fixed, 4,000 rooms of novice tables | 3 plant, 2 channel | 1 and 1 |
|---|---|---|
| Rooms where a rental is refused | 0% | 31% |
| Success: Halvoy, Kaldvik, Nodula, Switchyard | 44, 18, 29, 30% | 42, 16, 27, 27% |

The cost falls on players who rent. Against three novice tables, Otto falls from 64% to 42% as Nodula and from 52% to 40% as Switchyard. With a different character at each table nothing changes, since only Otto rents. Outside the four ELPIS companies he falls below the 35% floor at one: Grundstof, 27%. The crowding limit stays at four crop-fed plants: at two, crowding came in 92% of rooms and took Nodula to 20%.

The full gate at four tables gives the same verdicts: G1 to G6 pass, G7 and G8 fail for the same reasons. Test is worth +7.7 pp (was +7.1). Kaldvik's field rate falls from 17.1% to 15.5%, close to G7's floor of 15%.

## Aviation, 24 December 2026

Aviation goes from 1, 2, 3 in 6 with a prize of 10 to 0, 3, 4 with a prize of 11. Kaldvik was hard for novices and fair for good players: it serves only aviation, which has the smallest prize and did not land by 2037 in 42% of rooms. A larger prize alone, a cheaper plant or a free approval helped good players most and pushed them past 75%.

| Four ELPIS companies, one line of each kind to rent | 1, 2, 3 and 10 | 0, 3, 4 and 10 | 0, 3, 4 and 11 |
|---|---|---|---|
| Kaldvik, novice | 17.3% | 23.2% | 25.8% |
| Kaldvik, four characters against novices | 44% to 64% | 40% to 67% | 42% to 67% |
| All 24 seatings, lowest and highest | 40% to 74% | 39% to 74% | 40% to 74% |
| Aviation does not land by 2037 | 42% | 28% | 28% |

The solid bot falls as Kaldvik, 56% to 47%, and the strong one rises, 71% to 85% (six tables). No gate changes its result, at four tables or six. Test is worth +8.9 pp at four tables, was +7.7. Only Kaldvik serves aviation, so the other companies move by a point at most.
