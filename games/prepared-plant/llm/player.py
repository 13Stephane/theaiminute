"""An LLM table: a player with the same interface as policy.Policy.

The engine asks a player four things: its pathway and stance (Day 1), its
actions each round, the state of a plant it has just built, and whether to
accept another table's alliance offer. The LLM answers the first two by
reading its seat's view and picking from the legal-move menu; the last two
come from what it said in its latest round, so the engine never waits on a
model in the middle of resolving a round.
"""
from rules import COMPANIES
from seat import rules_text, view, menu, menu_text, day_one, COMPANY_NAMES

ROUND_SCHEMA_BASE = {
    "type": "object",
    "properties": {
        "estimate": {"type": "integer", "description": "Your table's chance, 0 to 100, that one of your needs lands by 2037"},
        "actions": {"type": "array", "items": {"type": "string", "enum": []},
                    "description": "Up to three action ids from the menu, at most one of each kind"},
        "plant_state": {"type": "string", "enum": ["idle", "dayjob"],
                        "description": "What a plant you build this round does until you make it Ready"},
        "accept_alliances": {"type": "boolean", "description": "Accept an alliance offer from another table this round"},
        "reason": {"type": "string", "description": "Two or three sentences: what you are doing and why"},
    },
    "required": ["estimate", "actions", "plant_state", "accept_alliances", "reason"],
    "additionalProperties": False,
}


class LLMPolicy:
    def __init__(self, co, model, persona=None, name='llm'):
        self.co = co
        self.model = model
        self.persona = persona
        self.name = name
        self.key = name
        self.accept_foreign = False
        self.accept_us = False
        self.plant_state = 'dayjob'
        self.accept = True
        self.record = []  # one entry per decision, for the game log
        self.P = None
        self._day_one()

    # ------------------------------------------------------------ prompts
    def system(self, P):
        s = rules_text(P)
        if self.persona:
            s += "\n\nHow your table thinks:\n" + self.persona.strip()
        return s

    def _day_one(self):
        from rules import DEFAULT
        self.P = DEFAULT
        c = COMPANIES[self.co]
        paths, stances = day_one(self.co)
        prompt = (f"Day 1. Your table has been dealt {COMPANY_NAMES[self.co]}, "
                  f"{'an incumbent' if c['kind'] == 'inc' else 'a spin-out'}. Seal a pathway and a stance for the game. "
                  f"Other tables will not see your pathway until you act in public.\n\nPathways open to you:\n{paths}\n\n"
                  f"Stances:\n{stances}")
        schema = {
            "type": "object",
            "properties": {
                "pathway": {"type": "string", "enum": list(c['nat'])},
                "stance": {"type": "string", "enum": ["IP", "VCH", "DIS", "ARC"]},
                "reason": {"type": "string"},
            },
            "required": ["pathway", "stance", "reason"],
            "additionalProperties": False,
        }
        a = self.model.ask(self.system(self.P), prompt, schema)
        self.path, self.stance = a['pathway'], a['stance']
        self.record.append({"round": 0, "pathway": self.path, "stance": self.stance, "reason": a.get('reason', '')})

    # ------------------------------------------------------------ engine interface
    def choose(self, w, t, r):
        items = menu(w, t, r)
        by_id = {i: a for i, a, _, _ in items}
        schema = {**ROUND_SCHEMA_BASE, "properties": {**ROUND_SCHEMA_BASE["properties"]}}
        schema["properties"]["actions"] = {**schema["properties"]["actions"],
                                           "items": {"type": "string", "enum": [i for i, *_ in items] or ["none"]}}
        prompt = (view(w, t, r) + "\n\nActions you may send this round:\n" + menu_text(items) +
                  "\n\nChoose up to three, at most one of each kind (one Build, one Ally, and so on). "
                  "Costs are charged as the round resolves; an action you cannot pay for does nothing.")
        a = self.model.ask(self.system(w.P), prompt, schema)
        picked, kinds, dropped = [], set(), []
        for i in a.get('actions', [])[:6]:
            act = by_id.get(i)
            if act is None or act[0] in kinds or len(picked) >= 3:
                dropped.append(i)
                continue
            kinds.add(act[0])
            picked.append(act)
        self.plant_state = a.get('plant_state', 'dayjob') if a.get('plant_state') in ('idle', 'dayjob') else 'dayjob'
        self.accept = bool(a.get('accept_alliances', True))
        est = a.get('estimate')
        est = max(0, min(100, int(est))) if isinstance(est, (int, float)) else None
        self.record.append({"round": r, "tokens": round(t.tokens, 2), "estimate": est, "actions": picked,
                            "labels": [lab for i, act, lab, _ in items if act in picked],
                            "dropped": dropped, "reason": a.get('reason', '')})
        return picked

    def scale_state(self, w, t):
        return self.plant_state

    def accept_ally(self, w, me, other):
        return self.accept
