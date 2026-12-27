"""Ballerina (2025): the round door on the quay, the crash below the National Theatre, the screen of the New Stage.

Research: docs/film-shoots.md, data/curated/film_scenes.C.yaml. The hoop, the lit disc, the canopy and the carpet
stood on the quay (picture from the shoot); the real round window in the embankment wall is part of the city.
"""

from __future__ import annotations

import math

from .kit import AIM, BLACK, DUCK, FALL, POINT, RUN, STAND, WALK, a, car, crowd, headlights, lit, still

RED, WARM, COLD, AMBER, TEAL = 0xFF1E1E, 0xFFC27A, 0xBFD8FF, 0xFF9A3A, 0x2C8C9C
FILM = "film-ballerina-2025"

FRAMES = {
    f"{FILM}@rasinovo-naplavka": ((50.07275, 14.41380), 266.0, "bank"),
    # the sunken street between the theatre and the piazzetta: the camera at its south end looks north
    f"{FILM}@divadelni": ((50.08100, 14.41383), 180.0, None),
    f"{FILM}@nova-scena": ((50.08136, 14.41433), 0.0, "house"),
}

BOX = {
    "hoop": (-0.3, 0.3, -3.2, 3.2),
    "goldpane": (-0.2, 0.2, -2.7, 2.7),
    "porch": (-1.7, 1.7, -2.2, 2.2),
    "lectern": (-0.35, 0.35, -0.6, 0.6),
    "riverlamp": (-0.3, 0.3, -0.3, 0.3),
    "blackair": (-1.1, 1.1, -1.1, 1.1),
    "upturned": (-2.4, 2.4, -1.0, 1.0),
    "debris": (-0.1, 0.1, -0.1, 0.1),
    "nyskyline": (-0.2, 0.2, -3.6, 3.6),
    "swanscreen": (-0.3, 0.3, -5.2, 5.2),
    "postercase": (-0.2, 0.2, -0.7, 0.7),
}
FLAT = {"debris"}
ENTERED = {"porch", "hoop"}
ON_WALL = {"goldpane", "hoop", "swanscreen", "nyskyline"}

