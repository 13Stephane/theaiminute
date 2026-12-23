"""What one table can see and do, built from the reference engine's world.

The view holds only what that table would know at its seat: its own state, the
wall's public state, its test result if it tested, and the rivals it has seen.
It never holds another table's hidden band, sealed pathway or tokens. The menu
is every action the table may send this round, with its cost and the engine's
own legality check applied, so a model can only pick moves a human could.
"""
from rules import NEEDS, PATHWAYS, COMPANIES, STANCES

YEARS = (2029, 2033, 2037, 2040)
COMPANY_NAMES = {
    'Halvoy': 'Halvøy Nitrogen', 'Kaldvik': 'Kaldvik', 'Aldersund': 'Aldersund Pharma', 'Fjordmark': 'Fjordmark Cooperative',
    'Nodula': 'Nodula Bio', 'Grundstof': 'Grundstof Bio', 'Methanor': 'Methanor', 'Switchyard': 'Switchyard',
}
COMP_NAMES = {'P': 'Product', 'S': 'Plant', 'A': 'Approval', 'C': 'Channel'}
STANCE_NAMES = {'IP': 'Intellectual property', 'VCH': 'Value chain', 'DIS': 'Disruption', 'ARC': 'Architectural'}
NEED_SHORT = {'food': 'Food', 'nitrogen': 'Nitrogen', 'pandemic': 'Pandemic', 'medicines': 'Critical medicines',
              'aviation': 'Aviation fuel', 'water': 'Water'}


def need_name(n):
    return f"{NEED_SHORT[n]} ({NEEDS[n]['name'].lower()})"


SOURCE_NAMES = {'vc': 'venture capital', 'corp': 'a corporate partner', 'grant': 'a public grant', 'found': 'a foundation'}


def event_text(P, ev):
    return {
        'abroad': f"A plant abroad: a team without a plant may take one abroad for {P['foreign_cost']}, unless it raised a grant. "
                  f"Incumbents exposed abroad lose {P['legacy_event_hit']} per legacy unit.",
        'export': "Export controls: plants abroad are lost.",
        'gas': f"Gas price shock: nitrogen odds +1 this round. Incumbents exposed to gas lose {P['legacy_event_hit']} per legacy unit.",
        'carbon': f"Carbon price: incumbents exposed to carbon lose {P['legacy_event_hit']} per legacy unit.",
        'drought': f"Drought: food odds +1 this round. Crop-fed plants pay {P['drought_hit']}.",
        'regdelay': "Regulatory delay: an approval filed this round arrives a round later, unless the team has tested.",
        'us': f"A US offer: an EU plant may move to the US for +{P['us_offer']}, unless it raised a grant. It loses its contracts.",
        'window': f"Funding window: a grant raised this round pays {P['funding_window_bonus']} more.",
    }.get(ev, ev)


def rules_text(P):
    """The rules a player is told before the game, in the game's own numbers."""
    return f"""You play one company in The Prepared Plant, a strategy game about building bio-based capacity before a need lands.

The game runs three rounds (2029, 2033, 2037) and a reckoning in 2040. Each round your table sends up to three actions, at most one of each kind.

To serve a need a team must be complete: Product, Plant, Approval and Channel, owned, rented or got through a partner. Six needs may land. Each has public odds per round, in sixths, and a hidden band that shifts those odds by {P['band']} sixths up or down for the whole game. A Test reveals your own needs' band.

When a need lands, teams that are complete and ready share its whole pool. Ready means your own plant is warm (the Ready action; a warm plant earns no day job and costs {P['carry_warm']} a round) or, with a plant from a partner, you paid to keep it warm. One round later, teams that are complete but did not share it then split a further {int(P['late_share'] * 100)}% of the pool, ready or not. Needs that never land pay complete teams {int(P['final_share'] * 100)}% at the 2040 reckoning.

Your own plant is either idle (costs {P['carry_idle']} a round), on a day job (earns about 1 a round) or warm. Rented pieces last the round you rent them and the next, and can be renewed. To rent, the room has {P['rent_slots_S']} plant slots and {P['rent_slots_C']} channel slots, or {P['rent_slots_small']} of each with {P['rent_small_room']} tables or fewer.

Money raised by a spin-out is paid back at the end with a premium: venture capital {P['raise_charge']['vc']}x, others 1x. Incumbents earn from legacy plants early and pay {P['strand']} per legacy plant still open in 2040.

Your result: tokens at 2040 minus tokens at start minus what you owe investors. You succeed with a result of at least {P['success_T']} and at least one need served."""


def _odds_line(w, n, r):
    v = NEEDS[n]
    pub = ' · '.join(str(x) for x in v['odds'])
    return pub


