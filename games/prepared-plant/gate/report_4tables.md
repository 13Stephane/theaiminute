# The Prepared Plant · honest gate

Reference engine, rules in `reference/rules.py`. 675 s, full run. Every contrast holds the seed, the rival teams and the other genes equal.

The claims are inferred from the engine's mechanics and the Halvoy memos; the repo holds no design brief that states them. Confirm or rewrite each before trusting the gate.

Tables: 4. Rules in force: `band=2`, `late_share=0.35`, `carry_idle=2`, `carry_warm=1`, `ready_cost=1`, `success_T=1`.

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
| heuristic | 34.1% |
| random legal | 3.8% |

Success gap: +30.3 pp [+29.6 pp, +31.0 pp]. Value gap: +6.33 [+6.22, +6.45] tokens. n = 20000 paired games.

## G2 · Information is worth an action · PASS

Same genes, Test on beats Test off.

| Play | Success |
|---|---|
| test on | 38.6% |
| test off | 29.7% |

Success gap: +8.9 pp [+8.3 pp, +9.5 pp]. Value gap: +1.42 [+1.34, +1.51] tokens. n = 20000 paired games.

## G3 · Ready on signal beats hoarding · PASS

Keep capacity earning, test, warm it when the band says the need is near.

| Play | Success | Informed minus this | Value gap |
|---|---|---|---|
| informed | 39.6% | | |
| hoard | 26.0% | +13.6 pp [+12.9 pp, +14.3 pp] | +3.25 [+3.15, +3.35] |
| dayjob | 35.7% | +3.9 pp [+3.3 pp, +4.5 pp] | +0.51 [+0.44, +0.59] |
| warm | 30.7% | +8.9 pp [+8.3 pp, +9.5 pp] | +1.14 [+1.06, +1.22] |

n = 20000 paired games per row.

## G4 · Learn, then commit · PASS

Test first and let the band set timing and readiness, against committing to a warm plant blind, early or late.

| Play | Success | Informed minus this | Value gap |
|---|---|---|---|
| informed | 39.6% | | |
| blind early | 33.9% | +5.7 pp [+5.0 pp, +6.4 pp] | +0.92 [+0.83, +1.01] |
| blind late | 30.3% | +9.3 pp [+8.7 pp, +10.0 pp] | +0.89 [+0.81, +0.98] |

n = 20000 paired games per row.

## G5 · Making a market is a public good · PASS

A team that makes the market lifts the other teams' value; its own return is the free-rider question.

| Play | Success |
|---|---|
| maker, market on | 40.5% |
| maker, market off | 31.2% |

Success gap: +9.2 pp [+8.7 pp, +9.7 pp]. others' mean value gap: +0.05 [+0.04, +0.06] tokens. n = 20000 paired games.

## G6 · No one recipe wins every seat · PASS

No archetype beats the field in every company; the idle hoarder beats it in none.

| Company | field | Always ally | Idle hoarder | Milker | Plan and execute | Pre-empter |
|---|---|---|---|---|---|---|
| Halvoy | 43.5% | 49.4% | 11.6% | 31.4% | 50.4% | 50.7% |
| Kaldvik | 26.6% | 0.0% | 14.0% | 19.1% | 27.7% | 37.4% |
| Aldersund | 33.7% | 39.9% | 20.8% | 20.7% | 55.5% | 24.5% |
| Fjordmark | 37.9% | 13.0% | 6.9% | 12.5% | 17.2% | 26.4% |
| Nodula | 29.6% | 67.0% | 13.6% | n/a | 63.4% | 20.2% |
| Grundstof | 23.3% | 75.8% | 15.9% | n/a | 1.2% | 21.8% |
| Methanor | 31.4% | 60.7% | 10.8% | n/a | 47.6% | 20.5% |
| Switchyard | 20.3% | 8.4% | 5.2% | n/a | 61.4% | 21.2% |

Above the field in every company: none. Idle hoarder above the field in: none. n = 4000 per cell.

## G7 · Every company can be played well · FAIL

The best play found for each company gives it a fair chance; no company is a gift or a trap.

| Company | Field | Best found | Best genes (stance, path, S/A/C modes, test, warm, scale state) |
|---|---|---|---|
| Halvoy | 43.1% | 92.4% | VCH, P3, build/ally/ally, test True, warm False, dayjob |
| Kaldvik | 25.6% | 58.6% | DIS, P7, build/build/build, test True, warm False, idle |
| Aldersund | 33.7% | 93.2% | VCH, P4, build/build/build, test False, warm False, dayjob |
| Fjordmark | 38.2% | 81.5% | ARC, P1, build/build/build, test False, warm False, dayjob |
| Nodula | 29.3% | 86.1% | VCH, P3, build/ally/build, test False, warm False, dayjob |
| Grundstof | 23.9% | 84.2% | IP, P9, ally/build/ally, test False, warm False, dayjob |
| Methanor | 31.8% | 87.0% | VCH, P1, build/ally/build, test False, warm False, dayjob |
| Switchyard | 20.4% | 80.8% | VCH, P9, build/build/ally, test True, warm True, dayjob |

## G8 · Luck leaves the debrief something to say · FAIL

Decision quality and outcome disagree often enough to discuss, not so often that play feels pointless.

| Quadrant | Share of teams |
|---|---|
| earned (odds high, won) | 14.4% |
| unlucky (high, lost) | 7.0% |
| lucky (low, won) | 16.1% |
| expected (low, lost) | 62.4% |

Lucky plus unlucky: 23.1%. Odds before the dice, min / median / max: 0.00 / 0.23 / 1.00. n = 2000 teams.

