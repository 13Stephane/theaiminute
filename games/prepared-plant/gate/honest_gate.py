"""The Prepared Plant: the honest gate.

Does the game's world reward what the course teaches? Each claim is a contrast
between two ways of playing, run thousands of times through the reference
engine with everything else held equal (same seeds, same rival teams, same
genes except the one under test). A claim passes when its rule, written below
next to it, holds. No LLM, no network: the engine is the only judge.

    python3 games/prepared-plant/gate/honest_gate.py            # full run, writes report.md
    python3 games/prepared-plant/gate/honest_gate.py --quick    # a tenth of the runs

The claims are written from the engine's mechanics, not from a design brief:
the repo has none. They are hypotheses about the intent, to be confirmed or
rewritten by the designer before the gate is trusted.
"""
import argparse, json, math, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "reference"))

from rules import DEFAULT as P, INCUMBENTS, SPINOUTS, COMPANIES, STANCES  # noqa: E402
from engine import World  # noqa: E402
from policy import Policy, RandomPolicy, random_genes, archetypes  # noqa: E402
from prng import Mulberry32  # noqa: E402

COMPANY_LIST = INCUMBENTS + SPINOUTS
TABLES = 6  # --tables; half incumbents (rounded up), half spin-outs


# ---------------------------------------------------------------- a room
def room(trial, focal_co=None):
    """TABLES companies, half incumbents and half spin-outs (six: three and
    three, as golden.py deals them); the field plays random genes. Returns the companies and field genes.
    With focal_co, seat 0 is that company and the rest are dealt around it."""
    rng = Mulberry32(100_000 + trial)
    n_inc = (TABLES + 1) // 2
    n_spi = TABLES - n_inc
    if focal_co is None:
        cos = rng.sample(INCUMBENTS, n_inc) + rng.sample(SPINOUTS, n_spi)
    else:
        inc = [c for c in INCUMBENTS if c != focal_co]
        spi = [c for c in SPINOUTS if c != focal_co]
        if focal_co in INCUMBENTS:
            cos = [focal_co] + rng.sample(inc, n_inc - 1) + rng.sample(spi, n_spi)
        else:
            cos = [focal_co] + rng.sample(inc, n_inc) + rng.sample(spi, n_spi - 1)
    genes = [random_genes(co, rng) for co in cos]
    return cos, genes, rng


def play(cos, pols, seed):
    w = World(list(zip(cos, pols)), P, Mulberry32(seed))
    w.play()
    return w.results(), w


def game_seed(trial):
    return 900_000 + trial


# ---------------------------------------------------------------- statistics
def paired(a, b):
    """Mean of a-b with a 95% interval; a and b are per-trial numbers."""
    d = [x - y for x, y in zip(a, b)]
    n = len(d)
    m = sum(d) / n
    sd = math.sqrt(sum((x - m) ** 2 for x in d) / (n - 1)) if n > 1 else 0.0
    h = 1.96 * sd / math.sqrt(n)
    return m, m - h, m + h


def rate(xs):
    return sum(xs) / len(xs)


def pct(x):
    return f"{100 * x:.1f}%"


def pp(x):
    return f"{100 * x:+.1f} pp"


# ---------------------------------------------------------------- contrasts
def contrast(n, variant_a, variant_b, focal_co=None, kind_filter=None):
    """Seat 0 plays genes g transformed by variant_a, then by variant_b, in the
    same room and on the same seed. Returns success and value per trial."""
    ok_a, ok_b, v_a, v_b = [], [], [], []
    trial = 0
    while len(ok_a) < n:
        trial += 1
        cos, genes, rng = room(trial, focal_co)
        if kind_filter and COMPANIES[cos[0]]["kind"] != kind_filter:
            continue
        g0 = genes[0]
        out = []
        for var in (variant_a, variant_b):
            ga = var(dict(g0), cos[0])
            if ga is None:
                break
            pols = [Policy(cos[0], ga)] + [Policy(c, g) for c, g in zip(cos[1:], genes[1:])]
            res, _ = play(cos, pols, game_seed(trial))
            out.append(res[0])
        if len(out) < 2:
            continue
        ok_a.append(1 if out[0]["ok"] else 0)
        ok_b.append(1 if out[1]["ok"] else 0)
        v_a.append(out[0]["value"])
        v_b.append(out[1]["value"])
    return dict(ok_a=rate(ok_a), ok_b=rate(ok_b), d_ok=paired(ok_a, ok_b), d_val=paired(v_a, v_b), n=n)


