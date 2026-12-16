"""The Prepared Plant: search the rules for a version where preparing pays.

Each candidate rule set is scored on the claims that carry the lesson (G2 to
G4), and on balance: how often an average team succeeds, overall and per
company. Fast and noisy by design (2,000 paired games a contrast); the
candidate it keeps is then put through the full honest gate.

    python3 games/prepared-plant/gate/search.py > search.tsv

dscale multiplies the pools in force.
"""
import itertools, json, os, sys
from multiprocessing import Pool

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "reference"))

N = int(os.environ.get("N", "2000"))
FIELD = int(os.environ.get("FIELD", "1500"))


def evaluate(cfg):
    import honest_gate as H
    from rules import NEEDS
    D0 = {n: v["D"] for n, v in NEEDS.items()}
    for k, v in cfg.items():
        if k == "dscale":
            for n in NEEDS:
                NEEDS[n]["D"] = D0[n] * v
        else:
            H.P[k] = v
    setg, contrast = H.setg, H.contrast
    inf = setg(test=True, sstate="dayjob", warm=False)
    out = {}
    out["g2"] = contrast(N, setg(test=True), setg(test=False))["d_ok"]
    r = contrast(N, inf, setg(sstate="dayjob", warm=False, test=False))
    out["inf_vs_dayjob"], out["inf_rate"] = r["d_ok"], r["ok_a"]
    out["inf_vs_hoard"] = contrast(N, inf, setg(sstate="idle", warm=False, test=False, timing=1))["d_ok"]
    out["inf_vs_early"] = contrast(N, inf, setg(test=False, timing=1, sstate="dayjob", warm=True))["d_ok"]
    out["inf_vs_late"] = contrast(N, inf, setg(test=False, timing=3, sstate="dayjob", warm=True))["d_ok"]
    # balance: the random field, every seat
    by_co, ok = {}, 0
    for trial in range(1, FIELD + 1):
        cos, genes, rng = H.room(trial)
        res, _ = H.play(cos, [H.Policy(c, g) for c, g in zip(cos, genes)], H.game_seed(trial))
        for c, x in zip(cos, res):
            by_co.setdefault(c, []).append(x["ok"])
            ok += x["ok"]
    rates = {c: sum(v) / len(v) for c, v in by_co.items()}
    out["field"] = ok / (6 * FIELD)
    out["co_min"], out["co_max"] = min(rates.values()), max(rates.values())
    claims = ["g2", "inf_vs_dayjob", "inf_vs_hoard", "inf_vs_early", "inf_vs_late"]
    out["passed"] = sum(1 for c in claims if out[c][1] > 0)
    out["balanced"] = 0.25 <= out["field"] <= 0.45 and out["co_min"] >= 0.15 and out["co_max"] <= 0.60
    # the smallest of the five lower bounds: how securely the lesson holds
    out["floor"] = min(out[c][1] for c in claims)
    return cfg, out


def grid():
    """Around the rules in force (v0.2). The search that led here, kept in
    report.md: v0.1 failed because waiting was cheap; lowering the late share
    alone made everyone poorer; a warm-up lead time, a cost on a board
    partner's warm plant and a Day-1 pilot were tried and dropped (none helped
    the lesson); what worked was a cost on a warm plant, a wider hidden band,
    a lower late share and larger pools, judged by an informed player that
    warms only when its need's known odds reach 2 in 6."""
    for band, cw, ls, ds in itertools.product((1, 2), (0, 1, 2), (0.5, 0.35, 0.25), (0.8, 1.0, 1.2)):
        yield dict(band=band, carry_warm=cw, late_share=ls, dscale=ds)


def main():
    cfgs = list(grid())
    cols = ["passed", "balanced", "floor", "g2", "inf_vs_dayjob", "inf_vs_hoard", "inf_vs_early", "inf_vs_late",
            "inf_rate", "field", "co_min", "co_max"]
    print("cfg\t" + "\t".join(cols), flush=True)
    # one process per candidate: evaluate() changes the rules in place,
    # and a reused worker would carry one candidate's rules into the next
    with Pool(8, maxtasksperchild=1) as pool:
        for cfg, o in pool.imap_unordered(evaluate, cfgs):
            cells = []
            for c in cols:
                v = o[c]
                cells.append(f"{v[0]:+.3f}[{v[1]:+.3f}]" if isinstance(v, tuple) else (f"{v:.3f}" if isinstance(v, float) else str(v)))
            print(json.dumps(cfg) + "\t" + "\t".join(cells), flush=True)


if __name__ == "__main__":
    main()
