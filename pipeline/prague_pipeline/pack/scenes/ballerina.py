"""Ballerina (2025): the round door on the quay, the crash below the National Theatre, the screen of the New Stage.

Research: docs/film-shoots.md, data/curated/film_scenes.C.yaml. The hoop, the lit disc, the canopy and the carpet
stood on the quay (picture from the shoot); the real round window in the embankment wall is part of the city.
"""

from __future__ import annotations

import math

from .kit import (
    AIM,
    BENT,
    BLACK,
    CHAMPAGNE,
    DENT_F,
    DENT_LEFT,
    DENT_RIGHT,
    DUCK,
    FALL,
    FIGHT,
    JUMP,
    POINT,
    RUN,
    SHATTER,
    SIT,
    SKID,
    STAND,
    WALK,
    a,
    car,
    crowd,
    lit,
    still,
)

RED, WARM, COLD, AMBER, TEAL = 0xFF1E1E, 0xFFC27A, 0xBFD8FF, 0xFF9A3A, 0x2C8C9C
# how the two cars go on after the blow, locked together: seconds, x, the way the pushed one looks
PUSH = [(3.7, -3.2, 92), (4.1, -1.95, 94), (4.6, -0.7, 93), (5.2, 0.4, 91), (5.8, 1.0, 89), (6.3, 1.2, 88)]
FILM = "film-ballerina-2025"

FRAMES = {
    f"{FILM}@rasinovo-naplavka": ((50.07275, 14.41380), 266.0, "bank"),
    # the sunken street between the theatre and the piazzetta: the camera at its south end looks north
    f"{FILM}@divadelni": ((50.08100, 14.413846), 180.0, None),
    f"{FILM}@nova-scena": ((50.08136, 14.41433), 0.0, "house"),
}

BOX = {
    "hoop": (-0.3, 0.3, -3.2, 3.2),
    "goldpane": (-0.2, 0.2, -2.7, 2.7),
    "porch": (-1.7, 1.7, -2.2, 2.2),
    "lectern": (-0.35, 0.35, -0.6, 0.6),
    "riverlamp": (-0.3, 0.3, -0.3, 0.3),
    "blackair": (-1.1, 1.1, -1.1, 1.1),
    "debris": (-0.1, 0.1, -0.1, 0.1),
    "yellowcab": (-2.75, 2.75, -1.0, 1.0),
    "bluescreen": (-1.6, 0.5, -3.6, 3.6),
    "nysign": (-0.2, 0.2, -0.5, 1.2),
    "hydrant": (-0.2, 0.25, -0.2, 0.2),
    "canlid": (-0.1, 0.1, -0.1, 0.1),
    "newsbox": (-0.25, 0.25, -0.3, 0.3),
    "bags": (-0.4, 0.75, -0.9, 0.9),
    "ashcan": (-0.3, 0.3, -0.3, 0.3),
    "steampipe": (-0.4, 0.4, -0.4, 0.4),
    "swanscreen": (-0.2, 0.3, -5.2, 5.2),
    "postercase": (-0.2, 0.2, -0.7, 0.7),
}
FLAT = {"debris"}
ENTERED = {"porch", "hoop"}
ON_WALL = {"goldpane", "hoop", "swanscreen"}