def setg(**kw):
    def f(g, co):
        g.update(kw)
        return g
    return f


def same(g, co):
    return g


# ---------------------------------------------------------------- the claims
def claim_skill(n):
    """G1. Thinking beats chance. A heuristic player (any genes) succeeds more
    often than a random legal player in the same seat.
    Pass: the gap is positive and its interval excludes zero."""
    ok_h, ok_r, v_h, v_r = [], [], [], []
    for trial in range(1, n + 1):
        cos, genes, rng = room(trial)
        field = [Policy(c, g) for c, g in zip(cos[1:], genes[1:])]
        res_h, _ = play(cos, [Policy(cos[0], genes[0])] + field, game_seed(trial))
        res_r, _ = play(cos, [RandomPolicy(cos[0], Mulberry32(7_000_000 + trial))] + field, game_seed(trial))
        ok_h.append(1 if res_h[0]["ok"] else 0)
        ok_r.append(1 if res_r[0]["ok"] else 0)
        v_h.append(res_h[0]["value"])
        v_r.append(res_r[0]["value"])
    d = paired(ok_h, ok_r)
    return dict(id="G1", name="Thinking beats chance",
                claim="A heuristic player succeeds more often than a random legal player in the same seat.",
                rule="gap > 0, interval excludes zero",
                rows=[("heuristic", rate(ok_h)), ("random legal", rate(ok_r))],
                d_ok=d, d_val=paired(v_h, v_r), n=n, passed=d[1] > 0)


def claim_information(n):
    """G2. Information is worth an action. The same genes with Test on (the
    team learns its need's hidden band and lets it decide timing and readiness)
    beat the same genes with Test off.
    Pass: the gap is positive and its interval excludes zero."""
    r = contrast(n, setg(test=True), setg(test=False))
    return dict(id="G2", name="Information is worth an action",
                claim="Same genes, Test on beats Test off.",
                rule="gap > 0, interval excludes zero",
                rows=[("test on", r["ok_a"]), ("test off", r["ok_b"])],
                d_ok=r["d_ok"], d_val=r["d_val"], n=n, passed=r["d_ok"][1] > 0)


def claim_readiness(n):
    """G3. Ready on signal beats hoarding. Four postures for scale capacity,
    the rest of the genes equal:
      hoard     own it early, keep it idle (carry cost every round), no test
      dayjob    keep it earning, never warm it, no test
      warm      keep it earning, always warm it, no test
      informed  keep it earning, test, and let the band decide warm or not
    Pass: informed beats hoard and dayjob, intervals exclude zero."""
    posture = {
        "hoard": setg(sstate="idle", warm=False, test=False, timing=1),
        "dayjob": setg(sstate="dayjob", warm=False, test=False),
        "warm": setg(sstate="dayjob", warm=True, test=False),
        "informed": setg(sstate="dayjob", warm=False, test=True),
    }
    rows, ds, dv = [], {}, {}
    base = None
    for name in ("informed", "hoard", "dayjob", "warm"):
        if name == "informed":
            continue
        r = contrast(n, posture["informed"], posture[name])
        base = base or r["ok_a"]
        rows.append((name, r["ok_b"]))
        ds[name], dv[name] = r["d_ok"], r["d_val"]
    rows.insert(0, ("informed", base))
    passed = ds["hoard"][1] > 0 and ds["dayjob"][1] > 0
    return dict(id="G3", name="Ready on signal beats hoarding",
                claim="Keep capacity earning, test, warm it when the band says the need is near.",
                rule="informed beats hoard and dayjob, intervals exclude zero",
                rows=rows, d_ok=ds, d_val=dv, n=n, passed=passed)


def claim_learn_then_commit(n):
    """G4. Learn, then commit. A plant costs four tokens and carries a cost
    while it waits ("a pilot is cheap", Halvoy's finance memo). The same genes
    testing first and letting the band set the timing beat the same genes
    committing blind in round 1, and committing blind in round 3.
    Pass: informed beats both, intervals exclude zero."""
    inf = setg(test=True, sstate="dayjob", warm=False)
    early = setg(test=False, timing=1, sstate="dayjob", warm=True)
    late = setg(test=False, timing=3, sstate="dayjob", warm=True)
    a = contrast(n, inf, early)
    b = contrast(n, inf, late)
    return dict(id="G4", name="Learn, then commit",
                claim="Test first and let the band set timing and readiness, against committing to a warm plant blind, early or late.",
                rule="informed beats blind early and blind late, intervals exclude zero",
                rows=[("informed", a["ok_a"]), ("blind early", a["ok_b"]), ("blind late", b["ok_b"])],
                d_ok={"blind early": a["d_ok"], "blind late": b["d_ok"]},
                d_val={"blind early": a["d_val"], "blind late": b["d_val"]}, n=n,
                passed=a["d_ok"][1] > 0 and b["d_ok"][1] > 0)


