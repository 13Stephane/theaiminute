"""The Prepared Plant: game engine v0.1 (multi-team world, three rounds plus the 2040 reckoning)."""
import random
from rules import NEEDS, PATHWAYS, COMPANIES, EVENTS
from prng import Mulberry32

REQ = ('P', 'S', 'A', 'C')
REQ_PLATFORM = ('P', 'S', 'C')


class Team:
    __slots__ = ('i', 'co', 'cfg', 'kind', 'pol', 'path', 'needs', 'crop', 'platform', 'stance', 'tokens', 'start',
                 'charge', 'failed', 'why', 'comp', 'a_ready', 's_state', 's_loc', 'rent_exp', 'n_ally_cut', 'tested',
                 'band_known', 'route_slow', 'scouted', 'known', 'legacy', 'retired_units', 'brownfield', 'raises',
                 'vc', 'corp', 'found', 'grant_pending', 'contract', 'mm_start', 'ally', 'pivoted', 'log', 'paid',
                 'ready_at_landing', 'income', 'acted_public', 'inventor', 'ally_s_warm', 'n_served', 'ledger')

    def __init__(self, i, co, pol, P, rng):
        self.i, self.co, self.pol = i, co, pol
        self.cfg = COMPANIES[co]
        self.kind = self.cfg['kind']
        self.tokens = P['start_inc'] if self.kind == 'inc' else P['start_spin']
        self.start = self.tokens
        self.charge = 0.0
        self.ledger = []  # [round (4 = the 2040 reckoning), category, item, amount]: every token that moves
        self.failed, self.why = False, ''
        self.stance = pol.stance
        self.legacy = P['legacy_units'] if self.kind == 'inc' else 0
        self.retired_units = 0
        self.brownfield = 0
        self.raises = []
        self.vc = self.corp = self.found = False
        self.grant_pending = 0
        self.contract = {}
        self.mm_start = {}
        self.ally = None
        self.pivoted = False
        self.log = [[], [], []]
        self.paid = 0.0
        self.ready_at_landing = {}
        self.income = 0.0
        self.acted_public = False
        self.ally_s_warm = False
        self.n_served = 0
        self.tested = False
        self.band_known = False
        self.scouted = False
        self.known = set()
        self.comp = {'P': None, 'S': None, 'A': None, 'C': None}
        self.rent_exp = {}
        self.s_state = self.s_loc = None
        self.set_path(pol.path, rng, keep_S=False)

    def set_path(self, path, rng, keep_S=True):
        self.path = path
        pw = PATHWAYS[path]
        self.needs = pw['needs']
        self.platform = pw.get('platform', False)
        self.crop = pw['crop'] and not self.cfg.get('noncrop', False)
        own = self.cfg['own'].get(path, '')
        s_keep = keep_S and self.comp.get('S') == 'own'
        self.comp = {'P': 'own' if 'P' in own else None, 'S': 'own' if s_keep else None,
                     'A': 'own' if 'A' in own else None, 'C': 'own' if 'C' in own else None}
        self.a_ready = 0 if 'A' in own else None
        self.inventor = 'P' in own and path not in self.cfg.get('no_ip', ())
        self.ally_s_warm = False
        if not s_keep:
            self.s_state, self.s_loc = None, None
        self.rent_exp = {}
        self.n_ally_cut = 0
        self.route_slow = rng.random() < pw['slow']
        self.tested = False
        self.band_known = False

    def req(self):
        return REQ_PLATFORM if self.platform else REQ

    def capture(self, P):
        if self.stance == 'ARC':
            cap = P['arch_capture']
        else:
            cut = P['ally_cut_ip'] if (self.stance == 'IP' and self.inventor) else P['ally_cut']
            cap = 1.0 - cut * self.n_ally_cut
        if self.corp:
            cap -= P['corp_cut']
        if self.vc == 'control':
            cap -= P['vc_control_cut']
        return max(P['cap_floor'], cap)


