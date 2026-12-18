# The Prepared Plant · honest gate

Reference engine, rules in `reference/rules.py`. 290 s, full run. Every contrast holds the seed, the rival teams and the other genes equal.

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
| heuristic | 26.8% |
| random legal | 3.1% |

Success gap: +23.6 pp [+23.0 pp, +24.3 pp]. Value gap: +5.47 [+5.37, +5.58] tokens. n = 20000 paired games.

## G2 · Information is worth an action · PASS

Same genes, Test on beats Test off.

| Play | Success |
|---|---|
| test on | 29.7% |
| test off | 23.9% |

Success gap: +5.8 pp [+5.2 pp, +6.4 pp]. Value gap: +1.44 [+1.36, +1.53] tokens. n = 20000 paired games.

## G3 · Ready on signal beats hoarding · PASS

Keep capacity earning, test, warm it when the band says the need is near.

| Play | Success | Informed minus this | Value gap |
|---|---|---|---|
| informed | 30.6% | | |
| hoard | 20.5% | +10.1 pp [+9.4 pp, +10.8 pp] | +3.32 [+3.23, +3.42] |
| dayjob | 29.1% | +1.5 pp [+0.9 pp, +2.0 pp] | +0.28 [+0.20, +0.35] |
| warm | 24.7% | +5.9 pp [+5.3 pp, +6.5 pp] | +1.17 [+1.10, +1.25] |

n = 20000 paired games per row.

## G4 · Learn, then commit · PASS

Test first and let the band set timing and readiness, against committing to a warm plant blind, early or late.

| Play | Success | Informed minus this | Value gap |
|---|---|---|---|
| informed | 30.6% | | |
| blind early | 26.6% | +4.0 pp [+3.3 pp, +4.6 pp] | +1.07 [+0.98, +1.15] |
| blind late | 25.4% | +5.1 pp [+4.5 pp, +5.8 pp] | +0.61 [+0.53, +0.70] |

n = 20000 paired games per row.

## G5 · Making a market is a public good · PASS

A team that makes the market lifts the other teams' value; its own return is the free-rider question.

| Play | Success |
|---|---|
| maker, market on | 34.7% |
| maker, market off | 22.7% |

Success gap: +12.0 pp [+11.5 pp, +12.5 pp]. others' mean value gap: +0.03 [+0.02, +0.05] tokens. n = 20000 paired games.

## G6 · No one recipe wins every seat · PASS

No archetype beats the field in every company; the idle hoarder beats it in none.

| Company | field | Always ally | Idle hoarder | Milker | Plan and execute | Pre-empter |
|---|---|---|---|---|---|---|
| Halvoy | 35.2% | 33.6% | 4.8% | 16.8% | 36.9% | 46.7% |
| Kaldvik | 15.9% | 0.0% | 6.0% | 13.6% | 15.4% | 20.2% |
| Aldersund | 28.6% | 28.6% | 15.2% | 15.1% | 44.2% | 36.2% |
| Fjordmark | 30.7% | 5.0% | 3.6% | 6.7% | 9.1% | 16.2% |
| Nodula | 23.9% | 52.7% | 3.7% | n/a | 47.6% | 18.4% |
| Grundstof | 19.4% | 61.9% | 12.5% | n/a | 1.8% | 27.8% |
| Methanor | 26.6% | 46.1% | 6.5% | n/a | 30.5% | 22.2% |
| Switchyard | 19.1% | 5.6% | 2.7% | n/a | 39.4% | 22.5% |

Above the field in every company: none. Idle hoarder above the field in: none. n = 4000 per cell.

## G7 · Every company can be played well · FAIL

The best play found for each company gives it a fair chance; no company is a gift or a trap.

| Company | Field | Best found | Best genes (stance, path, S/A/C modes, test, warm, scale state) |
|---|---|---|---|
| Halvoy | 34.8% | 86.9% | VCH, P3, build/ally/ally, test True, warm False, dayjob |
| Kaldvik | 14.8% | 55.8% | VCH, P7, build/ally/build, test True, warm False, idle |
| Aldersund | 28.1% | 89.2% | VCH, P4, build/build/build, test False, warm False, dayjob |
| Fjordmark | 31.1% | 78.9% | ARC, P1, build/build/build, test False, warm False, dayjob |
| Nodula | 23.4% | 72.8% | ARC, P3, build/build/build, test False, warm False, dayjob |
| Grundstof | 19.1% | 82.5% | IP, P9, ally/build/ally, test False, warm False, dayjob |
| Methanor | 26.6% | 78.0% | VCH, P1, build/ally/build, test False, warm False, dayjob |
| Switchyard | 19.1% | 76.3% | VCH, P9, build/build/ally, test True, warm True, dayjob |

## G8 · Luck leaves the debrief something to say · FAIL

Decision quality and outcome disagree often enough to discuss, not so often that play feels pointless.

| Quadrant | Share of teams |
|---|---|
| earned (odds high, won) | 9.8% |
| unlucky (high, lost) | 5.6% |
| lucky (low, won) | 15.3% |
| expected (low, lost) | 69.4% |

Lucky plus unlucky: 20.9%. Odds before the dice, min / median / max: 0.00 / 0.19 / 0.99. n = 3000 teams.