def claim_market(n):
    """G5. Making a market is a public good. Making the market grows the pool
    for every team that serves it. Measured twice: what it does for the maker,
    and what it does for the other five teams.
    Pass (as a teaching moment): the others gain on average. The maker's own
    gap is reported, not gated: a small or negative private return is the
    free-rider lesson."""
    ok_a, ok_b, oth_a, oth_b = [], [], [], []
    for trial in range(1, n + 1):
        cos, genes, rng = room(trial)
        field = [Policy(c, g) for c, g in zip(cos[1:], genes[1:])]
        outs = []
        for m in (True, False):
            g = dict(genes[0], market=m)
            res, _ = play(cos, [Policy(cos[0], g)] + field, game_seed(trial))
            outs.append(res)
        ok_a.append(1 if outs[0][0]["ok"] else 0)
        ok_b.append(1 if outs[1][0]["ok"] else 0)
        oth_a.append(sum(x["value"] for x in outs[0][1:]) / 5)
        oth_b.append(sum(x["value"] for x in outs[1][1:]) / 5)
    d_oth = paired(oth_a, oth_b)
    return dict(id="G5", name="Making a market is a public good",
                claim="A team that makes the market lifts the other teams' value; its own return is the free-rider question.",
                rule="others' mean value rises, interval excludes zero",
                rows=[("maker, market on", rate(ok_a)), ("maker, market off", rate(ok_b))],
                d_ok=paired(ok_a, ok_b), d_val=d_oth, val_label="others' mean value",
                n=n, passed=d_oth[1] > 0)


def claim_no_dominant(n):
    """G6. No one recipe wins every seat. Each named archetype is played by
    each company against the random field. Pass: no archetype beats the field
    in every company, and the idle hoarder beats the field in none."""
    table = {}
    names = set()
    for co in COMPANY_LIST:
        arch = archetypes(co)
        names |= set(arch)
        # field baseline for this company in seat 0
        base = contrast(n, same, same, focal_co=co)["ok_a"]
        table[(co, "field")] = base
        for name, g in arch.items():
            r = contrast(n, lambda gg, c, g=g: dict(g), same, focal_co=co)
            table[(co, name)] = r["ok_a"]
    names = sorted(names)
    beats_all = [nm for nm in names if all(table.get((co, nm), -1) > table[(co, "field")]
                                           for co in COMPANY_LIST if (co, nm) in table)]
    hoard = [nm for nm in names if nm.startswith("Idle hoarder")][0]
    hoard_wins = [co for co in COMPANY_LIST if table[(co, hoard)] > table[(co, "field")]]
    return dict(id="G6", name="No one recipe wins every seat",
                claim="No archetype beats the field in every company; the idle hoarder beats it in none.",
                rule="no archetype above the field everywhere; hoarder above the field nowhere",
                table=table, names=names, beats_all=beats_all, hoard_wins=hoard_wins, n=n,
                passed=not beats_all and not hoard_wins)


