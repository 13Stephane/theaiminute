# The Prepared Plant · honest gate

Reference engine, rules in `reference/rules.py`. 286 s, full run. Every contrast holds the seed, the rival teams and the other genes equal.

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
| heuristic | 33.6% |
| random legal | 3.7% |

Success gap: +29.9 pp [+29.2 pp, +30.6 pp]. Value gap: +6.40 [+6.29, +6.52] tokens. n = 20000 paired games.

## G2 · Information is worth an action · PASS

Same genes, Test on beats Test off.

| Play | Success |
|---|---|
| test on | 37.3% |
| test off | 30.2% |

Success gap: +7.1 pp [+6.5 pp, +7.7 pp]. Value gap: +1.41 [+1.32, +1.50] tokens. n = 20000 paired games.

## G3 · Ready on signal beats hoarding · PASS

Keep capacity earning, test, warm it when the band says the need is near.

| Play | Success | Informed minus this | Value gap |
|---|---|---|---|
| informed | 38.4% | | |
| hoard | 25.9% | +12.4 pp [+11.7 pp, +13.1 pp] | +3.27 [+3.17, +3.37] |
| dayjob | 36.3% | +2.0 pp [+1.5 pp, +2.6 pp] | +0.43 [+0.35, +0.51] |
| warm | 31.0% | +7.4 pp [+6.8 pp, +8.0 pp] | +1.14 [+1.05, +1.22] |

n = 20000 paired games per row.

## G4 · Learn, then commit · PASS

Test first and let the band set timing and readiness, against committing to a warm plant blind, early or late.

| Play | Success | Informed minus this | Value gap |
|---|---|---|---|
| informed | 38.4% | | |
| blind early | 33.0% | +5.4 pp [+4.7 pp, +6.1 pp] | +0.96 [+0.87, +1.05] |
| blind late | 32.3% | +6.1 pp [+5.4 pp, +6.7 pp] | +0.68 [+0.59, +0.76] |

n = 20000 paired games per row.

## G5 · Making a market is a public good · PASS

A team that makes the market lifts the other teams' value; its own return is the free-rider question.

| Play | Success |
|---|---|
| maker, market on | 40.4% |
| maker, market off | 30.6% |

Success gap: +9.8 pp [+9.3 pp, +10.3 pp]. others' mean value gap: +0.05 [+0.04, +0.05] tokens. n = 20000 paired games.

## G6 · No one recipe wins every seat · PASS

No archetype beats the field in every company; the idle hoarder beats it in none.

| Company | field | Always ally | Idle hoarder | Milker | Plan and execute | Pre-empter |
|---|---|---|---|---|---|---|
| Halvoy | 45.1% | 48.5% | 11.4% | 30.6% | 50.0% | 63.8% |
| Kaldvik | 18.6% | 0.0% | 6.8% | 14.8% | 16.8% | 23.2% |
| Aldersund | 35.6% | 39.4% | 20.4% | 20.3% | 54.8% | 43.5% |
| Fjordmark | 39.1% | 12.7% | 6.5% | 11.7% | 16.9% | 30.4% |
| Nodula | 32.3% | 66.6% | 13.6% | n/a | 62.7% | 28.6% |
| Grundstof | 25.2% | 75.7% | 15.4% | n/a | 1.2% | 35.7% |
| Methanor | 33.9% | 60.5% | 10.0% | n/a | 47.0% | 28.5% |
| Switchyard | 23.1% | 8.2% | 5.0% | n/a | 60.6% | 28.8% |

Above the field in every company: none. Idle hoarder above the field in: none. n = 4000 per cell.

## G7 · Every company can be played well · FAIL

The best play found for each company gives it a fair chance; no company is a gift or a trap.

| Company | Field | Best found | Best genes (stance, path, S/A/C modes, test, warm, scale state) |
|---|---|---|---|
| Halvoy | 45.0% | 92.1% | VCH, P3, build/ally/ally, test True, warm False, dayjob |
| Kaldvik | 17.1% | 59.1% | VCH, P7, build/ally/build, test True, warm False, idle |
| Aldersund | 35.4% | 92.9% | VCH, P4, build/build/build, test False, warm False, dayjob |
| Fjordmark | 39.6% | 82.2% | IP, P2, rent/ally/rent, test False, warm False, idle |
| Nodula | 31.6% | 86.0% | VCH, P3, build/ally/build, test False, warm False, dayjob |
| Grundstof | 25.2% | 84.2% | IP, P9, ally/build/ally, test False, warm False, dayjob |
| Methanor | 33.6% | 86.2% | VCH, P1, build/ally/build, test False, warm False, dayjob |
| Switchyard | 23.2% | 80.5% | VCH, P9, build/build/ally, test True, warm True, dayjob |

## G8 · Luck leaves the debrief something to say · FAIL

Decision quality and outcome disagree often enough to discuss, not so often that play feels pointless.

| Quadrant | Share of teams |
|---|---|
| earned (odds high, won) | 16.0% |
| unlucky (high, lost) | 6.9% |
| lucky (low, won) | 15.7% |
| expected (low, lost) | 61.5% |

Lucky plus unlucky: 22.6%. Odds before the dice, min / median / max: 0.00 / 0.26 / 1.00. n = 2000 teams.

