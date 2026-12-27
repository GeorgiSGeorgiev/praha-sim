"""xXx (2002): the tray on Radnické schody, Gibbons on Charles Bridge. (The race of the car and the boat on Rašínovo
nábřeží is a chase of its own: film_sets.py `river`.)

Research: docs/film-shoots.md D, data/curated/film_scenes.B.yaml and film_scenes.D.yaml.
"""

from __future__ import annotations

from .kit import AIM, DUCK, HANDS, POINT, RUN, STAND, WALK, a, crowd, still

FILM = "film-xxx-2002"
DAY = {"night": 0}
FRAMES = {
    # the steps: +x goes down with them
    f"{FILM}@radnicke-schody": ((50.088867, 14.395566), 159.0, None),
    f"{FILM}@charles-bridge": ((50.08655, 14.4111), 283.0, None),
}
BOX = {
    "tuberail": (-0.1, 0.1, -0.1, 0.1),
    "lookout": (-0.45, 0.45, -0.5, 1.2),
}
FLAT = set()
ENTERED = {"tuberail"}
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
        "view": (8.2, -2.4, 1.5, -4.0, 1.1, 2.3),
        "things": [
            ("tuberail", -8.4, 1.7, 0),
            ("mat", 3.6, 1.5, 0),
            ("camera", 6.6, 1.6, 184),
        ],
        "movers": [
            {"name": "tray", "color": 15, "steps": [
                [0, -8.2, 1.7, 0, STAND, RAIL], [2.6, -8.2, 1.7, 0, STAND, RAIL], [6.2, 0.7, 1.7, 0, STAND, RAIL],
                [6.8, 2.6, 1.6, 0, STAND, 0.25],
            ]},
        ],
        "acts": [
            a("Xander Cage", "fur",
              (0, -8.2, 1.7, 0, STAND, RAIL + 0.04), (2.6, -8.2, 1.7, 0, HANDS, RAIL + 0.04), (6.2, 0.7, 1.7, 0, HANDS, RAIL + 0.04),
              (6.9, 2.8, 1.6, 0, DUCK, 0.2), (8.2, 2.8, 1.6, None, RUN, 0.2), (10.5, 5.6, -2.4, None, STAND, 0.0), gone=True),
            a(None, "waiter", (0, -9.4, 0.4, 0, STAND), (3, -9.4, 0.4, 0, POINT)),
            a(None, "thug", (0, -7.0, 0.3, 0, STAND), (3.4, -7.0, 0.3, 20, AIM)),
            a(None, "thug", (0, -8.2, 0.2, 0, STAND), (3.2, -8.2, 0.2, None, RUN), (6.0, -3.0, -0.6, 10, AIM)),
        ],
        "cues": [(4.4, "shot", -6.4, 0.5, 1.4, 0.3), (6.6, "shot", -2.4, -0.4, 1.4, 0.3)],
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
              (0, 2.2, -2.6, 90, STAND), (1.4, 2.2, -2.6, None, WALK), (3, 2.6, -0.2, 60, STAND), (9, 2.6, -0.2, 90, STAND),
              (15, 2.6, -0.2, 120, STAND), (20, 2.6, -0.2, 120, POINT)),
            a(None, "soldier", (0, 3.8, -0.5, 80, STAND), (7, 3.8, -0.5, 80, POINT), (11, 3.8, -0.5, 100, STAND)),
            still("soldier", 1.2, -0.8, 100),
            still("soldier", 7.0, -1.0, 80),
            *crowd("winterfolk", (9.6, -1.0, 95), (10.6, -0.8, 85), (-0.6, -0.4, 80)),
        ],
        "cues": [],
    },
}  # fmt: skip