SCENES = {
    f"{FILM}@rasinovo-naplavka": {
        "key": "door",
        "view": (9.6, -9.6, 1.9, 0.6, 2.6, 2.35),
        "len": 26,
        "needs": {"night": 1, "season": "winter"},
        "things": [
            ("goldpane", 0.42, 0, 0),
            ("hoop", 1.35, 0, 0),
            *[("runner", 2.1 + 0.6 * k, 0, 0) for k in range(8)],
            ("porch", 2.6, 5.9, 0),
            ("lectern", 2.2, 5.1, 0),
            ("blackair", 1.7, 9.6, 0),
            ("riverlamp", 10.2, -8.5, 0),
            ("riverlamp", 10.2, 0.8, 0),
            ("riverlamp", 12.2, 9.0, 0),
            *[("slush", x, z, k * 50, {"size": 0.5 + 0.2 * (k % 3)}) for k, (x, z) in enumerate(
                [(0.9, -5.0), (0.8, -7.2), (0.9, -9.4), (0.8, 4.2), (9.9, -4.4), (10.0, 5.2), (0.9, 8.0), (9.8, 13)]
            )],
            ("camera", 8.0, -9.0, 132),
        ],
        "acts": [
            a("Eve Macarro", "eve",
              (0, 7.6, -6.4, 90, STAND), (2, 7.6, -6.4, None, WALK), (7, 7.0, -0.2, None, WALK),
              (11, 2.6, 0.3, 90, POINT), (15, 2.6, 0.3, 180, STAND), (17.5, 2.6, 0.3, None, WALK),
              (19.5, 0.95, 0.0, 180, STAND)),
            a("Prague Concierge", "concierge", (0, 2.4, 1.75, 0, STAND), (11.5, 2.4, 1.75, -80, POINT), (15, 2.4, 1.75, -60, STAND)),
            still("doorman", 1.7, 5.1, 0),
            still("doorman", 2.0, -1.8, 10),
            a(None, "guest", (0, 5.4, 4.6, 200, STAND), (4, 5.4, 4.6, None, WALK), (8, 4.4, 1.9, 190, STAND)),
        ],
        "movers": [car("saloon", BLACK, (0, 10.8, 21.5, -90), (1.5, 10.8, 21.5, -90), (7.5, 10.0, 8.4, -94))],
        "swaps": [
            (15.5, "goldpane", None, 0.42, 0, 0),
            (15.5, None, "goldpane", 0.42, 0, 68),
        ],
        "cues": [(11.6, "gleam", 2.5, 1.1, 1.25, 2.2)],
        "lights": [
            *[lit("ball", 1.55, 3.0 * math.cos(k * math.pi / 6), 2.5 + 2.6 * math.sin(k * math.pi / 6), 2.6, 2.6, RED, 0.3)
              for k in range(12)],
            lit("ball", 0.8, 0, 2.4, 1.6, 1.8, 0xFFB050, 0.35),
            lit("pool", 2.6, 0, 0.05, 9, 8, RED, 0.6),
            lit("pool", 2.2, 0, 0.06, 4, 5, WARM, 0.4),
            lit("ball", 2.6, 5.9, 2.9, 3.6, 1.6, COLD, 0.9),
            lit("pool", 2.6, 5.9, 0.05, 6.5, 6.5, COLD, 0.55),
            lit("ball", 2.2, 5.1, 1.25, 1.6, 1.2, WARM, 0.8),
            lit("wall", 0.4, 6.2, 2.4, 6, 4.4, COLD, 0.16),
            *[q for z in (-8.5, 0.8, 10.0) for q in (
                lit("ball", 10.0, z, 3.9, 2.2, 1.9, WARM, 0.5), lit("pool", 9.6, z, 0.05, 7, 7, WARM, 0.45))],
            lit("wall", 0.3, -7.5, 3.2, 9, 7, 0x3A5C9A, 0.22),
            lit("wall", 0.3, 11.5, 3.2, 9, 7, 0x3A5C9A, 0.22),
        ],
    },
    # the lane between the theatre and the New Stage is New York for a night: what the crew can carry there, no more
    f"{FILM}@divadelni": {
        "key": "newyork",
        "view": (7.5, 1.75, 3.0, 0.3, -0.2, 0.6),
        "len": 25,
        "needs": {"night": 1},
        "shut": ["Divadelní"],
        "things": [
            ("bluescreen", -14.2, -0.6, 0),
            ("yellowcab", -9.8, 2.75, 180),
            ("nysign", 3.4, 2.75, 0),
            ("hydrant", -1.9, 3.2, -90),
            ("ashcan", 4.5, 2.5, 0),
            ("bags", -3.6, 3.5, -90),
            ("newsbox", -5.6, 3.5, -90),
            ("steampipe", -9.2, -1.2, 0),
            ("camera", 10.4, 1.9, 190),
        ],
        # she swings the car round across the lane; a black one runs into its right side and pushes it down the
        # street, she hangs in the open door on the other side and shoots back through the cabin
        "movers": [
            car("coupe", CHAMPAGNE, (0, -5.0, -0.6, 25, SKID), (1.9, -5.0, -0.6, 25, SKID), (2.3, -4.85, -0.4, 36, SKID),
                (2.6, -4.65, -0.12, 50, SKID), (2.9, -4.4, 0.12, 67, SKID), (3.15, -4.25, 0.28, 80, SKID), (3.4, -4.2, 0.35, 88, SKID),
                *[(t, x, 0.34, h, SKID) for t, x, h in PUSH],
                hit=(3.4, DENT_RIGHT | SHATTER | BENT, -1)),
            car("opendoor", CHAMPAGNE, *[(t, x, 0.34, h, SKID) for t, x, h in PUSH], seen=(3.75, 60), part="coupe"),
            car("suv", BLACK, (0, -11.0, 0.6, 0), (1.7, -11.0, 0.6, 0), (2.3, -10.3, 0.58, 0), (2.9, -9.0, 0.5, 0), (3.4, -7.42, 0.4, 0),
                *[(t, x - 3.2, 0.36, 0, SKID) for t, x, h in PUSH],
                hit=(3.4, DENT_F | SHATTER, 0)),
            # one that is over already: black, on its roof beside the wall
            car("saloon", BLACK, (0, 7.3, -2.05, 177, SKID), hit=(-9, DENT_LEFT | SHATTER | 2 * BENT, 1), roll=(-9, -8, 1)),
        ],
        "acts": [
            a("Eve Macarro", "eve",
              (0, -4.9, -0.7, 25, SKID), (1.9, -4.9, -0.7, 25, SKID), (3.4, -4.0, 0.2, 40, SKID),
              *[(t, x + 0.98, 0.1, 40, SKID) for t, x, h in PUSH],
              (6.9, 2.5, 0.5, None, RUN), (7.3, 2.75, 1.5, 180, DUCK), (8.7, 2.75, 1.5, 180, AIM), (10.5, 2.75, 1.5, 180, DUCK),
              (10.8, 2.75, 1.5, None, RUN), (11.6, 3.75, 1.75, 60, DUCK), (12.3, 3.75, 1.75, -100, FIGHT), (20.2, 3.75, 1.75, -100, STAND),
              items=((3.8, 11.6, "gun"), (11.95, 60, "binlid")), inside=(0, 3.8)),
            # the two in the black car shoot through its windscreen, then from beside it
            a(None, "cultist", (0, -10.7, 1.0, 0, SIT), (1.7, -10.7, 1.0, 0, SIT), (2.9, -8.7, 0.9, 0, SIT), (3.4, -7.1, 0.8, 0, AIM),
              *[(t, x - 2.9, 0.76, 0, AIM) for t, x, h in PUSH],
              (6.9, -1.9, 1.75, 0, DUCK), (7.8, -1.6, 1.85, 0, AIM), (9.9, -1.6, 1.85, 0, DUCK), (10.7, -1.6, 1.85, None, RUN),
              (11.35, -0.5, 1.8, None, JUMP), (12.3, 2.85, 1.0, None, WALK), (12.75, 3.4, 0.5, 80, FIGHT),
              items=((3.9, 10.9, "gun"),), inside=(0, 6.8)),
            a(None, "cultist", (0, -10.7, 0.1, 0, SIT), (1.7, -10.7, 0.1, 0, SIT), (2.9, -8.7, 0.1, 0, SIT), (3.4, -7.1, 0.0, 0, AIM),
              *[(t, x - 2.9, -0.04, 0, AIM) for t, x, h in PUSH],
              (6.9, -1.5, -1.2, 0, DUCK), (7.9, -1.4, -1.2, 0, AIM), (9.75, -1.4, -1.2, 0, FALL), inside=(0, 6.8)),
        ],
        "shots": [
            # while they slide: through the cabin into the windscreen, and back over the roof
            (4.15, 1, -1, -1.75, 0.0, 1.35, "metal"), (4.45, 0, -1, -3.45, 0.4, 1.2, "glass"), (4.75, 2, -1, -0.5, -0.7, 1.12, "glass"),
            (5.0, 0, -1, -2.25, 0.2, 1.25, "glass"), (5.35, 1, -1, 0.5, 0.35, 1.35, "metal"), (5.7, 0, -1, -1.45, 0.4, 1.2, "glass"),
            (5.95, 2, -1, 1.0, -0.9, 1.1, "glass"),
            (8.1, 1, -1, 1.5, 1.8, 0.9, "metal"), (8.5, 2, -1, 1.1, 0.4, 1.33, "metal"), (9.1, 0, -1, -0.35, -0.75, 0.98, "metal"),
            (9.4, 1, -1, 1.7, 2.1, 0.86, "metal"), (9.7, 0, 2, 0, 0, 0, "person"), (10.2, 0, -1, -0.2, 1.55, 0.9, "metal"),
        ],
        "fights": [
            # the lid of the dustbin she crouched beside: his fist meets it, then he does, twice; the second time he stays down
            (13.3, 1, 0, "cross", "blocks"), (14.3, 0, 1, "hook", "takes"), (15.3, 1, 0, "round", "ducks"),
            (16.3, 0, 1, "frontkick", "takes"), (17.5, 1, 0, "hook", "blocks"), (18.6, 0, 1, "hook", "drops"),
        ],
        "cues": [(0, "steam", -9.2, -1.2, 2.1, 60), (3.5, "smoke", -2.6, 1.6, 0.25, 3), (4.2, "smoke", -0.6, -1.3, 0.25, 3),
                 (5.6, "smoke", 0.05, 0.4, 0.95, 40)],
        "swaps": [(11.95, "canlid", None, 4.02, 2.2, -148), (3.45, None, "debris", -4.9, -0.7, 20), (3.45, None, "debris", -4.4, 1.2, 130), (3.5, None, "debris", -3.4, 0.2, 250)],
        "lights": [
            lit("pool", -3, 0, 0.05, 14, 7, TEAL, 0.6),
            lit("pool", 5, 0, 0.05, 12, 7, TEAL, 0.45),
            lit("ball", -9, 0, 4.0, 12, 8, TEAL, 0.25),
            lit("ball", 3.4, -2.2, 3.0, 8, 3.6, 0x8FB8DC, 0.2),
            lit("pool", -9, 0, 0.05, 10, 7, 0xBFD8FF, 0.35),
            lit("ball", 3.2, 2.3, 3.9, 1.6, 1.4, 0xCFE4FF, 0.5),
            lit("pool", 2.6, 2.4, 0.06, 8, 6, 0xCFE4FF, 0.55),
        ],
    },
    f"{FILM}@nova-scena": {
        "key": "swan",
        "view": (15.5, 9.5, 2.0, 0.5, -0.4, 4.6),
        "len": 22,
        "needs": {"night": 1},
        "things": [
            ("swanscreen", 1.7, 0, 0, {"y": 4.7, "out": 0.5}),
            ("postercase", 0.5, 5.9, 0),
            ("postercase", 0.5, 7.4, 0),
            ("postercase", 0.5, -5.9, 0),
            ("riverlamp", 5.4, -6.0, 0),
            ("camera", 6.6, 4.6, 214),
        ],
        "acts": [
            a("Eve Macarro", "eveloose",
              (0, 5.2, -7.6, 90, STAND), (2, 5.2, -7.6, None, WALK), (8, 4.0, -0.4, 180, STAND),
              (14, 4.0, -0.4, None, WALK), (17.5, 1.6, 2.6, 180, STAND),
              items=((0, 60, "holdall"),)),
            *crowd("winterfolk", (2.4, -2.6, 180), (2.9, -1.7, 170), (2.2, 1.0, 190), (3.0, 3.6, 200), (1.9, 4.0, 160), (4.8, 1.4, 180)),
        ],
        "cues": [],
        "lights": [
            lit("pool", 3.0, 0, 0.05, 12, 9, 0x4FA8FF, 0.6),
            lit("pool", 1.6, 5.4, 0.05, 4, 3, WARM, 0.5),
        ],
    },
}  # fmt: skip
