"""Play The Prepared Plant with an LLM at one table, offline, against the reference engine.

Seat 0 is the LLM. The other tables are the honest gate's rule-based field,
dealt as the gate deals them. Each game is played three times on the same
seed and against the same field, with seat 0 played by:

    llm        the model, reading its seat's view and picking from the legal moves
    informed   the gate's informed heuristic (test, keep the plant earning, warm on signal)
    dealt      the random genes the gate dealt to that seat

so the LLM's result is compared with two rule-based players in identical games.

    python3 games/prepared-plant/llm/run.py --provider fake --games 3
    python3 games/prepared-plant/llm/run.py --provider anthropic --company Halvoy --games 5
    python3 games/prepared-plant/llm/run.py --provider anthropic --persona personas/own-it-early.md --games 5
    python3 games/prepared-plant/llm/run.py --replay calls/<file>.jsonl ...   # same games, no model calls

Every model call is recorded in calls/; a recorded run replays exactly and
for free. The report and one log per game go to out/.
"""
import argparse, json, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "reference"))
sys.path.insert(0, os.path.join(HERE, "..", "gate"))

import honest_gate as gate  # noqa: E402
from honest_gate import room, play, game_seed, setg  # noqa: E402
from policy import Policy  # noqa: E402
from rules import NEEDS, PATHWAYS  # noqa: E402
import models  # noqa: E402
from player import LLMPolicy  # noqa: E402
from seat import COMPANY_NAMES, YEARS, STANCE_NAMES  # noqa: E402

INFORMED = setg(sstate="dayjob", warm=False, test=True)


def act_text(a):
    return a[0] + ('(' + ', '.join(str(x) for x in a[1:]) + ')' if len(a) > 1 else '')


