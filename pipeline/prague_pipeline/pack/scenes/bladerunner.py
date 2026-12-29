"""Blade Runner 2099 (series, 2026): the real front of the New Stage hung with signs, and the crew over Hradčanská.

No picture of the set shows what they played there, so the scene is ours (docs/film-shoots.md G). The platform of
Hradčanská lies below the ground: one sees the base over it, cables that go down, people in costume who wait.
"""

from __future__ import annotations

from .kit import AIM, HANDS, RUN, SIT, STAND, WALK, a, crowd, lit, still

FILM = "film-blade-runner-2099"
RAIN_NIGHT = {"night": 1, "weather": "rain"}
PINK, CYAN, AMBER, VIOLET, GREEN = 0xFF2F8F, 0x28D0F0, 0xFF9A2E, 0x8A4CFF, 0x38D070
FRAMES = {
    f"{FILM}@nova-scena": ((50.08108, 14.41440), 180.0, "house"),
    f"{FILM}@hradcanska-metro": ((50.09726, 14.40534), 180.0, None),  # (before the station, not in it)
}
BOX = {
    "spinner": (-7.1, 2.8, -1.5, 1.5),
    "noodles": (-2.2, 1.7, -3.0, 3.0),
    "armmast": (-0.3, 0.3, -0.3, 0.3),
    "junction": (-0.4, 0.4, -1.4, 1.4),
    "radios": (-0.6, 0.6, -1.3, 1.3),
    "utility": (-2.8, 2.8, -1.1, 1.1),
    "tiles": (-0.1, 0.3, -3.0, 3.0),
    "litter": (-0.1, 0.1, -0.1, 0.1),
    **{
        k: (-0.1, 0.3, -0.6, 0.6)
        for k in ("signtall", "signfish", "signlong", "signrooms", "signgear", "skyscreen")
    },
}
FLAT = {"litter"}
ENTERED = {"noodles"}
# the shell of glass blocks from the first floor up stands before the ground floor (landmark_models.I.yaml: proud)
SHELL = 0.5
ON_WALL = {"tiles", "signtall", "signfish", "signlong", "signrooms", "signgear", "skyscreen"}


def glow(*at):
    """Light of a sign in the wet air and on the wet ground before it."""
    out = []
    for x, z, y, wide, high, c in at:
        out += [lit("ball", x + 0.6, z, y, wide * 1.3, high * 1.3, c, 0.3)]
        out += [lit("pool", x + 4.0, z, 0.05, 7.5, max(3.0, wide), c, 0.3)]
    return out


