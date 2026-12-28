"""Mission: Impossible (1996): Kampa, its stairs, the two gates by the river, Charles Bridge, Old Town Square.

Night and fog, lamps and machines of 1996. Research: docs/film-shoots.md B, data/curated/film_scenes.A.yaml.
"""

from __future__ import annotations

from .kit import BLACK, DROP, DUCK, FALL, FIGHT, HANDS, POINT, RED, RUN, STAND, WALK, a, crowd, lit, still

FILM = "film-mission-impossible-1996"
BLUE, WARM, FIRE, PALE = 0x5A86E0, 0xFFB860, 0xFF7A28, 0xCFE0FF

FRAMES = {
    # the foot of the double stairs; +x away from the bridge, z along it
    f"{FILM}@kampa-stairs": ((50.0867975, 14.4087326), 196.65, None),
    f"{FILM}@liechtenstein-palace": ((50.08569, 14.40917), 0.0, "house"),
    f"{FILM}@kampa-gate": ((50.085996, 14.409102), 100.0, None),
    f"{FILM}@na-kampe": ((50.08660, 14.40870), 180.0, None),
    f"{FILM}@charles-bridge": ((50.086635, 14.410076), 276.0, None),
    f"{FILM}@old-town-square": ((50.0871, 14.4211), 180.0, None),
}
BOX = {
    "boxcar": (-2.2, 2.2, -0.95, 0.95),
    "oakgate": (-0.4, 0.4, -3.9, 3.9),
    "slatgate": (-0.35, 0.35, -2.0, 2.0),
    "greenlamp": (-0.25, 0.25, -0.25, 0.25),
    "parcans": (-0.7, 0.7, -1.0, 1.0),
    "safeboat": (-2.7, 2.7, -1.1, 1.1),
    "strayfish": (-0.1, 0.1, -0.1, 0.1),
    "spytable": (-0.9, 0.9, -0.45, 0.45),
}
FLAT = {"strayfish"}
ENTERED = set()
ON_WALL = {"safeboat"}
NIGHT_FOG = {"night": 1, "weather": "fog"}


def lamps(*at):
    """Iron lanterns with their light."""
    out = []
    for x, z in at:
        out += [lit("ball", x, z, 3.5, 2.6, 2.4, WARM, 0.8), lit("pool", x, z, 0.05, 8, 8, WARM, 0.5)]
    return out


