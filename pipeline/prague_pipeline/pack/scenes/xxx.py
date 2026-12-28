"""xXx (2002): the tray on Radnické schody, Gibbons on Charles Bridge. (The race of the car and the boat on Rašínovo
nábřeží is a chase of its own: film_sets.py `river`.)

Research: docs/film-shoots.md D, data/curated/film_scenes.B.yaml and film_scenes.D.yaml.
"""

from __future__ import annotations

from .kit import AIM, DUCK, JUMP, POINT, RIDE, RUN, STAND, WALK, a, crowd, still

FILM = "film-xxx-2002"
DAY = {"night": 0}
FRAMES = {
    # the steps: +x goes down with them
    f"{FILM}@radnicke-schody": ((50.088867, 14.395566), 159.0, None),
    f"{FILM}@charles-bridge": ((50.08655, 14.4111), 283.0, None),
}
BOX = {
    "lookout": (-0.45, 0.45, -0.5, 1.2),
}
FLAT = set()
ENTERED = set()
ON_WALL = set()
RAIL = 0.98  # the top of the rail over the steps beside it


def boat(*steps):
    """On the river, over eight metres below the bridge."""
    return {"name": "ahab", "color": 0, "steps": [[t, x, z, None, STAND, -8.3] for t, x, z in steps]}


SCENES = {
    f"{FILM}@radnicke-schody": {
        "key": "tray",
        "len": 14,
        "needs": DAY,
        "view": (6.0, -1.6, 1.5, -4.0, 1.3, 2.4),
        # the street there is a stair of wide low steps; the crew's rail runs down it on posts
        "stairs": [(-10.5, 0.0, 0, 18.75, 4.6, 0.75)],
        "rails": [(-8.9, 1.7, 0.6, 1.7, RAIL)],
        "things": [
            ("camera", 6.6, 1.6, 184),
        ],
        "movers": [
            {"name": "tray", "color": 15, "steps": [
                [0, -8.5, 1.7, 0, RIDE], [3.0, -8.5, 1.7, 0, RIDE], [4.0, -8.0, 1.7, 0, RIDE], [5.0, -6.5, 1.7, 0, RIDE],
                [5.8, -4.5, 1.7, 0, RIDE], [6.4, -2.5, 1.7, 0, RIDE], [7.05, 0.2, 1.7, 0, JUMP], [7.6, 2.3, 2.0, 70, STAND],
            ]},
        ],
        "acts": [
            # on the tray from the start; it takes him faster and faster; off at the end, the knees take it, on he runs
            a("Xander Cage", "fur",
              (0, -8.5, 1.7, 0, RIDE, 0.03), (3.0, -8.5, 1.7, 0, RIDE, 0.03), (4.0, -8.0, 1.7, 0, RIDE, 0.03),
              (5.0, -6.5, 1.7, 0, RIDE, 0.03), (5.8, -4.5, 1.7, 0, RIDE, 0.03), (6.4, -2.5, 1.7, 0, RIDE, 0.03),
              (7.05, 0.2, 1.7, 0, JUMP, 0.03), (7.75, 3.2, 1.3, 0, DUCK), (8.6, 3.2, 1.3, None, RUN),
              (10.6, 5.6, -2.4, None, STAND), gone=True),
            a(None, "waiter", (0, -9.6, 0.4, 0, STAND), (3, -9.6, 0.4, 0, POINT)),
            a(None, "thug", (0, -7.4, 0.3, 0, STAND), (3.6, -7.4, 0.3, 20, AIM), (8.6, -7.4, 0.3, 10, STAND)),
            a(None, "thug", (0, -8.6, 0.2, 0, STAND), (3.2, -8.6, 0.2, None, RUN), (5.8, -3.4, -0.7, 20, AIM),
              (9.8, -3.4, -0.7, 0, STAND)),
        ],
        # (all of them miss: the rail behind him, the step where he was)
        "shots": [
            (5.0, 2, -1, -7.3, 1.7, 0.93, "metal"), (5.7, 2, -1, -5.7, 1.7, 0.93, "metal"),
            (6.5, 3, -1, -3.4, 1.7, 0.93, "metal"), (7.2, 3, -1, -0.6, 1.8, 0.93, "metal"), (8.3, 3, -1, 2.3, 0.6, 0.03, "stone"),
        ],
        "cues": [],
    },
    f"{FILM}@charles-bridge": {
        "key": "lookout",
        "len": 24,
        "needs": DAY,
        "view": (-4.8, -5.6, 1.9, 3.2, 0.0, 1.6),
        "things": [
            ("lookout", 5.4, -0.4, 90),
            ("camera", -1.8, -5.6, 38),
        ],
        "movers": [boat((0, 95, 44), (4, 95, 44), (17, -60, 40), (24, -140, 38))],
        "acts": [
            a("Augustus Gibbons", "gibbons",
              (0, 2.2, -2.6, 90, STAND), (1.4, 2.2, -2.6, None, WALK), (3, 2.6, -0.2, 80, STAND), (4.5, 2.6, -0.2, 90, POINT),
              (10, 2.6, -0.2, 90, STAND), (13, 2.6, -0.2, 110, POINT), (20.5, 2.6, -0.2, 120, STAND),
              # (field glasses in both hands: with them POINT is a look through them)
              items=((0, 60, "binoculars"),)),
            a(None, "soldier", (0, 3.8, -0.5, 80, STAND), (7, 3.8, -0.5, 80, POINT), (11, 3.8, -0.5, 100, STAND)),
            still("soldier", 1.2, -0.8, 100),
            still("soldier", 7.0, -1.0, 80),
            *crowd("winterfolk", (9.6, -1.0, 95), (10.6, -0.8, 85), (-0.6, -0.4, 80)),
        ],
        "cues": [],
    },
}  # fmt: skip