SCENES = {
    f"{FILM}@rasinovo-naplavka": {
        "key": "door",
        "view": (9.6, -9.6, 1.9, 0.6, 2.6, 2.35),
        "len": 26,
        "needs": {"night": 1, "season": "winter"},
        "things": [
            ("goldpane", 0.42, 0, 0),
            ("hoop", 1.35, 0, 0),
            ("carpet", 5.3, 0, 0),
            ("porch", 2.6, 5.9, 0),
            ("lectern", 2.2, 5.1, 0),
            ("blackair", 1.7, 9.6, 0),
            ("saloon", 3.2, 13.6, 90, {"color": BLACK}),
            ("riverlamp", 10.2, -8.5, 0),
            ("riverlamp", 10.2, 0.8, 0),
            ("riverlamp", 9.6, 10.0, 0),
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
        "movers": [car("saloon", BLACK, (0, 6.6, 21.5, -90), (1.5, 6.6, 21.5, -90), (7.5, 6.6, 9.0, -90))],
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
    f"{FILM}@divadelni": {
        "key": "newyork",
        "view": (10.6, 0.9, 2.1, -6, -0.2, 2.3),
        "len": 24,
        "needs": {"night": 1},
        "shut": ["Divadelní"],
        "things": [
            ("nyskyline", -9.4, -0.4, 0),
            ("upturned", -3.2, 0.2, 66),
            ("saloon", 1.6, -0.9, 176, {"color": BLACK}),
            *[("debris", x, z, 37 * k, {"size": 0.7 + 0.25 * (k % 4)}) for k, (x, z) in enumerate(
                [(-0.4, -1.9), (-1.6, -2.2), (0.8, 1.5), (2.9, 1.8), (-3.8, -1.0), (3.6, -2.1), (-0.8, 0.3), (4.8, 1.2)]
            )],
            ("camera", 9.0, -0.6, 180),
        ],
        "acts": [
            a("Eve Macarro", "eve",
              (0, 1.8, 0.7, 180, DUCK), (3, 1.8, 0.7, 170, AIM), (9, 1.8, 0.7, None, RUN),
              (10.5, 0.2, 0.6, 160, AIM), (15, 0.2, 0.6, None, WALK), (17, -0.9, 0.7, 100, DUCK), (21, -0.9, 0.7, 0, STAND)),
            a(None, "cultist", (0, -4.6, 1.5, 0, STAND), (2, -4.6, 1.5, -5, AIM), (8.4, -4.6, 1.5, 0, FALL)),
            a(None, "cultist", (0, -5.4, -2.8, 0, AIM), (6, -5.4, -2.8, None, RUN), (8, -1.1, -2.8, 30, AIM), (13.4, -1.1, -2.8, 30, FALL)),
        ],
        "cues": [
            *[(t, "shot", -3.6, 1.45, 1.5, 0.3) for t in (3.2, 3.6, 5.9, 6.3)],
            *[(t, "shot", 0.8, 0.8, 1.5, 0.3) for t in (4.5, 7.6, 8.2)],
            *[(t, "shot", -0.3, -2.4, 1.5, 0.3) for t in (9.4, 10.0, 11.8)],
            *[(t, "shot", -0.9, 0.5, 1.5, 0.3) for t in (12.6, 13.2)],
            (0, "smoke", -2.6, 1.6, 0.9, 60),
        ],
        "lights": [
            lit("pool", -3, 0, 0.05, 14, 7, TEAL, 0.6),
            lit("pool", 5, 0, 0.05, 12, 7, TEAL, 0.45),
            lit("ball", -8, 0, 4.0, 12, 9, TEAL, 0.32),
            *[lit("ball", -9.0, 1.7, y, 3.4, 3.0, RED, 0.35, 0, 1) for y in (2.4, 4.6, 6.6)],
            lit("pool", -7.4, 1.4, 0.06, 5, 5, RED, 0.6, 0, 1),
            *headlights(1.6, -0.9, 176),
        ],
    },
    f"{FILM}@nova-scena": {
        "key": "swan",
        "view": (15.5, 9.5, 2.0, 0.5, -0.4, 4.6),
        "len": 22,
        "needs": {"night": 1},
        "things": [
            ("swanscreen", 1.7, 0, 0, {"y": 4.5}),
            ("postercase", 0.5, 5.4, 0),
            ("riverlamp", 5.4, -6.0, 0),
            ("camera", 6.6, 4.6, 214),
        ],
        "acts": [
            a("Eve Macarro", "eveloose",
              (0, 5.2, -7.6, 90, STAND), (2, 5.2, -7.6, None, WALK), (8, 4.0, -0.4, 180, STAND),
              (14, 4.0, -0.4, None, WALK), (17.5, 1.6, 2.6, 180, STAND)),
            *crowd("winterfolk", (2.4, -2.6, 180), (2.9, -1.7, 170), (2.2, 1.0, 190), (3.0, 3.6, 200), (1.9, 4.0, 160), (4.8, 1.4, 180)),
        ],
        "cues": [],
        "lights": [
            lit("pool", 3.0, 0, 0.05, 12, 9, 0x4FA8FF, 0.6),
            lit("pool", 1.6, 5.4, 0.05, 4, 3, WARM, 0.5),
            lit("wall", 2.0, -4.5, 9.4, 2.2, 1.7, RED, 0.3),
            lit("wall", 2.0, 0.4, 9.4, 2.2, 1.7, 0xFFB060, 0.3),
            lit("wall", 2.0, 5.2, 9.4, 2.2, 1.7, RED, 0.3),
            lit("wall", 2.0, 0, 12.0, 14, 0.5, 0x3C7CFF, 1.0),
        ],
    },
}  # fmt: skip
