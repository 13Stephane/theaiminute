"""Policies: a heuristic player with genes, a random legal player, and named archetypes."""
import random
from rules import COMPANIES, PATHWAYS, NEEDS, STANCES, DEFAULT

ALLOWED = {  # how each stance may acquire P (if not owned), S, A, C
    'IP':  dict(P=('build',), S=('rent', 'ally'), A=('build', 'ally'), C=('rent', 'ally')),
    'VCH': dict(P=('build', 'ally'), S=('build',), A=('build', 'ally'), C=('build', 'rent', 'ally')),
    'DIS': dict(P=('build',), S=('build', 'rent'), A=('build',), C=('build', 'rent')),
    'ARC': dict(P=('build',), S=('build',), A=('build',), C=('build',)),
}


class Policy:
    def __init__(self, co, g, name=None):
        self.co = co
        self.g = g
        self.path = g['path']
        self.stance = g['stance']
        self.accept_foreign = g.get('foreign', False)
        self.accept_us = g.get('us', False)
        self.name = name
        self.key = name or '|'.join(f'{k}={v}' for k, v in sorted(g.items()))

    def sign(self, w, t):
        if not t.band_known or not t.needs:
            return 0
        return 1 if max(w.band[n] for n in t.needs) > 0 else -1

    def scale_state(self, w, t):
        s = self.sign(w, t)
        if s:
            # informed: start on the day job; warm() decides when to warm it,
            # which costs less than idling
            return 'dayjob'
        return self.g['sstate']

    def odds_now(self, w, t, r):
        """With the band known: the best sixths any of the team's needs has this round."""
        from rules import NEEDS
        return max((NEEDS[n]['odds'][r - 1] + w.band[n] for n in t.needs if n not in w.landed), default=0)

    def warm(self, w, t, r=1):
        if t.band_known and t.needs:
            # informed: be warm in a round only when the need's known odds
            # that round make a landing likely enough to pay for readiness
            return self.odds_now(w, t, r) >= 2
        return self.g['warm']

    def accept_ally(self, w, me, other):
        return self.g['allyteam']

    def timing(self, w, t):
        s = self.sign(w, t)
        if s:
            return 1 if s > 0 else 2
        return self.g['timing']

    def choose(self, w, t, r):
        P, g = w.P, self.g
        acts, used = [], set()
        budget = [t.tokens]

        def add(a, cost=0):
            if a[0] in used or len(acts) >= 3 or cost > budget[0] or not w.legal(t, a):
                return False
            used.add(a[0])
            acts.append(a)
            budget[0] -= cost
            return True

        need = t.needs[0] if t.needs else None
        o_ally = w.teams[t.ally] if t.ally is not None else None

        def have(k):
            return w.has(t, k, r) or (o_ally is not None and w.has(o_ally, k, r))

        # pivot when the test says slow route and a late need
        if g['pivot'] and r == 2 and not t.pivoted and t.band_known and t.route_slow and need and w.band[need] < 0:
            alts = [p for p in COMPANIES[t.co]['nat'] if p != t.path]
            if alts:
                add(('Pivot', alts[0]), P['pivot_cost'])
        # position moves
        if t.kind == 'inc' and r in g['retire'] and t.legacy > 0:
            add(('Position', 'retire'))
        if t.kind == 'spin':
            src = g['raise'][r - 1]
            if src and not (src == 'corp' and t.ally is not None):
                if add(('Position', src)) and src != 'grant':
                    budget[0] += P['raise_amt'][src]

        def deals():
            # defend: a rival entrant is coming for my need, so secure a European buyer
            rival = need in getattr(w, 'entrants', {}) and need not in w.landed and need not in t.contract
            if rival and g.get('defend'):
                if need in w.holders and w.eu_S(t, r):
                    add(('Bid', need, max(g['bid'], 2)), max(g['bid'], 2))
                elif need not in w.holders:
                    add(('Market', need), P['mm_cost'])
            if need and g['bid'] > 0 and need in w.holders and need not in t.contract and need not in w.landed \
                    and w.eu_S(t, r):
                add(('Bid', need, g['bid']), g['bid'])
            if need and g['market'] and need not in w.holders and need not in w.landed:
                add(('Market', need), P['mm_cost'])

        if g['test'] and not t.tested and r == 1:
            add(('Test',), P['test_cost_spin'] if t.kind == 'spin' else P['test_cost_inc'])
        if g['dealfirst']:
            deals()
        # complements
        tim = self.timing(w, t)
        for k in t.req():
            if have(k):
                continue
            if k == 'S' and r < tim:
                continue
            if k == 'P':
                if g['mode'].get('P', 'build') == 'ally':
                    add(('Ally', 'P'), P['ally_board_cost'])
                else:
                    add(('Build', 'P'), w.build_cost(t, 'P'))
                continue
            if k == 'A' and not have('P'):
                continue
            mode = g['mode'][k]
            if mode == 'build':
                add(('Build', k), w.build_cost(t, k))
            elif mode == 'rent':
                add(('Rent', k), P['rent_cost'])
            else:
                add(('Ally', k), P['ally_board_cost'])
        if self.warm(w, t, r) and ((t.comp['S'] == 'own' and t.s_state != 'warm' and t.s_loc is not None)
                          or (t.comp['S'] == 'ally' and not t.ally_s_warm)):
            add(('Ready',), 0 if (t.cfg.get('ready_free') and t.comp['S'] == 'own') else P['ready_cost'])
        if not g['dealfirst']:
            deals()
        if g['scout'] and not t.scouted and r <= 2:
            add(('Scout',), P['scout_cost'])
        if g['allyteam'] and t.ally is None and t.known and not t.corp:
            for j in sorted(t.known):
                o = w.teams[j]
                if o.failed or o.ally is not None or o.corp or not (set(o.needs) & set(t.needs)):
                    continue
                gives = any(w.has(o, k, r) and not have(k) for k in t.req())
                if gives:
                    add(('Ally', j))
                    break
        return acts