def game_log(trial, cos, llm, res, w):
    me = w.teams[0]
    L = [f"# Game {trial} · {COMPANY_NAMES[cos[0]]} played by the model", ""]
    L.append("Tables: " + ', '.join(COMPANY_NAMES[c] for c in cos) + ".")
    L.append("Hidden bands: " + ', '.join(f"{NEEDS[n]['name']} {'+' if b > 0 else ''}{b}" for n, b in w.band.items()) + ".")
    L.append("Landings: " + ', '.join(f"{NEEDS[n]['name']} {YEARS[r - 1]}" for n, r in sorted(w.landed.items(), key=lambda x: x[1])) + ".")
    L.append("")
    d1 = llm.record[0]
    L.append(f"**Day 1.** {PATHWAYS[d1['pathway']]['name']}, {STANCE_NAMES[d1['stance']]}. {d1['reason']}")
    for e in llm.record[1:]:
        L.append("")
        L.append(f"**{YEARS[e['round'] - 1]}.** Tokens {e['tokens']}, estimate {e['estimate']}%. "
                 f"Sent: {'; '.join(e['labels']) or 'nothing'}." + (f" Dropped invalid: {', '.join(e['dropped'])}." if e['dropped'] else ""))
        L.append("")
        L.append(f"> {e['reason']}")
    r0 = res[0]
    L.append("")
    L.append(f"**Result.** Value {r0['value']:+.2f}, {'succeeds' if r0['ok'] else 'falls short'}. "
             f"Served: {', '.join(f'{k} ({v})' for k, v in r0['ready'].items()) or 'nothing'}.")
    return '\n'.join(L)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--provider", default="anthropic", choices=["anthropic", "openai-compatible", "fake"])
    ap.add_argument("--model")
    ap.add_argument("--effort", default="medium")
    ap.add_argument("--base-url", help="openai-compatible: the server's URL")
    ap.add_argument("--key-env", help="openai-compatible: the environment variable that holds the key")
    ap.add_argument("--company", help="seat 0's company; default: as the gate deals each game")
    ap.add_argument("--games", type=int, default=3)
    ap.add_argument("--first", type=int, default=1, help="first trial number (the gate's room and seed)")
    ap.add_argument("--tables", type=int, default=6)
    ap.add_argument("--persona", help="a text file: how this table thinks (a misconception to test)")
    ap.add_argument("--replay", help="a recorded calls file: replay it, no model calls")
    ap.add_argument("--max-calls", type=int, default=60, help="stop before more model calls than this")
    args = ap.parse_args()

    gate.TABLES = args.tables
    persona = open(args.persona).read() if args.persona else None
    pname = os.path.splitext(os.path.basename(args.persona))[0] if args.persona else "plain"
    stamp = time.strftime("%Y%m%d-%H%M%S")
    if args.replay:
        rec = models.Recorder(models.Fake(), args.replay, mode='replay')
        # the key includes the provider and model, so take them from the recording
        first = json.loads(open(args.replay).readline())
        rec.p = type("Recorded", (), {"name": first["provider"], "model": first["model_key"]})()
        label = f"replay of {os.path.basename(args.replay)}"
    else:
        prov = models.make(args.provider, args.model, args.base_url, args.key_env, args.effort)
        path = os.path.join(HERE, "calls", f"{stamp}-{prov.name}-{pname}.jsonl")
        rec = models.Recorder(prov, path, mode='record')
        label = f"{prov.name} {getattr(prov, 'model', '')}, persona {pname}"
    out_dir = os.path.join(HERE, "out", f"{stamp}-{pname}")
    os.makedirs(out_dir, exist_ok=True)

    class Capped:
        def __init__(self, r):
            self.r, self.name, self.model = r, r.p.name, getattr(r.p, 'model', '')

        def ask(self, *a):
            if not args.replay and rec.spent["calls"] >= args.max_calls:
                raise models.ModelError(f"stopped at --max-calls {args.max_calls}")
            return self.r.ask(*a)

    model = Capped(rec)
    rows = []
    for trial in range(args.first, args.first + args.games):
        cos, genes, _ = room(trial, args.company)
        field = [Policy(c, g) for c, g in zip(cos[1:], genes[1:])]
        llm = LLMPolicy(cos[0], model, persona)
        res_l, w_l = play(cos, [llm] + field, game_seed(trial))
        field = [Policy(c, g) for c, g in zip(cos[1:], genes[1:])]
        res_i, _ = play(cos, [Policy(cos[0], INFORMED(dict(genes[0]), cos[0]))] + field, game_seed(trial))
        field = [Policy(c, g) for c, g in zip(cos[1:], genes[1:])]
        res_d, _ = play(cos, [Policy(cos[0], genes[0])] + field, game_seed(trial))
        rows.append(dict(trial=trial, co=cos[0], llm=res_l[0], informed=res_i[0], dealt=res_d[0],
                         ests=[e['estimate'] for e in llm.record[1:]], tested=w_l.teams[0].tested))
        with open(os.path.join(out_dir, f"game-{trial:03d}.md"), "w") as f:
            f.write(game_log(trial, cos, llm, res_l, w_l) + "\n")
        print(f"game {trial}: {cos[0]} llm {res_l[0]['value']:+.2f} {'ok' if res_l[0]['ok'] else '--'} | "
              f"informed {res_i[0]['value']:+.2f} {'ok' if res_i[0]['ok'] else '--'} | "
              f"dealt {res_d[0]['value']:+.2f} {'ok' if res_d[0]['ok'] else '--'}", flush=True)

    n = len(rows)
    rate = lambda k: sum(1 for r in rows if r[k]['ok']) / n
    mean = lambda k: sum(r[k]['value'] for r in rows) / n
    L = [f"# LLM table · {label}", "",
         f"{n} games, {args.tables} tables, seat 0 played three ways on the same seed and field. "
         f"Model calls this run: {rec.spent['calls']} ({rec.spent['input_tokens']} input, {rec.spent['output_tokens']} output tokens).", "",
         "| Seat 0 played by | Success | Mean value |", "|---|---|---|"]
    for k in ("llm", "informed", "dealt"):
        L.append(f"| {k} | {rate(k):.0%} | {mean(k):+.2f} |")
    L += ["", f"The model tested in {sum(r['tested'] for r in rows)} of {n} games.", "",
          "| Game | Company | LLM | Informed | Dealt | LLM estimates by round |", "|---|---|---|---|---|---|"]
    for r in rows:
        f = lambda x: f"{x['value']:+.2f}{' ok' if x['ok'] else ''}"
        L.append(f"| {r['trial']} | {COMPANY_NAMES[r['co']]} | {f(r['llm'])} | {f(r['informed'])} | {f(r['dealt'])} | "
                 f"{', '.join(str(e) for e in r['ests'])} |")
    L += ["", "Small samples: read the game logs, not the percentages."]
    with open(os.path.join(out_dir, "report.md"), "w") as f:
        f.write('\n'.join(L) + "\n")
    print("wrote", out_dir)


if __name__ == "__main__":
    main()