SCENES = {
    f"{FILM}@nova-scena": {
        "key": "neonstreet",
        "len": 24,
        "needs": RAIN_NIGHT,
        "view": (17.5, 2.6, 1.75, 0.0, -1.4, 4.6),
        "things": [
            ("skyscreen", 0.9, 0.4, 0, {"y": 6.0, "out": SHELL}),
            ("signtall", 0.9, -5.2, 0, {"y": 4.7, "out": SHELL}),
            ("signlong", 0.9, 0.6, 0, {"y": 4.7, "out": SHELL}),
            ("signfish", 0.9, 6.4, 0, {"y": 4.7, "out": SHELL}),
            ("signgear", 0.9, 10.2, 0, {"y": 4.7, "out": SHELL}),
            ("signrooms", 0.9, -8.4, 0, {"y": 4.7, "out": SHELL}),
            ("tiles", 0.9, 0.6, 0),
            ("noodles", 5.4, -7.0, 32),
            ("junction", 1.6, 5.6, 0),
            ("radios", 3.2, 9.6, -25),
            ("armmast", 8.8, 7.8, 0),
            ("armmast", 3.4, -2.8, 20),
            ("utility", 7.0, 11.8, 72),
            ("spinner", 12.6, 14.6, 200),
            ("litter", 7.4, 4.2, 0),
            ("litter", 9.6, -1.6, 90),
            ("camera", 13.2, -1.4, 176),
        ],
        "acts": [
            a("Olwen Resch", "olwen",
              (0, 9.8, -3.2, 150, STAND), (1.5, 9.8, -3.2, None, WALK), (7, 6.6, 0.4, 60, STAND), (9.5, 6.6, 0.4, 62, AIM),
              (14, 6.6, 0.4, 62, STAND), (15.5, 6.6, 0.4, None, WALK), (19.5, 9.4, 3.0, None, STAND)),
            a("Cora", "cora",
              (0, 4.2, -0.6, 180, STAND), (7.5, 4.2, -0.6, None, RUN), (9.6, 6.0, 5.0, None, HANDS), (15, 6.0, 5.0, -80, STAND)),
            *crowd("umbrella", (7.8, -2.6, 150), (4.4, 2.2, 200), (10.8, 5.0, 230)),
            *crowd("clearcoat", (4.0, 3.4, 170), (8.8, -4.6, 200), (3.0, 7.2, 180)),
            still("neonfolk", 4.6, 8.0, 100),
            *[still("neonfolk", x, z, 212, SIT, 0.35) for x, z in [(6.1, -5.4), (7.1, -7.1)]],
        ],
        "cues": [
            (0.5, "steam", 3.2, 6.8, 0.2, 23), (0.5, "steam", 4.2, -4.4, 0.2, 23), (0.5, "steam", 4.8, -8.0, 1.6, 23),
        ],
        "lights": [
            *glow((1.2, 0.4, 8.0, 7.0, 5.0, 0xE05A28), (1.2, -5.2, 6.8, 2.4, 6.0, PINK), (1.2, 6.4, 5.9, 3.2, 3.2, AMBER),
                  (1.2, 10.2, 4.5, 3.6, 2.4, CYAN), (1.2, -8.4, 4.6, 3.0, 2.6, VIOLET)),
            lit("pool", 6.8, -5.8, 0.05, 5.5, 6, 0xFF6A34, 0.5),
            lit("pool", 8.8, 7.8, 0.05, 9, 9, AMBER, 0.35),
            lit("ball", 8.8, 7.8, 7.4, 5.0, 2.2, AMBER, 0.3),
            lit("ball", 3.4, -2.8, 7.4, 5.0, 2.2, AMBER, 0.3),
        ],
    },
    f"{FILM}@hradcanska-metro": {
        "key": "station",
        "len": 24,
        "needs": RAIN_NIGHT,
        "inside": True,
        "view": (11.6, -4.6, 2.2, 1.0, 1.4, 1.5),
        "things": [
            ("junction", 0.6, -1.4, 0),
            ("junction", 0.6, 3.2, 0, {"size": 0.9}),
            ("radios", 2.6, 6.2, -30),
            ("armmast", 0.8, 0.9, 0),
            ("greymonitor", 5.8, 4.2, 215),
            ("litter", 3.4, 0.2, 0),
            ("camera", 8.4, 1.6, 184),
        ],
        "acts": [
            a("Cora", "cora",
              (0, 2.6, -2.6, 20, STAND), (4, 2.6, -2.6, None, WALK), (8, 3.2, 1.6, 0, STAND), (15, 3.2, 1.6, 60, STAND)),
            a("Olwen Resch", "olwen", (0, 4.6, 2.8, 215, STAND), (12, 4.6, 2.8, 225, STAND)),
            *crowd("umbrella", (2.4, -4.0, 20), (3.4, -5.0, 60), (2.0, 4.6, 0)),
            *crowd("clearcoat", (4.6, -4.4, 160), (1.8, -5.6, 30)),
            still("neonfolk", 3.4, 5.0, 150),
        ],
        "cues": [(0.5, "steam", 1.6, 0.9, 0.1, 23)],
        "lights": [
            lit("pool", 0.8, 0.9, 0.05, 9, 9, AMBER, 0.5),
            lit("ball", 0.8, 0.9, 7.4, 5, 2.2, AMBER, 0.35),
            lit("ball", 1.0, 2.4, 1.2, 4, 2.2, CYAN, 0.35),
            lit("ball", 1.0, -1.6, 1.0, 3, 2.0, GREEN, 0.25),
        ],
    },
}  # fmt: skip