SCENES = {
    # the key moment: up the stairs to the bridge
    f"{FILM}@kampa-stairs": {
        "key": "stairs",
        "len": 24,
        "needs": NIGHT_FOG,
        "view": (15.6, -3.0, 1.8, 1.5, -3.4, 4.3),
        "things": [
            ("greenlamp", 9.5, 9.0, 0),
            ("boxcar", 8.4, -8.6, 82, {"color": RED}),
            ("fogger", 7.4, 12.0, 200),
            ("parcans", 13.4, 9.0, 200),
            ("camera", 11.8, 5.6, 205),
        ],
        "acts": [
            # from the square to the foot, up the right-hand flight, round the landing, up to the parapet
            a("Ethan Hunt", "tuxblack",
              (0, 11.5, 3.5, 200, STAND), (1.5, 11.5, 3.5, None, RUN), (4, 6.6, 0.2, None, RUN),
              (4.6, 4.2, -0.9, None, RUN), (8.8, 4.2, -10.8, None, RUN, 4.13), (9.4, 3.6, -11.8, None, RUN, 4.13),
              (10.1, 1.4, -11.8, None, RUN, 4.13), (10.6, 1.4, -10.8, None, RUN, 4.13), (15.0, 1.4, -0.8, None, RUN, 8.26),
              (15.6, 0.8, 0.0, 180, STAND, 8.26), (17, 0.8, 0.0, 90, POINT, 8.26), (20, 0.8, 0.0, 180, HANDS, 8.26)),
            still("policeman", 11.6, -7.8, 150),
            *crowd("darkcoat", (12.8, 10.6, 190), (12.2, 11.6, 200)),
        ],
        "cues": [],
        "lights": [
            *lamps((9.5, 9.0), (5.9, 1.15), (5.9, -1.15)),
            lit("ball", 5.9, 0, 3.6, 10, 6, WARM, 0.14),
            lit("ball", 5.9, -9.0, 3.0, 9, 6, BLUE, 0.16),
            lit("ball", 1.2, 0, 9.2, 4.2, 3.2, WARM, 0.8),
            lit("ball", -4, 9, 9.5, 16, 7, BLUE, 0.4),
            lit("ball", -4, -9, 9.5, 16, 7, BLUE, 0.4),
            lit("pool", 9, 2, 0.05, 16, 14, BLUE, 0.35),
        ],
    },
    f"{FILM}@na-kampe": {
        "key": "carfire",
        "len": 22,
        "needs": NIGHT_FOG,
        "view": (15.6, -6.8, 1.9, 0.6, -1.2, 2.3),
        "things": [
            ("burnt", 0.6, -2.2, 72),
            ("boxcar", 4.6, 2.0, 84, {"color": RED}),
            ("boxcar", -5.4, 3.4, -80, {"color": BLACK, "mask": 1}),
            ("greenlamp", 9.4, -8.4, 0),
            ("greenlamp", 7.0, 5.4, 0),
            ("fogger", 1.0, 9.4, -90),
            ("camera", 11.4, -1.6, 184),
            ("spytable", 16.4, 3.6, 0),
        ],
        "swaps": [(6.0, "boxcar", "burnt", 0.6, -2.2, 72)],
        "acts": [
            a("Ethan Hunt", "tuxblack",
              (0, 10.0, -5.6, 170, STAND), (1, 10.0, -5.6, None, WALK), (6.12, 6.2, -4.4, 180, FALL),
              (6.8, 8.0, -5.0, 180, FALL), (12.2, 8.0, -5.0, 180, STAND),
              (15.5, 8.0, -5.0, None, RUN), (18.5, 13.4, -4.6, None, STAND)),
            a(None, "policeman", (0, 11.6, 9.2, 200, STAND), (12, 11.6, 9.2, None, RUN), (16, 3.0, 7.0, 230, POINT)),
            a(None, "policeman", (0, 13.0, 9.2, 200, STAND), (12.4, 13.0, 9.2, None, RUN), (16, 4.4, 8.0, 230, STAND)),
        ],
        "fights": [(10.4, 0, -1, "rise", "")],
        "cues": [(6.0, "blast", 0.6, -2.2, 0, 15.5)],
        "lights": [
            *lamps((9.4, -8.4), (7.0, 5.4)),
            lit("ball", -5.4, 3.4, 1.5, 1.2, 0.9, 0xFFA82A, 0.9),
            lit("ball", -6, -2, 4, 22, 9, BLUE, 0.18),
        ],
    },
    f"{FILM}@liechtenstein-palace": {
        "key": "oakgate",
        "len": 24,
        "needs": NIGHT_FOG,
        "view": (4.2, -7.0, 1.8, 4.9, 1.3, 0.9),
        "things": [
            ("oakgate", 4.8, 1.3, 270),
            ("greenlamp", 9.4, 1.0, 0),
            ("fogger", 9.6, -1.6, 180),
            ("parcans", 1.0, -8.6, 80),
            ("camera", 8.6, -3.8, 128),
        ],
        "acts": [
            a("Ethan Hunt", "tuxblack",
              (0, 6.2, -5.0, 90, STAND), (5.5, 6.2, -5.0, None, RUN), (7.5, 5.0, 0.0, 90, DUCK),
              (13, 5.0, 0.0, 180, STAND), (15.5, 5.0, 0.0, None, RUN), (19.5, 7.6, -8.6, None, STAND)),
            a("Sarah Davies", "sarah",
              (0, 4.4, -4.2, 90, STAND), (1, 4.4, -4.2, None, WALK), (4.6, 4.3, 0.2, 200, HANDS)),
            a(None, "suit", (0, 2.6, 0.2, 180, STAND), (2.2, 2.6, 0.2, 180, STAND)),
            # out of the fog: he runs at the one by the gate, then at her, and is gone again
            a(None, "darkcoat", (0, 1.0, -6.2, 90, STAND), (1.0, 1.0, -6.2, None, RUN), (2.6, 1.6, 0.1, 0, FIGHT),
              (4.2, 1.9, -0.5, None, RUN), (5.0, 3.2, -0.3, 0, FIGHT), (6.6, 3.2, -0.6, None, RUN), (8.4, 1.0, -6.2, None, STAND)),
        ],
        "fights": [(3.1, 3, 2, "body", "drops"), (5.5, 3, 1, "body", "drops")],
        "cues": [],
        "lights": [
            *lamps((9.4, 1.0)),
            lit("ball", 5, 14, 2.2, 26, 9, BLUE, 0.35),
            lit("ball", -4, 22, 3.0, 20, 8, WARM, 0.18),
            lit("ball", 4.8, 0.7, 0.9, 5, 2.6, WARM, 0.3),
        ],
    },
    f"{FILM}@kampa-gate": {
        "key": "slatgate",
        "len": 20,
        "needs": NIGHT_FOG,
        "view": (6.6, 3.5, 1.7, 0.5, -0.5, 1.45),
        "things": [
            ("slatgate", 0.55, 0, 0),
            ("greenlamp", 1.0, -3.6, 0),
            ("fogger", 1.4, -8.4, 80),
            ("parcans", 1.2, 9.6, -60),
            ("camera", 3.8, -4.6, 138),
        ],
        "acts": [
            a("Sarah Davies", "sarah",
              (0, 3.4, -9.4, 100, STAND), (1, 3.4, -9.4, None, WALK), (6.4, 1.5, -0.2, 180, HANDS), (9, 1.3, -0.1, 170, FALL)),
            a(None, "darkcoat", (0, 2.2, -11.0, 90, STAND), (1.6, 2.2, -11.0, None, WALK), (7.4, 1.9, -1.2, 90, POINT),
              (9.4, 1.9, -1.2, None, RUN), (12.6, 3.4, -12.0, None, STAND)),
        ],
        "cues": [],
        "lights": [
            *lamps((1.0, -3.6)),
            lit("ball", 2.0, -16, 2.6, 13, 6, BLUE, 0.5),
            lit("ball", 9.0, -6, 2.0, 12, 6, BLUE, 0.35),
            lit("ball", 0.9, 0.2, 1.4, 4.4, 3.2, WARM, 0.22),
        ],
    },
    f"{FILM}@charles-bridge": {
        "key": "bridge",
        "len": 24,
        "needs": NIGHT_FOG,
        "view": (10.5, 1.6, 2.6, 0.0, -3.4, 1.0),
        "things": [
            ("fogger", -6.5, 3.4, -20),
            ("balloon", -11.0, 3.2, 0),
            ("balloon", 14.0, 3.2, 0),
            ("spytable", 11.5, 3.6, 0),
            ("camera", 2.6, 2.6, 238),
            ("safeboat", 1.5, -13.0, 20, {"y": -8.6}),
        ],
        "acts": [
            a("Jim Phelps", "greycoat",
              (0, -9.0, -1.4, 0, STAND), (1, -9.0, -1.4, None, WALK), (6.5, 0.0, -3.1, 160, STAND), (8.5, 0.0, -3.5, -90, HANDS),
              (10.4, 0.0, -3.9, -90, DROP, 0.0), (11.1, 0.0, -4.6, -90, DROP, 0.95), (12.6, 0.2, -7.6, -90, DROP, -8.6), gone=True),
            a("Ethan Hunt", "tuxblack",
              (0, 13.0, 1.6, 180, STAND), (11.6, 13.0, 1.6, None, RUN), (15.4, 1.2, -2.8, -90, POINT),
              (19, 1.2, -2.8, None, WALK), (21, -1.4, -2.8, -90, DUCK)),
        ],
        "cues": [(12.5, "splash", 0.2, -7.6, -8.4, 2.5)],
        "lights": [
            lit("pool", 0, -1.5, 0.05, 9, 6, WARM, 0.45),
            lit("ball", 0, -16, 1.0, 34, 10, BLUE, 0.13),
            lit("ball", 1.5, -13, -6.2, 5, 3, PALE, 0.8),
            lit("ball", -12, -3.6, 3.6, 2.6, 2.4, WARM, 0.7),
            lit("ball", 12, -3.6, 3.6, 2.6, 2.4, WARM, 0.7),
        ],
    },
    f"{FILM}@old-town-square": {
        "key": "wave",
        "len": 17,
        "needs": {"night": 1},
        "view": (13.5, 5.5, 1.7, -3.0, 0.0, 1.9),
        "things": [
            ("strayfish", 2.0, 1.2, 30),
            ("strayfish", 5.4, -1.6, 140),
            ("strayfish", -2.4, -0.4, 250),
            ("parcans", 9.5, 9.0, 215),
            ("camera", 10.4, 1.6, 184),
            ("mat", 9.8, -3.4, 0),
        ],
        "acts": [
            a("Ethan Hunt", "tuxopen",
              (0, 9.0, -1.0, 180, STAND), (1.6, 9.0, -1.0, None, RUN), (8.6, -17.5, 1.5, None, RUN), (10.4, -23.0, 3.5, None, STAND)),
            *crowd("suit", (-5.0, 8.6, -120), (-6.0, 9.2, -120)),
            *crowd("gown", (-5.6, 8.0, -110)),
        ],
        "cues": [(1.2, "surge", 11.5, -1.0, 0, 9.0)],
        "lights": [
            lit("pool", -2, 0, 0.05, 22, 14, 0x9CC4E8, 0.3),
            lit("pool", 8, -1, 0.06, 9, 9, WARM, 0.4),
            lit("shaft", 9.5, 9.0, 3.3, 9, 3.2, PALE, 0.35, 215),
        ],
    },
}  # fmt: skip