def view(w, t, r):
    """The table's view at the start of round r, as plain text."""
    P = w.P
    L = []
    L.append(f"Round {r} · {YEARS[r - 1]}. Event: {event_text(P, w.deck[r - 1])}")
    L.append("")
    L.append(f"Your company: {COMPANY_NAMES[t.co]} ({'incumbent' if t.kind == 'inc' else 'spin-out'}). "
             f"Pathway: {PATHWAYS[t.path]['name']}. Stance: {STANCE_NAMES[t.stance]}.")
    L.append(f"You serve: {', '.join(need_name(n) for n in t.needs) or 'no need directly (platform)'}.")
    L.append(f"Tokens: {t.tokens:.1f} (started with {t.start}). Owed to investors at the end: {t.charge:.1f}.")
    pieces = []
    for k in t.req():
        c = t.comp[k]
        if c is None:
            s = 'missing'
        elif c == 'rent':
            s = 'rented, active' if t.rent_exp.get(k, 0) >= r else 'rented, expired'
        elif c == 'ally':
            s = 'from a partner'
        else:
            s = 'owned'
        if k == 'A' and c is not None and t.a_ready is not None and t.a_ready > r:
            s += f', arrives {YEARS[t.a_ready - 1] if t.a_ready <= 3 else 2040}'
        if k == 'S' and c == 'own':
            s += f", {t.s_state or 'idle'}" + (', abroad' if t.s_loc == 'foreign' else ', in the US' if t.s_loc == 'us' else '')
        if k == 'S' and c == 'ally':
            s += ', kept warm' if t.ally_s_warm else ', not kept warm'
        pieces.append(f"{COMP_NAMES[k]}: {s}")
    L.append("Your pieces: " + '; '.join(pieces) + ".")
    L.append(f"Complete this round: {'yes' if w.complete(t, r) else 'no'}.")
    if t.kind == 'inc':
        L.append(f"Legacy plants still open: {t.legacy}.")
    if t.ally is not None:
        L.append(f"Partner table: {COMPANY_NAMES[w.teams[t.ally].co]}.")
    if t.contract:
        L.append("Mandate contracts: " + ', '.join(need_name(n) for n in t.contract) + ".")
    if t.band_known:
        L.append("Your test result: " + '; '.join(
            f"{need_name(n)} is {'likelier' if w.band[n] > 0 else 'less likely'} than the wall says: "
            f"true odds {' · '.join(str(max(0, min(6, o + w.band[n]))) for o in NEEDS[n]['odds'])} in 6"
            for n in t.needs) + ".")
    else:
        L.append("You have not tested: you know only the public odds.")
    L.append("")
    L.append("The wall (public):")
    for n, v in NEEDS.items():
        if n in w.landed:
            st = f"landed in {YEARS[w.landed[n] - 1]}"
        else:
            st = f"public odds by round {_odds_line(w, n, r)} in 6"
        buyer = 'has a mandate buyer' if n in w.holders else 'no buyer yet'
        L.append(f"- {need_name(n)}: pool {w.pool(n):.0f}, {buyer}, {st}.")
    free_S = w.slots_S - sum(1 for x in w.teams if x.comp['S'] == 'rent' and x.rent_exp.get('S', 0) >= r)
    free_C = w.slots_C - sum(1 for x in w.teams if x.comp['C'] == 'rent' and x.rent_exp.get('C', 0) >= r)
    L.append(f"- Rental slots left: plant {free_S} of {w.slots_S}, channel {free_C} of {w.slots_C}.")
    for n, ar in sorted(getattr(w, 'entrants', {}).items(), key=lambda x: x[1]):
        take = round(100 * w.P.get('cn_take', 0.75))
        L.append(f"- A Chinese entrant arrived in {YEARS[ar - 1]} for {need_name(n)}: cheaper, it takes {take}% of what every team "
                 f"without that need's mandate contract would earn from it. Mandate buyers buy European, so contract holders keep their share.")
    L.append("")
    L.append("Other tables:")
    for o in w.teams:
        if o.i == t.i:
            continue
        facts = [('incumbent' if o.kind == 'inc' else 'spin-out')]
        if o.s_loc is not None and o.comp['S'] == 'own':
            facts.append('has its own plant')
        if o.comp['A'] == 'own' and o.a_ready is not None and o.a_ready <= r:
            facts.append('has an approval')
        if o.ally is not None:
            facts.append(f"allied with {COMPANY_NAMES[w.teams[o.ally].co]}")
        if o.contract:
            facts.append('holds a mandate contract')
        if o.i in t.known:
            facts.append(f"you know it works on {PATHWAYS[o.path]['name']} for {', '.join(need_name(n) for n in o.needs) or 'a platform'}")
        L.append(f"- {COMPANY_NAMES[o.co]}: {'; '.join(facts)}.")
    if r > 1:
        L.append("")
        L.append("Your moves so far: " + ' | '.join(f"{YEARS[i]}: {', '.join(t.log[i]) or 'none'}" for i in range(r - 1)) + ".")
    return '\n'.join(L)


