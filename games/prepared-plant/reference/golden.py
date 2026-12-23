"""Writes golden games: fixed scripts + seed -> expected results. The TS port must reproduce them exactly."""
import json, sys
from rules import DEFAULT as P, COMPANIES, INCUMBENTS, SPINOUTS
from engine import World
from policy import Policy, random_genes
from prng import Mulberry32

class Recorder:
    def __init__(s, pol): s.pol=pol; s.co=pol.co; s.path=pol.path; s.stance=pol.stance; s.accept_foreign=pol.accept_foreign; s.accept_us=pol.accept_us; s.key='rec'; s.acts={}; s.ss=[]; s.ally=[]
    def choose(s, w, t, r): a = s.pol.choose(w, t, r); s.acts[r]=[list(x) for x in a]; return a
    def scale_state(s, w, t): v = s.pol.scale_state(w, t); s.ss.append(v); return v
    def accept_ally(s, w, me, o): v = s.pol.accept_ally(w, me, o); s.ally.append(v); return v

class Script:
    def __init__(s, d): s.d=d; s.co=d['company']; s.path=d['path']; s.stance=d['stance']; s.accept_foreign=d['accept_foreign']; s.accept_us=d['accept_us']; s.key='script'; s.i=0; s.j=0
    def choose(s, w, t, r): return [tuple(a) for a in s.d['actions'].get(str(r), [])]
    def scale_state(s, w, t): v=s.d['plant_states'][s.i]; s.i+=1; return v
    def accept_ally(s, w, me, o): v=s.d['ally_answers'][s.j]; s.j+=1; return v

def summary(w):
    return dict(landed=w.landed, events=w.events, teams=[dict(company=t.co, tokens=round(t.tokens, 6), charge=t.charge, failed=t.failed,
               served={k: v for k, v in t.ready_at_landing.items()}, log=t.log,
               ledger=[[e[0], e[1], e[2], round(e[3], 6)] for e in t.ledger]) for t in w.teams], results=[dict(value=round(r['value'], 6), ok=r['ok']) for r in w.results()])

games = []
for g in range(40):  # 30 rooms of six tables, then 10 of four, where rental lines are fewer
    rng = Mulberry32(1000 + g)
    k = 3 if g < 30 else 2
    cos = rng.sample(INCUMBENTS, k) + rng.sample(SPINOUTS, k)
    recs = [Recorder(Policy(co, random_genes(co, rng))) for co in cos]
    seed = 5000 + g
    w = World([(r.co, r) for r in recs], P, Mulberry32(seed)); w.play()
    scripts = [dict(company=r.co, path=r.path, stance=r.stance, accept_foreign=r.accept_foreign, accept_us=r.accept_us,
                    actions={str(k): v for k, v in r.acts.items()}, plant_states=r.ss, ally_answers=r.ally) for r in recs]
    w2 = World([(s['company'], Script(s)) for s in scripts], P, Mulberry32(seed)); w2.play()
    assert json.dumps(summary(w), default=str) == json.dumps(summary(w2), default=str), g
    games.append(dict(seed=seed, scripts=scripts, expected=json.loads(json.dumps(summary(w2), default=str))))
json.dump(dict(rules=P, games=games), open(sys.argv[1], 'w'), indent=1, default=str)
print('wrote', len(games), 'golden games')