def random_genes(co, rng):
    c = COMPANIES[co]
    stance = rng.choice(STANCES)
    al = ALLOWED[stance]
    g = dict(
        path=rng.choice(c['nat']), stance=stance,
        mode={k: rng.choice(al[k]) for k in ('P', 'S', 'A', 'C')},
        timing=rng.choice((1, 2, 3)), test=rng.random() < 0.5, scout=rng.random() < 0.4,
        warm=rng.random() < 0.4, sstate=rng.choice(('idle', 'dayjob')), bid=rng.choice((0, 0, 1, 2, 3)),
        market=rng.random() < 0.35, dealfirst=rng.random() < 0.3, allyteam=rng.random() < 0.4,
        foreign=rng.random() < 0.3, us=rng.random() < 0.2, pivot=rng.random() < 0.3,
        retire=tuple(sorted(rng.sample((1, 2, 3), rng.choice((0, 1, 1, 2, 2))))),
        raise_=None,
    )
    srcs = (None, None, 'vc', 'corp', 'grant', 'found')
    g['raise'] = tuple(rng.choice(srcs) for _ in range(3))
    del g['raise_']
    return g


def mode_key(g):
    m = g['mode']
    return f"S:{m['S']} A:{m['A']} C:{m['C']}"


class RandomPolicy:
    """Uniform random legal play: three different actions per round, random targets."""

    def __init__(self, co, rng):
        c = COMPANIES[co]
        self.co = co
        self.rng = rng
        self.path = rng.choice(c['nat'])
        self.stance = rng.choice(STANCES)
        self.accept_foreign = rng.random() < 0.5
        self.accept_us = rng.random() < 0.5
        self.name = 'random'
        self.key = 'random'

    def scale_state(self, w, t):
        return self.rng.choice(('idle', 'dayjob'))

    def accept_ally(self, w, me, other):
        return self.rng.random() < 0.5

    def choose(self, w, t, r):
        P, rng = w.P, self.rng
        need = t.needs[0] if t.needs else None
        opts = []
        miss = [k for k in t.req() if not w.has(t, k, r)]
        if miss:
            k = rng.choice(miss)
            opts.append(('Build', k))
        if any(k in ('S', 'C') for k in miss) or True:
            opts.append(('Rent', rng.choice(('S', 'C'))))
        opts.append(('Test',))
        opts.append(('Scout',))
        if need and need in w.holders:
            opts.append(('Bid', need, rng.choice((1, 2, 3))))
        if miss:
            opts.append(('Ally', rng.choice(miss)))
        elif t.known:
            opts.append(('Ally', rng.choice(sorted(t.known))))
        if need and need not in w.holders:
            opts.append(('Market', need))
        if t.comp['S'] in ('own', 'ally'):
            opts.append(('Ready',))
        if t.kind == 'inc':
            if t.legacy > 0:
                opts.append(('Position', 'retire'))
        else:
            opts.append(('Position', rng.choice(('vc', 'corp', 'grant', 'found'))))
        alts = [p for p in COMPANIES[t.co]['nat'] if p != t.path]
        if alts and not t.pivoted and r > 1:
            opts.append(('Pivot', rng.choice(alts)))
        opts = [a for a in opts if w.legal(t, a)]
        rng.shuffle(opts)
        return opts[:3]


def archetypes(co):
    """Degenerate and named strategies to test against the target bands."""
    c = COMPANIES[co]
    base = dict(path=c['nat'][0], timing=1, test=False, scout=False, warm=False, sstate='idle', bid=0, market=False,
                dealfirst=False, allyteam=False, foreign=False, us=False, pivot=False, retire=(), raise_=None)
    del base['raise_']
    spin = c['kind'] == 'spin'
    out = {}
    g = dict(base, stance='ARC', mode=dict(S='build', A='build', C='build'), raise_=None)
    del g['raise_']
    g['raise'] = ('vc', 'vc', None) if spin else (None, None, None)
    out['Idle hoarder: own everything early, keep it idle'] = g
    g = dict(base, stance='DIS', mode=dict(S='rent', A='build', C='rent'), bid=3, dealfirst=True)
    g['raise'] = ('vc', 'corp', None) if spin else (None, None, None)
    out['Pre-empter: rent every slot, bid the maximum'] = g
    g = dict(base, stance='IP', mode=dict(S='ally', A='ally', C='ally'), allyteam=True, scout=True)
    g['raise'] = (None, None, None)
    out['Always ally: partner for everything'] = g
    g = dict(base, stance='VCH', mode=dict(S='build', A='build', C='ally'), sstate='dayjob')
    g['raise'] = ('vc', None, None) if spin else (None, None, None)
    out['Plan and execute: build early, never test'] = g
    g = dict(base, stance='VCH', mode=dict(S='build', A='build', C='ally'), timing=3, scout=True)
    g['raise'] = (None, None, None)
    if not spin:
        out['Milker: keep legacy, invest late'] = dict(g, retire=())
    return out