def claim_balance(n_genomes, n_seeds, n_confirm):
    """G7. Every company can be played well. Dealt companies are not chosen,
    so the best play found for each company should give it a fair chance.
    Random search over genes for each company, the top five re-run on fresh
    seeds. Pass: every company's best success rate lies between 35% and 90%,
    and the field's rate for every company lies between 15% and 60%."""
    out = {}
    for co in COMPANY_LIST:
        grng = Mulberry32(31_000 + COMPANY_LIST.index(co))
        cands = []
        for k in range(n_genomes):
            g = random_genes(co, grng)
            oks = 0
            for s in range(n_seeds):
                trial = 50_000 + s
                cos, genes, rng = room(trial, co)
                pols = [Policy(co, g)] + [Policy(c, gg) for c, gg in zip(cos[1:], genes[1:])]
                res, _ = play(cos, pols, game_seed(trial))
                oks += res[0]["ok"]
            cands.append((oks / n_seeds, k, g))
        cands.sort(key=lambda z: -z[0])
        best = None
        for _, k, g in cands[:5]:
            oks = 0
            for s in range(n_confirm):
                trial = 200_000 + s
                cos, genes, rng = room(trial, co)
                pols = [Policy(co, g)] + [Policy(c, gg) for c, gg in zip(cos[1:], genes[1:])]
                res, _ = play(cos, pols, game_seed(trial))
                oks += res[0]["ok"]
            r = oks / n_confirm
            if best is None or r > best[0]:
                best = (r, g)
        field = contrast(n_confirm, same, same, focal_co=co)["ok_a"]
        out[co] = dict(field=field, best=best[0], genes=best[1])
    passed = all(0.35 <= v["best"] <= 0.90 and 0.15 <= v["field"] <= 0.60 for v in out.values())
    return dict(id="G7", name="Every company can be played well",
                claim="The best play found for each company gives it a fair chance; no company is a gift or a trap.",
                rule="best between 35% and 90%; field between 15% and 60%, for every company",
                companies=out, passed=passed)


