# The Prepared Plant · honest gate

Reference engine, rules in `reference/rules.py`. 333 s, full run. Every contrast holds the seed, the rival teams and the other genes equal.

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
| heuristic | 31.8% |
| random legal | 3.5% |

Success gap: +28.2 pp [+27.6 pp, +28.9 pp]. Value gap: +6.12 [+6.01, +6.24] tokens. n = 20000 paired games.

## G2 · Information is worth an action · PASS

Same genes, Test on beats Test off.

| Play | Success |
|---|---|
| test on | 35.7% |
| test off | 28.1% |

Success gap: +7.7 pp [+7.1 pp, +8.3 pp]. Value gap: +1.45 [+1.37, +1.54] tokens. n = 20000 paired games.

## G3 · Ready on signal beats hoarding · PASS

Keep capacity earning, test, warm it when the band says the need is near.

| Play | Success | Informed minus this | Value gap |
|---|---|---|---|
| informed | 36.8% | | |
| hoard | 24.0% | +12.8 pp [+12.1 pp, +13.5 pp] | +3.32 [+3.22, +3.42] |
| dayjob | 34.3% | +2.5 pp [+2.0 pp, +3.0 pp] | +0.49 [+0.42, +0.57] |
| warm | 29.0% | +7.9 pp [+7.3 pp, +8.5 pp] | +1.18 [+1.10, +1.26] |

n = 20000 paired games per row.

## G4 · Learn, then commit · PASS

Test first and let the band set timing and readiness, against committing to a warm plant blind, early or late.

| Play | Success | Informed minus this | Value gap |
|---|---|---|---|
| informed | 36.8% | | |
| blind early | 31.1% | +5.7 pp [+5.0 pp, +6.4 pp] | +1.00 [+0.91, +1.09] |
| blind late | 29.2% | +7.6 pp [+7.0 pp, +8.3 pp] | +0.92 [+0.83, +1.00] |

n = 20000 paired games per row.

## G5 · Making a market is a public good · PASS

A team that makes the market lifts the other teams' value; its own return is the free-rider question.

| Play | Success |
|---|---|
| maker, market on | 38.1% |
| maker, market off | 28.9% |

Success gap: +9.2 pp [+8.7 pp, +9.7 pp]. others' mean value gap: +0.05 [+0.04, +0.06] tokens. n = 20000 paired games.

## G6 · No one recipe wins every seat · PASS

No archetype beats the field in every company; the idle hoarder beats it in none.

| Company | field | Always ally | Idle hoarder | Milker | Plan and execute | Pre-empter |
|---|---|---|---|---|---|---|
| Halvoy | 43.5% | 49.4% | 11.6% | 31.2% | 50.4% | 50.7% |
| Kaldvik | 16.9% | 0.0% | 6.8% | 14.6% | 16.7% | 17.6% |
| Aldersund | 33.9% | 40.0% | 21.1% | 21.0% | 55.5% | 24.7% |
| Fjordmark | 38.1% | 13.0% | 6.9% | 12.5% | 17.1% | 26.5% |
| Nodula | 29.6% | 66.9% | 13.8% | n/a | 63.4% | 20.1% |
| Grundstof | 23.1% | 75.8% | 15.8% | n/a | 1.2% | 21.6% |
| Methanor | 31.4% | 60.8% | 10.7% | n/a | 47.8% | 20.3% |
| Switchyard | 20.7% | 8.3% | 5.2% | n/a | 61.3% | 21.6% |

Above the field in every company: none. Idle hoarder above the field in: none. n = 4000 per cell.

## G7 · Every company can be played well · FAIL

The best play found for each company gives it a fair chance; no company is a gift or a trap.

| Company | Field | Best found | Best genes (stance, path, S/A/C modes, test, warm, scale state) |
|---|---|---|---|
| Halvoy | 43.2% | 92.4% | VCH, P3, build/ally/ally, test True, warm False, dayjob |
| Kaldvik | 15.5% | 59.1% | VCH, P7, build/ally/build, test True, warm False, idle |
| Aldersund | 34.0% | 93.2% | VCH, P4, build/build/build, test False, warm False, dayjob |
| Fjordmark | 38.4% | 81.5% | ARC, P1, build/build/build, test False, warm False, dayjob |
| Nodula | 29.1% | 86.3% | VCH, P3, build/ally/build, test False, warm False, dayjob |
| Grundstof | 23.5% | 84.2% | IP, P9, ally/build/ally, test False, warm False, dayjob |
| Methanor | 31.3% | 87.0% | VCH, P1, build/ally/build, test False, warm False, dayjob |
| Switchyard | 20.8% | 80.6% | VCH, P9, build/build/ally, test True, warm True, dayjob |

## G8 · Luck leaves the debrief something to say · FAIL

Decision quality and outcome disagree often enough to discuss, not so often that play feels pointless.

| Quadrant | Share of teams |
|---|---|
| earned (odds high, won) | 14.0% |
| unlucky (high, lost) | 6.5% |
| lucky (low, won) | 15.6% |
| expected (low, lost) | 64.0% |

Lucky plus unlucky: 22.1%. Odds before the dice, min / median / max: 0.00 / 0.21 / 1.00. n = 2000 teams.

