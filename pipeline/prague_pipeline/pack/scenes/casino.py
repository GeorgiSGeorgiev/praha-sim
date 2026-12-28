"""Casino Royale (2006): the Danube House, the Ministry of Transport as Miami, two houses where they shot inside.

Of the scenes shot indoors one sees what a passer-by would: the lamp before the windows, the light behind the glass,
the crew at the door. Research: docs/film-shoots.md E, data/curated/film_scenes.D.yaml.
"""

from __future__ import annotations

from .kit import BLACK, HANDS, STAND, WALK, a, crowd, headlights, leaf, lit, still

FILM = "film-casino-royale-2006"
WARM, COLD, WHITE, AMBER = 0xFFB46A, 0x4C86E8, 0xEAF0FF, 0xFF8A3A

FRAMES = {
    f"{FILM}@danube-house": ((50.0944, 14.4440), 90.0, "house"),
    f"{FILM}@ministry-of-transport": ((50.093353, 14.434367), 340.0, "house"),
    f"{FILM}@strahov-monastery": ((50.08620, 14.38928), 90.0, "house"),
    f"{FILM}@national-museum": ((50.079216, 14.430594), 315.0, "house"),
}
BOX = {
    "darkdoor": (0.0, 0.1, -0.8, 0.8),
    "darkleaf": (0.0, 1.2, -0.03, 0.03),
    "boulders": (-1.8, 1.8, -1.8, 1.8),
    "globelamp": (-0.3, 0.3, -0.3, 0.3),
    "flatcanopy": (0.0, 0.1, -0.1, 0.1),
    "bodybanner": (-0.1, 0.1, -2.2, 2.2),
    "tallbanner": (-0.1, 0.1, -0.8, 0.8),
    "longbanner": (-0.15, 0.15, -4.2, 4.2),
    "yellowcab": (-2.75, 2.75, -1.0, 1.0),
    "windowlight": (-1.2, 1.2, -0.85, 0.85),
    "cableramp": (-0.1, 0.1, -0.1, 0.1),
    "greymonitor": (-0.5, 0.5, -0.7, 0.7),
    "palm": (-0.5, 0.5, -0.5, 0.5),
    "redbag": (-0.4, 0.4, -0.3, 0.3),
}
FLAT = {"cableramp"}
ENTERED = {"flatcanopy", "darkdoor"}
ON_WALL = {"flatcanopy", "darkdoor", "bodybanner", "tallbanner"}


def uplights(x, *zs):
    return [lit("wall", x, z, 9.5, 5.5, 14, WARM, 0.55) for z in zs]