def claim_luck(n_games, n_replays):
    """G8. Luck leaves the debrief something to say. For each team in a room,
    its odds before the dice (its policy and everyone else's held, fresh
    seeds), against what happened on the room's seed: the debrief's 2x2 at
    the 0.5 line it uses. Pass: every quadrant holds at least 8% of teams, and
    lucky plus unlucky together between 15% and 45%."""
    quad = dict(earned=0, unlucky=0, lucky=0, expected=0)
    odds_all = []
    for trial in range(1, n_games + 1):
        cos, genes, rng = room(300_000 + trial)
        mk = lambda: [Policy(c, g) for c, g in zip(cos, genes)]
        res, _ = play(cos, mk(), game_seed(300_000 + trial))
        wins = [0] * len(cos)
        sr = Mulberry32(0x5EED + trial)
        for _ in range(n_replays):
            rr, _ = play(cos, mk(), int(sr.random() * 4294967296))
            for i, x in enumerate(rr):
                wins[i] += x["ok"]
        for i in range(len(cos)):
            o = wins[i] / n_replays
            odds_all.append(o)
            hi, won = o >= 0.5, res[i]["ok"]
            quad["earned" if hi and won else "unlucky" if hi else "lucky" if won else "expected"] += 1
    tot = sum(quad.values())
    share = {k: v / tot for k, v in quad.items()}
    swing = share["lucky"] + share["unlucky"]
    passed = min(share.values()) >= 0.08 and 0.15 <= swing <= 0.45
    return dict(id="G8", name="Luck leaves the debrief something to say",
                claim="Decision quality and outcome disagree often enough to discuss, not so often that play feels pointless.",
                rule="each quadrant >= 8%; lucky + unlucky between 15% and 45%",
                share=share, swing=swing, n=tot, passed=passed,
                odds_spread=(min(odds_all), sorted(odds_all)[len(odds_all) // 2], max(odds_all)))


# ---------------------------------------------------------------- report
def ci(t):
    return f"{pp(t[0])} [{pp(t[1])}, {pp(t[2])}]"


def vci(t):
    return f"{t[0]:+.2f} [{t[1]:+.2f}, {t[2]:+.2f}]"


def report(results, secs, args):
    L = ["# The Prepared Plant · honest gate", "",
         f"Reference engine, rules in `reference/rules.py`. {secs:.0f} s, "
         f"{'quick' if args.quick else 'full'} run. Every contrast holds the seed, the rival teams and the other genes equal.", "",
         "The claims are inferred from the engine's mechanics and the Halvoy memos; the repo holds no design brief that states them. "
         "Confirm or rewrite each before trusting the gate.", "",
         f"Tables: {TABLES}. Rules in force: " + ", ".join(f"`{k}={P.get(k, 0)}`" for k in ("band", "late_share", "carry_idle", "carry_warm", "ready_cost", "success_T")) + ".", "",
         "| Gate | Claim | Rule | Result |", "|---|---|---|---|"]
    for r in results:
        L.append(f"| {r['id']} | {r['name']} | {r['rule']} | {'PASS' if r['passed'] else '**FAIL**'} |")
    L.append("")
    for r in results:
        L += [f"## {r['id']} · {r['name']} · {'PASS' if r['passed'] else 'FAIL'}", "", r["claim"], ""]
        if "rows" in r and isinstance(r["d_ok"], tuple):
            L += ["| Play | Success |", "|---|---|"] + [f"| {a} | {pct(b)} |" for a, b in r["rows"]] + [""]
            L.append(f"Success gap: {ci(r['d_ok'])}. {r.get('val_label', 'Value')} gap: {vci(r['d_val'])} tokens. n = {r['n']} paired games.")
        elif "rows" in r:
            L += ["| Play | Success | Informed minus this | Value gap |", "|---|---|---|---|"]
            for a, b in r["rows"]:
                if a == "informed":
                    L.append(f"| {a} | {pct(b)} | | |")
                else:
                    L.append(f"| {a} | {pct(b)} | {ci(r['d_ok'][a])} | {vci(r['d_val'][a])} |")
            L.append(f"\nn = {r['n']} paired games per row.")
        elif r["id"] == "G6":
            L += ["| Company | field | " + " | ".join(n.split(":")[0] for n in r["names"]) + " |",
                  "|---|---|" + "---|" * len(r["names"])]
            for co in COMPANY_LIST:
                cells = [pct(r["table"][(co, n)]) if (co, n) in r["table"] else "n/a" for n in r["names"]]
                L.append(f"| {co} | {pct(r['table'][(co, 'field')])} | " + " | ".join(cells) + " |")
            L.append(f"\nAbove the field in every company: {', '.join(r['beats_all']) or 'none'}. "
                     f"Idle hoarder above the field in: {', '.join(r['hoard_wins']) or 'none'}. n = {r['n']} per cell.")
        elif r["id"] == "G7":
            L += ["| Company | Field | Best found | Best genes (stance, path, S/A/C modes, test, warm, scale state) |", "|---|---|---|---|"]
            for co, v in r["companies"].items():
                g = v["genes"]
                m = g["mode"]
                L.append(f"| {co} | {pct(v['field'])} | {pct(v['best'])} | {g['stance']}, {g['path']}, "
                         f"{m['S']}/{m['A']}/{m['C']}, test {g['test']}, warm {g['warm']}, {g['sstate']} |")
        elif r["id"] == "G8":
            s = r["share"]
            L += ["| Quadrant | Share of teams |", "|---|---|",
                  f"| earned (odds high, won) | {pct(s['earned'])} |", f"| unlucky (high, lost) | {pct(s['unlucky'])} |",
                  f"| lucky (low, won) | {pct(s['lucky'])} |", f"| expected (low, lost) | {pct(s['expected'])} |", "",
                  f"Lucky plus unlucky: {pct(r['swing'])}. Odds before the dice, min / median / max: "
                  f"{r['odds_spread'][0]:.2f} / {r['odds_spread'][1]:.2f} / {r['odds_spread'][2]:.2f}. n = {r['n']} teams."]
        L.append("")
    return "\n".join(L)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--quick", action="store_true")
    ap.add_argument("--out", default=os.path.join(HERE, "report.md"))
    ap.add_argument("--set", action="append", default=[], metavar="KEY=VALUE",
                    help="override a rules parameter for this run, e.g. --set late_share=0.4")
    ap.add_argument("--tables", type=int, default=6, help="tables per room, 2 to 8")
    args = ap.parse_args()
    global TABLES
    assert 2 <= args.tables <= 8
    TABLES = args.tables
    for kv in args.set:
        key, val = kv.split("=", 1)
        assert key in P or key.startswith("cn_"), key
        P[key] = json.loads(val)
    k = 10 if args.quick else 1
    t0 = time.time()
    results = []
    steps = [
        lambda: claim_skill(20_000 // k),
        lambda: claim_information(20_000 // k),
        lambda: claim_readiness(20_000 // k),
        lambda: claim_learn_then_commit(20_000 // k),
        lambda: claim_market(20_000 // k),
        lambda: claim_no_dominant(4_000 // k),
        lambda: claim_balance(200 // k, 100, 2_000 // k),
        lambda: claim_luck(500 // k, 200),
    ]
    for s in steps:
        r = s()
        results.append(r)
        print(f"{r['id']} {'PASS' if r['passed'] else 'FAIL'}  {r['name']}  ({time.time() - t0:.0f}s)", flush=True)
    md = report(results, time.time() - t0, args)
    with open(args.out, "w") as f:
        f.write(md + "\n")
    print("wrote", args.out)
    sys.exit(0 if all(r["passed"] for r in results) else 1)


if __name__ == "__main__":
    main()