def menu(w, t, r):
    """Every action the table may send this round: [(id, action, label, cost)].

    Costs are what the engine charges; an action the table cannot afford is
    still listed with its cost, because the engine only refuses it at
    resolution, as it does for a human table."""
    P = w.P
    out = []

    def add(a, label, cost):
        if w.legal(t, a):
            out.append((f"A{len(out) + 1}", a, label, cost))

    o_ally = w.teams[t.ally] if t.ally is not None else None

    def have(k):
        return w.has(t, k, r) or (o_ally is not None and w.has(o_ally, k, r))

    if not t.tested:
        add(('Test',), "Test: learn whether your needs are likelier or less likely than the wall says",
            P['test_cost_spin'] if t.kind == 'spin' else P['test_cost_inc'])
    if not t.scouted:
        add(('Scout',), "Scout: learn which tables work on your pathway or your needs", P['scout_cost'])
    for k in t.req():
        if t.comp[k] is None:
            add(('Build', k), f"Build your own {COMP_NAMES[k]}", w.build_cost(t, k))
            add(('Ally', k), f"Get {COMP_NAMES[k]} from a board firm (it takes a cut of what you earn)", P['ally_board_cost'])
        if k in ('S', 'C') and (t.comp[k] is None or t.comp[k] == 'rent'):
            renew = t.comp[k] == 'rent' and t.rent_exp.get(k, 0) >= r
            add(('Rent', k), f"{'Renew' if renew else 'Rent'} a {COMP_NAMES[k]} slot for one round", P['rent_cost'])
    if (t.comp['S'] == 'own' and t.s_loc is not None and t.s_state != 'warm') or (t.comp['S'] == 'ally' and not t.ally_s_warm):
        add(('Ready',), "Ready: keep the plant warm from now on, so it can serve the day a need lands",
            0 if (t.cfg.get('ready_free') and t.comp['S'] == 'own') else P['ready_cost'])
    for n in t.needs:
        if n in w.landed:
            continue
        if n in w.holders and n not in t.contract and not (P['one_contract'] and t.contract):
            for amt in (1, 2, 3):
                add(('Bid', n, amt), f"Bid {amt} for the {need_name(n)} mandate contract (needs a plant in the EU; highest bid wins)", amt)
        if n not in w.holders:
            add(('Market', n), f"Make the {need_name(n)} market: two rounds of work, then a buyer and a pool 50% bigger for every team that serves it", P['mm_cost'])
    if t.ally is None and not t.corp:
        for j in sorted(t.known):
            o = w.teams[j]
            if o.failed or o.ally is not None or o.corp:
                continue
            add(('Ally', j), f"Offer an alliance to {COMPANY_NAMES[o.co]}: pool your pieces and share what you earn", 0)
    if t.kind == 'inc' and t.legacy > 0:
        add(('Position', 'retire'), "Close one legacy plant now (it stops earning and stops costing at 2040)", P['retire_cost'][r - 1])
    if t.kind == 'spin':
        for src in ('vc', 'corp', 'grant', 'found'):
            if src not in t.raises:
                amt = P['raise_amt'][src]
                owe = amt * P['raise_charge'][src]
                when = 'next round' if src == 'grant' else 'now'
                add(('Position', src), f"Raise {amt} from {SOURCE_NAMES[src]}, paid {when}; you owe {owe:.1f} at the end", 0)
    if r > 1 and not t.pivoted:
        for p in COMPANIES[t.co]['nat']:
            if p != t.path:
                add(('Pivot', p), f"Pivot to {PATHWAYS[p]['name']}: your pieces reset", P['pivot_cost'])
    return out


def menu_text(items):
    return '\n'.join(f"{i}: {label} (cost {cost:g})" for i, a, label, cost in items)


def day_one(co):
    """The Day 1 choice: pathway and stance, with what each means."""
    c = COMPANIES[co]
    paths = '\n'.join(f"- {p}: {PATHWAYS[p]['name']}, serves {', '.join(need_name(n) for n in PATHWAYS[p]['needs']) or 'no need directly'}; "
                      f"you already own: {', '.join(COMP_NAMES[k] for k in c['own'].get(p, '')) or 'nothing'}"
                      for p in c['nat'])
    stances = '\n'.join([
        "- IP (Intellectual property): you license and partner; you may not build your own Plant or Channel, nor partner for the Product. Partners take a smaller cut if you invented the pathway.",
        "- VCH (Value chain): you build and partner; you may not rent a Plant or get one from a partner.",
        "- DIS (Disruption): you build or rent, and your Channel costs 1 less; no partners of any kind.",
        "- ARC (Architectural): you build everything yourself, no renting and no partners; you keep all you earn, and the first to file an approval on a pathway sets the standard others pay to follow.",
    ])
    return paths, stances