SCENES = {
    # the first picture of the film, seen from under the house opposite
    f"{FILM}@danube-house": {
        "key": "dryden",
        "len": 24,
        "needs": {"night": 1, "season": "winter"},
        "view": (16.5, -1.5, 1.2, 0.0, 1.6, 4.2),
        "things": [
            ("flatcanopy", 0.05, 0, 0),
            ("darkdoor", 0.05, 0, 0),
            ("saloon", 5.6, 6.2, 90, {"color": BLACK}),
            ("boulders", 13.6, 8.4, 0),
            ("globelamp", 7.4, -2.8, 0),
            ("fogger", 15.6, 11.4, 210),
            *[("snow", x, z, k * 40, {"size": 0.7}) for k, (x, z) in enumerate(
                [(3.0, -4.4), (9.4, 3.2), (11.0, -3.6), (3.2, 10.6), (8.6, 11.6), (12.0, 0.6)]
            )],
            ("greymonitor", 17.6, 4.0, 180),
            ("camera", 13.8, -3.4, 165),
        ],
        "movers": [leaf("darkleaf", "darkdoor", 0.15, 0.6, -90, -8, 11.6, 16.2)],
        "acts": [
            a("Dryden", "blackhat",
              (0, 4.0, 5.0, 180, STAND), (2, 4.0, 5.0, None, WALK), (6, 3.2, 1.0, None, WALK),
              (8, 1.6, 0.2, 180, STAND), (10, 1.6, 0.2, 0, STAND), (13, 1.6, 0.2, None, WALK), (14.2, 0.6, 0.0, None, WALK),
              (15.8, -1.4, 0.0, None, STAND), gone=True, into=True),
            still("darkcoat", 7.4, 4.4, 200),
        ],
        "cues": [],
        "lights": [
            lit("ball", 7.4, -2.8, 4.0, 3.4, 3.2, WHITE, 1.1),
            lit("pool", 7.4, -2.8, 0.05, 11, 11, WHITE, 0.6),
            lit("pool", 1.6, 0, 0.05, 5, 6, WHITE, 0.8),
            lit("wall", 0.3, 3.8, 5.5, 4.5, 9, WHITE, 0.7),
            lit("wall", 0.3, 0, 1.6, 4.6, 3.2, WHITE, 0.5),
            lit("wall", 0.3, 7.2, 15.5, 2.4, 2.0, WHITE, 1.2),
            lit("ball", 13.6, 8.4, 2.6, 7, 4, WHITE, 0.35),
        ],
    },
    f"{FILM}@ministry-of-transport": {
        "key": "miami",
        "len": 24,
        "needs": {"night": 1},
        "view": (25.0, 7.0, 2.4, 0.0, -0.5, 5.6),
        "things": [
            # (they hang from the edges of the sun shades, which stand out from the wall)
            ("bodybanner", 1.2, 0, 0, {"y": 4.4, "out": 1.2}),
            ("tallbanner", 1.3, 8.6, 0, {"y": 3.0, "out": 1.2}),
            ("longbanner", 6.8, -8.6, 0),
            ("palm", 8.4, 4.9, 0),
            ("palm", 8.4, -3.4, 60),
            ("palm", 9.0, 12.2, 140),
            ("yellowcab", 13.0, 8.4, 92),
            ("yellowcab", 13.2, -9.8, 90),
            ("mat", 15.0, 0.0, 0),
            ("camera", 18.6, 3.0, 185),
        ],
        "acts": [
            a("James Bond", "leather",
              (0, 11.4, 6.6, 180, STAND), (3, 11.4, 6.6, None, WALK), (7.5, 10.6, 0.8, 180, STAND),
              (10, 10.6, 0.8, None, WALK), (14.5, 5.6, 0.2, 180, STAND)),
            a("Alex Dimitrios", "linen", (0, 9.6, 1.2, 180, STAND), (3, 9.6, 1.2, None, WALK), (8, 5.0, -1.2, 180, STAND)),
            *crowd("summer", (8.4, 7.4, 190), (7.6, 8.2, 170), (9.6, -5.4, 170), (8.6, -5.0, 200), (6.4, 5.8, 180), (5.8, 3.2, 200),
                   (10.4, -2.0, 160), (6.2, -2.8, 150)),
            *crowd("linen", (7.8, 6.6, 160), (9.8, -4.6, 210), (5.4, 4.2, 180)),
        ],
        "cues": [],
        "lights": [
            *uplights(1.4, -13, -7, 6, 13),
            lit("wall", 1.6, 0, 9.0, 6, 13, AMBER, 0.45),
            lit("wall", 2.0, -5, 2.4, 22, 5, COLD, 0.4),
            lit("wall", 2.0, 8, 2.4, 14, 5, COLD, 0.4),
            lit("pool", 12, 0, 0.05, 16, 26, AMBER, 0.3),
            lit("pool", 7, 0, 0.06, 7, 16, COLD, 0.4),
            *headlights(13.0, 8.4, 92),
        ],
    },
    f"{FILM}@strahov-monastery": {
        "key": "library",
        "len": 20,
        "needs": {},
        "inside": True,
        "view": (17.0, 9.0, 2.6, 0.0, -1.0, 4.6),
        "things": [
            ("windowlight", 6.8, -5.4, 180),
            ("windowlight", 7.2, 5.0, 180),
            ("cableramp", 2.2, 0.0, 90),
            ("cableramp", 6.2, 0.2, 90),
            ("cable", 4.0, 2.4, 40),
            ("camera", 4.4, 3.2, 200),
        ],
        "acts": [
            a("M", "suit", (0, 10.6, 0.4, 180, STAND), (3, 10.6, 0.4, None, WALK), (10, 1.1, -0.4, None, STAND), gone=True),
            a(None, "greysuit", (0, 11.4, 1.4, 180, STAND), (3.6, 11.4, 1.4, None, WALK), (11.4, 1.1, 0.4, None, STAND), gone=True),
            still("darkcoat", 1.6, 1.8, 0),
            a(None, "carrier", (0, 9.0, 3.0, 180, STAND), (12, 9.0, 3.0, None, WALK), (18, 2.4, 1.0, 180, STAND)),
        ],
        "cues": [],
        "lights": [
            lit("shaft", 6.0, -5.4, 6.0, 7, 2.6, WHITE, 0.4, 180),
            lit("shaft", 6.4, 5.0, 6.0, 7, 2.6, WHITE, 0.4, 180),
            lit("wall", 0.3, -5.6, 2.7, 2.8, 5.0, WHITE, 0.8),
            lit("wall", 0.3, 3.9, 2.7, 2.8, 5.0, WHITE, 0.8),
        ],
    },
    f"{FILM}@national-museum": {
        "key": "museum",
        "len": 20,
        "needs": {},
        "inside": True,
        "view": (27.0, 5.0, 1.0, 10.0, -4.0, 4.0),
        "things": [
            ("windowlight", 15.6, -10.6, 180),
            ("windowlight", 15.6, 1.8, 180),
            ("cableramp", 13.0, -4.2, 90),
            ("cable", 14.0, -7.0, 40),
            ("redbag", 12.6, -1.6, 20),
            ("redbag", 12.4, -2.6, 100),
            ("camera", 14.4, -6.4, 170),
        ],
        "acts": [
            a("James Bond", "suit", (0, 16.8, -3.4, 180, STAND), (3, 16.8, -3.4, None, WALK), (8, 11.2, -4.0, None, STAND), gone=True),
            a("Vesper Lynd", "summer", (0, 16.8, -4.6, 180, STAND), (3.2, 16.8, -4.6, None, WALK), (8.2, 11.2, -4.8, None, STAND), gone=True),
            still("darkcoat", 11.6, -7.0, 0),
            a(None, "carrier", (0, 12.0, -0.6, 0, STAND), (11, 12.0, -0.6, None, WALK), (15, 16.0, -1.6, 0, HANDS)),
        ],
        "cues": [],
        "lights": [
            lit("shaft", 14.8, -10.6, 6.0, 6, 2.6, WHITE, 0.4, 180),
            lit("shaft", 14.8, 1.8, 6.0, 6, 2.6, WHITE, 0.4, 180),
            lit("wall", 10.5, -4.4, 3.6, 8, 6, 0xFFD9A0, 0.5),
        ],
    },
}  # fmt: skip
