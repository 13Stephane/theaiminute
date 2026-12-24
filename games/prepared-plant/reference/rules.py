"""The Prepared Plant: rules v0.2 as data (v0.1: warm plant free, band 1, late share 0.75, pools 18/22/11/9/8/12). Every number here is a calibration parameter."""

# Needs: odds in sixths per round (R1=2029, R2=2033, R3=2037); D = surge pool in tokens.
# A need whose market a team made pays D * (1 + mm_pool_growth) to everyone it serves.
NEEDS = {
    'food':      dict(name='Maize breadbasket failure', odds=[0, 2, 3], D=23, mandate=False),
    'nitrogen':  dict(name='Gas price shock', odds=[1, 2, 3], D=29, mandate=False),
    'pandemic':  dict(name='Pandemic surge', odds=[0, 1, 2], D=14, mandate=True),
    'medicines': dict(name='Critical medicines shortage', odds=[1, 2, 3], D=12, mandate=True),
    'aviation':  dict(name='Aviation fuel mandate step', odds=[1, 2, 3], D=10, mandate=True),
    'water':     dict(name='Drought and pollutant limits', odds=[0, 2, 3], D=16, mandate=False),
}

PATHWAYS = {
    'P1':  dict(name='Fermentation feed protein', needs=['food'], crop=True, slow=0.5, dayjob=1),
    'P2':  dict(name='Crop-resilience biologicals', needs=['food'], crop=True, slow=0.4, dayjob=1),
    'P3':  dict(name='Biological nitrogen fixation', needs=['nitrogen'], crop=True, slow=0.5, dayjob=1),
    'P4':  dict(name='Flexible biomanufacturing', needs=['pandemic', 'medicines'], crop=False, slow=0.3, dayjob=1),
    'P5':  dict(name='New antimicrobials', needs=['medicines'], crop=False, slow=0.6, dayjob=0, pull_only=True),
    'P6':  dict(name='Bio-based platform molecules', needs=['medicines'], crop=True, slow=0.3, dayjob=1),
    'P7':  dict(name='Industrial enzymes', needs=['aviation'], crop=False, slow=0.2, dayjob=1),
    'P8':  dict(name='Bio-based aviation fuel', needs=['aviation'], crop=True, slow=0.3, dayjob=1),
    'P9':  dict(name='Micropollutant removal', needs=['water'], crop=False, slow=0.5, dayjob=1),
    'P10': dict(name='AI-designed strains as a service', needs=[], crop=False, slow=0.0, dayjob=1, platform=True),
}

COMPANIES = {
    'Halvoy':     dict(kind='inc', nat=['P3', 'P2', 'P1'], own={'P3': 'C', 'P2': 'C', 'P1': 'C'},
                       a_cost={'P3': 1, 'P2': 1, 'P1': 1}, legacy_exp=('gas',)),
    'Kaldvik':    dict(kind='inc', nat=['P7', 'P8'], own={'P7': 'C', 'P8': 'C'},
                       s_cost=3, a_cost={'P7': 1, 'P8': 1}, legacy_exp=('carbon',)),
    'Aldersund':  dict(kind='inc', nat=['P4', 'P5'], own={'P4': 'A', 'P5': 'AC'},
                       legacy_exp=('abroad',)),
    'Fjordmark':  dict(kind='inc', nat=['P1', 'P2', 'P3'], own={'P1': 'C', 'P2': 'C', 'P3': 'C'},
                       mm_one=('food',), legacy_exp=('foodland',)),
    'Nodula':     dict(kind='spin', nat=['P3', 'P2'], own={'P3': 'P', 'P2': 'P'}),
    'Grundstof':  dict(kind='spin', nat=['P9', 'P2'], own={'P9': 'P', 'P2': 'P'}),
    'Methanor':   dict(kind='spin', nat=['P1'], own={'P1': 'P'}, noncrop=True),
    'Switchyard': dict(kind='spin', nat=['P4', 'P9'], own={'P4': 'P', 'P9': 'P'}, no_ip=('P4', 'P9')),
}

INCUMBENTS = [c for c, v in COMPANIES.items() if v['kind'] == 'inc']
SPINOUTS = [c for c, v in COMPANIES.items() if v['kind'] == 'spin']

DEFAULT = dict(
    start_inc=9, start_spin=7,
    legacy_units=2, legacy_income=[1, 1, 0], strand=2, retire_cost=[0, 1, 2], legacy_event_hit=1, soy_hit=2,
    cost_build=dict(P=2, S=4, A=2, C=2),
    rent_cost=2, rent_slots_S=3, rent_slots_C=2,
    rent_small_room=4, rent_slots_small=1,  # up to this many tables, one plant line and one channel line
    test_cost_inc=0, test_cost_spin=0, scout_cost=1, ready_cost=1, pivot_cost=2,
    mm_cost=1, mm_pool_growth=0.5, contract_fee=2, contract_weight=3, band=2,
    carry_idle=2, carry_warm=1, crowd_threshold=4, crowd_cost=1, food_spike=1, drought_hit=1,
    ally_cut=0.15, ally_cut_ip=0.05, ally_board_cost=1, corp_cut=0.15, cap_floor=0.2,
    arch_capture=1.0, arch_std_penalty=2, ip_weight=2.0, multi_factor=0.5, dis_c_discount=1,
    late_share=0.35, final_share=0.4, market_income=2, market_income_needs_service=True, platform_landing=0.5,
    pull_open_factor=1.0,
    raise_amt=dict(vc=5, corp=3, grant=3, found=2), raise_charge=dict(vc=1.3, corp=1.0, grant=1.0, found=1.0),
    funding_window_bonus=1, us_offer=2, foreign_cost=1,
    success_T=1, vc_control_cut=0.3, hard_fail=False, one_contract=True,
    eur_per_token=25, discount_rate=0.08,  # the ledger in euros (millions per token) and its NPV; no effect on play
)


def rent_slots(P, tables):
    """Plant and channel lines to rent in a room of this many tables."""
    if tables <= P['rent_small_room']:
        return P['rent_slots_small'], P['rent_slots_small']
    return P['rent_slots_S'], P['rent_slots_C']


STANCES = ['IP', 'VCH', 'DIS', 'ARC']  # intellectual property, value chain, disruption, architectural
EVENTS = ['abroad', 'export', 'gas', 'carbon', 'drought', 'regdelay', 'us', 'window']
ACTIONS = ['Build', 'Rent', 'Test', 'Scout', 'Bid', 'Ally', 'Market', 'Ready', 'Position', 'Pivot']