class World:
    def __init__(self, specs, P, rng, n_slots=None):
        self.P, self.rng = P, rng
        self.teams = [Team(i, co, pol, P, rng) for i, (co, pol) in enumerate(specs)]
        self.band = {n: (rng.choice((1, -1)) * P['band'] if not v.get('fixed') else 0) for n, v in NEEDS.items()}
        self.landed = {}
        self.holders = {n for n, v in NEEDS.items() if v['mandate']}
        self.created = set()
        self.deck = EVENTS[:]
        rng.shuffle(self.deck)
        self.events = []
        self.slots_S = P['rent_slots_S']
        self.slots_C = P['rent_slots_C']
        self.standard = {}  # pathway -> team index that set the standard (architectural)
        self.public_path = {}
        self.round = 0
        self.landing_log = []
        # A Chinese entrant (off unless P['cn_on']): its own random stream, seeded from the game's
        # state without drawing from it, so every other die is the same with or without it.
        self.cn_rng = Mulberry32((rng.a ^ 0x5EED_C0DE) if hasattr(rng, 'a') else 0)
        self.entrants = {}  # need -> round it arrived

    # ------------------------------------------------------------------ helpers
    def has(self, x, k, r):
        c = x.comp[k]
        if c is None:
            return False
        if c == 'rent':
            return x.rent_exp.get(k, 0) >= r
        if k == 'S' and c == 'own':
            return x.s_loc is not None
        if k == 'A':
            return x.a_ready is not None and x.a_ready <= r
        return True

    def has_S(self, x, r):
        return self.has(x, 'S', r)

    def complete(self, t, r):
        o = self.teams[t.ally] if t.ally is not None else None
        for k in t.req():
            if not (self.has(t, k, r) or (o is not None and self.has(o, k, r))):
                return False
        return True

    def s_ready_now(self, t, r):
        def one(x):
            c = x.comp['S']
            if c == 'own':
                return x.s_loc is not None and x.s_state in ('idle', 'warm')
            if c == 'rent':
                return x.rent_exp.get('S', 0) >= r
            return c == 'ally' and x.ally_s_warm
        if one(t):
            return True
        return t.ally is not None and one(self.teams[t.ally])

    def eu_S(self, t, r):
        if t.comp['S'] == 'own':
            return t.s_loc == 'eu'
        if t.comp['S'] == 'rent':
            return t.rent_exp.get('S', 0) >= r
        return False

    def legal(self, t, a):
        """Stance constraints and once-per-game limits."""
        kind = a[0]
        s = t.stance
        if kind == 'Build' and s == 'IP' and a[1] in ('S', 'C'):
            return False
        if kind == 'Rent' and (s == 'ARC' or (s == 'VCH' and a[1] == 'S')):
            return False
        if kind == 'Ally' and a[1] in ('P', 'S', 'A', 'C'):
            if s in ('ARC', 'DIS') or (s == 'VCH' and a[1] == 'S') or (s == 'IP' and a[1] == 'P'):
                return False
        if kind == 'Ally' and isinstance(a[1], int) and s in ('ARC', 'DIS'):
            return False
        if kind == 'Pivot' and (t.pivoted or t.found):
            return False
        return True

    def book(self, t, amt, cat, item):
        """Every token movement goes through here. cat is capex, opex, revenue or financing."""
        t.tokens += amt
        if amt:
            t.ledger.append([self.round, cat, item, amt])

    def pay(self, t, amt, cat, item):
        self.book(t, -amt, cat, item)

    # ------------------------------------------------------------------ game
    def play(self):
        for r in (1, 2, 3):
            self.round = r
            self.do_round(r)
        self.reckoning()
        return self.teams

    def do_round(self, r):
        P, rng = self.P, self.rng
        if P.get('cn_on') and r in (2, 3):
            # announced at the start of the round, before tables choose: it is on the wall
            roll = self.cn_rng.random()
            open_needs = [n for n in NEEDS if n not in self.landed and n not in self.entrants]
            if roll < P.get('cn_p', 0.25) and open_needs:
                self.entrants[self.cn_rng.choice(sorted(open_needs))] = r
        ev = self.deck[r - 1]
        self.events.append(ev)
        odds_mod = {}
        alive = [t for t in self.teams if not t.failed]
        # events: immediate effects and offers
        if ev == 'abroad':
            for t in alive:
                if 'abroad' in t.cfg.get('legacy_exp', ()):
                    self.book(t, -P['legacy_event_hit'] * t.legacy, 'opex', 'event:' + ev)
                if t.comp['S'] is None and t.pol.accept_foreign and not t.raises.count('grant') and t.tokens >= P['foreign_cost']:
                    self.pay(t, P['foreign_cost'], 'capex', 'foreign_plant')
                    t.comp['S'] = 'own'
                    t.s_loc = 'foreign'
                    t.s_state = t.pol.scale_state(self, t)
                    t.log[r - 1].append('Event:foreignS')
        elif ev == 'export':
            for t in alive:
                if t.comp['S'] == 'own' and t.s_loc == 'foreign':
                    t.comp['S'] = None
                    t.s_loc = t.s_state = None
                    t.log[r - 1].append('Event:lostS')
        elif ev in ('gas', 'carbon'):
            for t in alive:
                if ev in t.cfg.get('legacy_exp', ()):
                    self.book(t, -P['legacy_event_hit'] * t.legacy, 'opex', 'event:' + ev)
            if ev == 'gas':
                odds_mod['nitrogen'] = 1
        elif ev == 'drought':
            for t in alive:
                if t.crop and self.has_S(t, r) and not t.cfg.get('feed_exempt'):
                    self.pay(t, P['drought_hit'], 'opex', 'event:drought')
            odds_mod['food'] = 1
        elif ev == 'us':
            for t in alive:
                if t.comp['S'] == 'own' and t.s_loc == 'eu' and t.pol.accept_us and 'grant' not in t.raises:
                    t.s_loc = 'us'
                    self.book(t, P['us_offer'], 'financing', 'us_offer')
                    for n in list(t.contract):
                        t.contract.pop(n)
                    t.log[r - 1].append('Event:movedUS')

        # choose actions
        choices = {}
        for t in alive:
            acts = [a for a in t.pol.choose(self, t, r) if self.legal(t, a)]
            seen, uniq = set(), []
            for a in acts:
                if a[0] not in seen:
                    seen.add(a[0])
                    uniq.append(a)
            acts = uniq
            choices[t.i] = acts[:3]
            for a in acts[:3]:
                t.log[r - 1].append(a[0] + (('(' + str(a[1]) + ')') if len(a) > 1 else ''))

        # resolve: pivots and position moves
        for t in alive:
            for a in choices[t.i]:
                if a[0] == 'Pivot' and not t.pivoted and not t.found and t.tokens >= P['pivot_cost']:
                    self.pay(t, P['pivot_cost'], 'capex', 'pivot')
                    t.pivoted = True
                    if t.ally is not None:
                        self.teams[t.ally].ally = None
                        t.ally = None
                    for n in list(t.contract):
                        t.contract.pop(n)
                    t.set_path(a[1], rng)
                elif a[0] == 'Position':
                    if t.kind == 'inc' and t.legacy > 0 and t.tokens >= P['retire_cost'][r - 1]:
                        self.pay(t, P['retire_cost'][r - 1], 'opex', 'retire')
                        t.legacy -= 1
                        t.retired_units += 1
                        t.brownfield += 1
                        t.acted_public = True
                    elif t.kind == 'spin':
                        src = a[1]
                        amt = P['raise_amt'][src]
                        t.raises.append(src)
                        if src == 'grant' and ev == 'window':
                            amt += P['funding_window_bonus']
                        t.charge += amt * P['raise_charge'][src]
                        t.acted_public = True
                        if src == 'vc':
                            t.vc = t.vc or True  # raising again does not buy control back
                            self.book(t, amt, 'financing', 'raise:vc')
                        elif src == 'corp':
                            t.corp = True
                            self.book(t, amt, 'financing', 'raise:corp')
                        elif src == 'found':
                            t.found = True
                            self.book(t, amt, 'financing', 'raise:found')
                        elif src == 'grant':
                            t.grant_pending += amt

        # builds, allies with board firms, rents
        rent_req = {'S': [], 'C': []}
        for t in alive:
            for a in choices[t.i]:
                kind = a[0]
                if kind == 'Build':
                    k = a[1]
                    cost = self.build_cost(t, k)
                    if t.comp[k] is None and t.tokens >= cost:
                        self.pay(t, cost, 'capex', 'build:' + k)
                        t.comp[k] = 'own'
                        t.acted_public = t.acted_public or k in ('S', 'A')
                        if k == 'S':
                            t.s_loc = 'eu'
                            t.s_state = t.pol.scale_state(self, t)
                            if t.brownfield > 0 and t.kind == 'inc':
                                t.brownfield -= 1
                        if k == 'A':
                            delay = 1 if (t.route_slow and not t.tested) else 0
                            if ev == 'regdelay' and not t.tested:
                                delay += 1
                            t.a_ready = r + delay
                            if t.stance == 'ARC' and t.path not in self.standard:
                                self.standard[t.path] = t.i
                elif kind == 'Rent':
                    k = a[1]
                    if t.tokens >= P['rent_cost']:
                        rent_req[k].append(t)
                elif kind == 'Ally' and a[1] in ('P', 'S', 'A', 'C'):
                    k = a[1]
                    if t.comp[k] is None and t.tokens >= P['ally_board_cost']:
                        self.pay(t, P['ally_board_cost'], 'capex', 'partner:' + k)
                        t.comp[k] = 'ally'
                        t.n_ally_cut += 1
                        if k == 'A':
                            t.a_ready = r
                elif kind == 'Ready':
                    cost = 0 if t.cfg.get('ready_free') else P['ready_cost']
                    if t.comp['S'] == 'own' and t.s_loc is not None and t.tokens >= cost:
                        self.pay(t, cost, 'opex', 'ready')
                        t.s_state = 'warm'
                    elif t.comp['S'] == 'ally' and t.tokens >= P['ready_cost']:
                        self.pay(t, P['ready_cost'], 'opex', 'ready')
                        t.ally_s_warm = True
        for k, cap in (('S', self.slots_S), ('C', self.slots_C)):
            used = sum(1 for x in self.teams if x.comp[k] == 'rent' and x.rent_exp.get(k, 0) >= r)
            free = cap - used
            reqs = [x for x in rent_req[k] if not (x.comp[k] == 'rent' and x.rent_exp.get(k, 0) >= r)]
            renew = [x for x in rent_req[k] if x not in reqs]
            for x in renew:  # renewing an active rental keeps the slot
                self.pay(x, P['rent_cost'], 'opex', 'rent:' + k)
                x.rent_exp[k] = r + 1
            rng.shuffle(reqs)
            for x in reqs:
                if free > 0 and x.comp[k] in (None, 'rent'):
                    self.pay(x, P['rent_cost'], 'opex', 'rent:' + k)
                    x.comp[k] = 'rent'
                    x.rent_exp[k] = r + 1
                    free -= 1
                else:
                    x.log[r - 1].append('RentFailed')

        # team alliances
        offers = [(t, a[1]) for t in alive for a in choices[t.i] if a[0] == 'Ally' and isinstance(a[1], int)]
        for t, j in offers:
            o = self.teams[j]
            if t.ally is None and o.ally is None and not o.failed and not t.corp and not o.corp and o.pol.accept_ally(self, o, t):
                t.ally, o.ally = o.i, t.i
                t.log[r - 1].append('Allied')
                o.log[r - 1].append('AlliedWith')

        # bids: only for a need the team's pathway serves
        bids = {}
        for t in alive:
            for a in choices[t.i]:
                if a[0] == 'Bid':
                    n, amt = a[1], a[2]
                    if n in t.needs and n in self.holders and n not in self.landed and n not in t.contract and self.eu_S(t, r) and t.tokens >= amt \
                            and not (P['one_contract'] and t.contract):
                        bids.setdefault(n, []).append((amt, rng.random(), t))
        for n, lst in bids.items():
            lst.sort(key=lambda z: (-z[0], z[1]))
            amt, _, w = lst[0]
            self.pay(w, amt, 'opex', 'bid')
            w.contract[n] = r
            w.acted_public = True
            w.log[r - 1].append('WonBid')

        # make the market: the maker holds its contract only if its pathway serves the need
        for t in alive:
            for a in choices[t.i]:
                if a[0] == 'Market':
                    n = a[1]
                    if n in self.holders or n in self.landed or t.tokens < P['mm_cost']:
                        continue
                    self.pay(t, P['mm_cost'], 'opex', 'market')
                    t.acted_public = True
                    one = n in t.cfg.get('mm_one', ())
                    if one or (t.mm_start.get(n) == r - 1):
                        self.holders.add(n)
                        self.created.add(n)
                        if n in t.needs and not (P['one_contract'] and t.contract):
                            t.contract[n] = r
                        t.log[r - 1].append('MarketMade')
                    else:
                        t.mm_start[n] = r

        # tests and scouts (information arrives at end of round)
        for t in alive:
            for a in choices[t.i]:
                if a[0] == 'Test':
                    cost = P['test_cost_spin'] if t.kind == 'spin' else P['test_cost_inc']
                    if t.tokens >= cost:
                        self.pay(t, cost, 'opex', 'test')
                        t.tested = True
                        t.band_known = True
                elif a[0] == 'Scout' and t.tokens >= P['scout_cost']:
                    self.pay(t, P['scout_cost'], 'opex', 'scout')
                    t.scouted = True
                    for o in self.teams:
                        if o.i != t.i and (o.path == t.path or set(o.needs) & set(t.needs)):
                            t.known.add(o.i)
        for t in alive:
            if t.acted_public:
                for o in self.teams:
                    if o.i != t.i and (o.path == t.path or set(o.needs) & set(t.needs)):
                        o.known.add(t.i)

        # shocks
        newly = []
        for n, v in NEEDS.items():
            if n in self.landed:
                continue
            o = v['odds'][r - 1] + self.band[n] + odds_mod.get(n, 0)
            o = max(0, min(6, o))
            if rng.randint(1, 6) <= o:
                self.landed[n] = r
                newly.append(n)
        for n in newly:
            self.payout_surge(n, r)
        for n, lr in self.landed.items():
            if lr == r - 1:
                self.payout_late(n, r)
        # platform pathway earns when anything lands
        if newly:
            customers = sum(1 for o in alive if not o.platform and self.complete(o, r))
            for t in alive:
                if t.platform and self.complete(t, r) and customers:
                    amt = self.P['platform_landing'] * customers * t.capture(P)
                    t.income += amt
                    self.book(t, amt, 'revenue', 'platform')
                    t.ready_at_landing['platform'] = 'served'

        # upkeep
        crop_users = [t for t in alive if t.crop and self.has_S(t, r) and not t.cfg.get('feed_exempt')]
        crowd = len(crop_users) >= P['crowd_threshold']
        for t in alive:
            if t.comp['S'] == 'own' and t.s_loc is not None:
                if t.s_state == 'idle':
                    self.pay(t, P['carry_idle'], 'opex', 'carry_idle')
                elif t.s_state == 'dayjob':
                    self.book(t, PATHWAYS[t.path]['dayjob'], 'revenue', 'dayjob')
                elif t.s_state == 'warm':
                    # v0.2: a warm plant earns no day job and carries its cost
                    self.pay(t, P['carry_warm'], 'opex', 'carry_warm')
            for n, rr in t.contract.items():
                if n not in self.landed or self.landed[n] > r:
                    self.book(t, P['contract_fee'], 'revenue', 'contract_fee')
            if t in crop_users:
                if crowd:
                    self.pay(t, P['crowd_cost'], 'opex', 'crowd')
                if 'food' in self.landed and self.landed['food'] <= r:
                    self.pay(t, P['food_spike'], 'opex', 'food_spike')
            if t.kind == 'inc':
                self.book(t, P['legacy_income'][r - 1] * t.legacy, 'revenue', 'legacy')
                if 'foodland' in t.cfg.get('legacy_exp', ()) and 'food' in newly:
                    self.pay(t, P['soy_hit'] * t.legacy, 'opex', 'event:soy')
            if t.grant_pending and r >= 1:
                pass
        # grants arrive at the end of the round after they were raised
        for t in alive:
            if t.grant_pending and 'grant' in t.raises and t.log[r - 1].count('Position(grant)') == 0:
                self.book(t, t.grant_pending, 'financing', 'raise:grant')
                t.grant_pending = 0
        # strings and bankruptcy
        for t in alive:
            if r == 2 and t.vc and not self.has_S(t, r):
                if P['hard_fail']:
                    t.failed, t.why = True, 'VC took control'
                else:
                    t.vc = 'control'
            if t.tokens < 0 and P['hard_fail']:
                t.failed, t.why = True, 'Ran out of cash'

    def build_cost(self, t, k):
        P = self.P
        c = P['cost_build'][k]
        if k == 'S':
            c = t.cfg.get('s_cost', c)
            if t.kind == 'inc' and t.brownfield > 0:
                c -= 1
        if k == 'A':
            c = t.cfg.get('a_cost', {}).get(t.path, c)
            std = self.standard.get(t.path)
            if std is not None and std != t.i:
                c += P['arch_std_penalty']
        if k == 'C' and t.stance == 'DIS':
            c -= P['dis_c_discount']
        return max(0, c)

    # ------------------------------------------------------------------ payouts
    def pool(self, n):
        """A made market is a bigger market, for every team that serves it, not only its maker."""
        D = NEEDS[n]['D']
        return D * (1 + self.P['mm_pool_growth']) if n in self.created else D

    def units_for(self, n, pred):
        seen, units = set(), []
        for t in self.teams:
            if t.failed or n not in t.needs or t.i in seen:
                continue
            if pred(t):
                seen.add(t.i)
                if t.ally is not None and n in self.teams[t.ally].needs:
                    seen.add(t.ally)
                    units.append((t, self.teams[t.ally]))
                else:
                    units.append((t, None))
        return units

    def weight(self, unit, n, same_path_count):
        P = self.P
        a, b = unit
        w = P['contract_weight'] if (n in a.contract or (b is not None and n in b.contract)) else 1
        if a.stance == 'IP' and a.inventor and same_path_count.get(a.path, 0) > 1:
            w *= P['ip_weight']
        return w

    def distribute(self, n, pool, units, tag):
        P = self.P
        if not units or pool <= 0:
            return
        cnt = {}
        for a, b in units:
            cnt[a.path] = cnt.get(a.path, 0) + 1
        ws = [self.weight(u, n, cnt) for u in units]
        tot = sum(ws)
        # A rival entrant on this need, since this round or earlier: cheaper, it wins the open
        # market. Mandate buyers buy European, so a unit holding this need's contract is untouched;
        # every other unit keeps only 1 - cn_take of its share.
        rival = n in self.entrants and self.entrants[n] <= self.round
        for (a, b), w in zip(units, ws):
            share = pool * w / tot
            if rival and n not in a.contract and (b is None or n not in b.contract):
                share *= 1 - P.get('cn_take', 0.75)
            members = [a] if b is None else [a, b]
            for m in members:
                s = share / len(members) * m.capture(P)
                if m.n_served > 0 and len(m.needs) > 1:
                    s *= P['multi_factor']
                if PATHWAYS[m.path].get('pull_only') and n not in m.contract:
                    s *= P['pull_open_factor']
                self.book(m, s, 'revenue', 'payout:' + n + ':' + tag)
                m.income += s
                m.ready_at_landing[n] = tag
                m.n_served += 1

    def payout_surge(self, n, r):
        units = self.units_for(n, lambda t: self.complete(t, r) and self.s_ready_now(t, r))
        self.landing_log.append((n, r, len(units)))
        self.distribute(n, self.pool(n), units, 'surge')

    def payout_late(self, n, r):
        units = self.units_for(n, lambda t: self.complete(t, r) and n not in t.ready_at_landing)
        self.distribute(n, self.pool(n) * self.P['late_share'], units, 'late')

    def reckoning(self):
        P = self.P
        r = 4
        self.round = 4
        alive = [t for t in self.teams if not t.failed]
        for t in alive:
            if t.grant_pending:
                self.book(t, t.grant_pending, 'financing', 'raise:grant')
                t.grant_pending = 0
        for n, lr in list(self.landed.items()):
            if lr == 3:
                self.payout_late(n, r)
        for n in NEEDS:
            if n not in self.landed:
                units = self.units_for(n, lambda t: self.complete(t, r))
                self.landing_log.append((n, 4, len(units)))
                self.distribute(n, self.pool(n) * P['final_share'], units, 'final')
                self.landed[n] = 4
        for t in alive:
            served_early = any(v in ('surge', 'late', 'served') for v in t.ready_at_landing.values())
            if self.complete(t, r) and (served_early or not P['market_income_needs_service']):
                inc = P['market_income'] * t.capture(P)
                self.book(t, inc, 'revenue', 'market_income')
                t.income += inc
            self.pay(t, P['strand'] * t.legacy, 'opex', 'strand')
        for t in self.teams:
            if t.charge:
                # owed to investors: no token moves during play, but it is a 2040 outflow, so the
                # ledger sums to the team's value
                t.ledger.append([4, 'financing', 'repay', -t.charge])

    def results(self):
        P = self.P
        out = []
        for t in self.teams:
            value = t.tokens - t.start - t.charge
            ok = (not t.failed) and value >= P['success_T'] and bool(t.ready_at_landing)
            out.append(dict(co=t.co, path=t.path, stance=t.stance, value=value, ok=ok, failed=t.failed, why=t.why,
                            log=t.log, ready=dict(t.ready_at_landing), pol=t.pol.key, ledger=t.ledger))
        return out


def run_world(specs, P, seed):
    rng = random.Random(seed)
    w = World(specs, P, rng)
    w.play()
    return w.results(), w
