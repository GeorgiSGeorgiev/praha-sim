"""The Bourne Identity (2002): Prague under snow as Zurich. The bench by the river, a street at night, the bank, the
guarded door, the little red car.

Research: docs/film-shoots.md C, data/curated/film_scenes.B.yaml and film_scenes.D.yaml.
"""

from __future__ import annotations

from .kit import AIM, BLACK, BLUE, FIGHT, HANDS, POINT, RED, RUN, SIT, STAND, WALK, a, crowd, leaf, lit

FILM = "film-the-bourne-identity-2002"
MOON, WARM, WHITE = 0x3F74D8, 0xFFB46A, 0xEAF0FF

FRAMES = {
    # the camera of this one looks out over the river, to +x
    f"{FILM}@kampa-park": ((50.08431, 14.40860), 90.0, None),
    f"{FILM}@17-listopadu": ((50.09010, 14.41645), 180.0, None),
    f"{FILM}@petschek-palace": ((50.08145, 14.43125), 45.0, "house"),
    f"{FILM}@panska-7": ((50.0842, 14.4276), 225.0, "house"),
    f"{FILM}@v-cipu": ((50.08394, 14.42706), 45.0, None),
}
BOX = {
    "riverbench": (-0.5, 0.35, -1.0, 1.0),
    "crossign": (-0.1, 0.1, -0.1, 0.1),
    "strassenschild": (0.0, 0.05, -1.3, 1.3),
    "brassplate": (0.0, 0.05, -0.3, 0.3),
    "walllantern": (0.0, 0.05, -0.1, 0.1),
    "embassydoor": (-0.1, 0.1, -1.7, 1.7),
    "minitrim": (-0.1, 0.1, -0.1, 0.1),
    "beacon": (-0.1, 0.1, -0.1, 0.1),
    "tracks": (-0.1, 0.1, -0.1, 0.1),
    "snowfield": (-0.1, 0.1, -0.1, 0.1),
    "snowgun": (-0.7, 0.9, -0.5, 0.5),
    "jacket": (-0.1, 0.1, -0.1, 0.1),
    "embassyleaf": (0.0, 1.13, -0.03, 0.03),
    "redbag": (-0.4, 0.4, -0.3, 0.3),
}
FLAT = {"tracks", "snowfield", "minitrim", "beacon", "jacket"}
ENTERED = {"riverbench", "embassydoor"}
ON_WALL = {"strassenschild", "brassplate", "walllantern", "embassydoor"}
WINTER_DAY, WINTER_NIGHT = {"night": 0, "weather": "snow"}, {"night": 1, "weather": "snow"}


def snow(*at):
    return [("snowfield", x, z, k * 67, {"size": 0.8 + 0.15 * (k % 3)}) for k, (x, z) in enumerate(at)]


SCENES = {
    f"{FILM}@kampa-park": {
        "key": "bench",
        "len": 28,
        "needs": WINTER_NIGHT,
        "view": (1.6, 4.6, 1.9, 10.5, 0.6, 1.1),
        "things": [
            ("riverbench", 8.6, 0.8, 0),
            *snow((5.0, 0.0), (8.4, -4.5), (10.6, 3.6), (4.4, 7.4), (2.0, -4.6), (11.0, -1.4)),
            ("tracks", 6.0, -2.4, 95),
            ("snowgun", 5.0, -9.4, 20),
            ("lamp", 2.6, -7.6, 40),
            ("camera", 4.4, -4.4, 48),
        ],
        "swaps": [(23.1, None, "jacket", 9.1, -1.7, 30)],
        "acts": [
            a("Jason Bourne", "redjacket",
              (0, 8.7, 0.8, 0, SIT), (7.4, 8.95, 0.8, 0, SIT), (8.2, 9.7, 0.8, 0, STAND), (18.2, 9.7, 0.8, 90, AIM),
              (20.6, 9.7, 0.8, 90, HANDS), (22.0, 9.7, 0.8, None, RUN), (23.2, 9.2, -1.6, None, RUN),
              (27.0, 0.8, -4.4, None, STAND),
              items=((11.4, 17.4, "baton"), (18.0, 21.6, "gun"), (22.3, 23.1, "coat")), then=(22.3, "ochre")),
            a(None, "policeman",
              (0, 9.6, 9.0, -90, STAND), (1, 9.6, 9.0, None, WALK), (6.2, 9.9, 3.0, -90, POINT), (8.4, 9.9, 3.0, None, WALK),
              (9.0, 9.8, 2.2, -90, FIGHT),
              items=((0, 11.4, "baton"),)),
            a(None, "policeman",
              (0, 9.6, -8.0, 90, STAND), (1, 9.6, -8.0, None, WALK), (6.2, 9.9, -1.6, 90, POINT), (10.8, 9.9, -1.6, 90, FIGHT),
              items=((0, 16.0, "baton"),)),
        ],
        # prodded once too often: he has the baton out of the hand, and two are down in seven seconds
        "fights": [
            (9.6, 1, 0, "prod", "takes"), (10.7, 0, 1, "wrist", "held"), (11.7, 0, 1, "cross", "takes"),
            (12.8, 2, 0, "strike", "ducks"), (13.6, 0, 2, "body", "takes"), (14.6, 0, 1, "strike", "drops"),
            (15.6, 2, 0, "swing", "blocks"), (16.4, 0, 2, "grab", "held"), (17.2, 0, 2, "throw", "thrown"),
        ],
        "cues": [],
        "lights": [
            lit("pool", 7.5, 0.5, 0.06, 13, 12, MOON, 0.55),
            lit("ball", 9.0, 0.8, 1.4, 5, 3.4, 0x9CC4FF, 0.3),
            *[lit("ball", 128, z, 5.0, 5, 5, WARM, 0.9) for z in (-50, -34, -18, -2, 14, 30, 46, 62)],
        ],
    },
    f"{FILM}@17-listopadu": {
        "key": "arrival",
        "len": 24,
        "needs": WINTER_NIGHT,
        "view": (17.5, 17.5, 1.9, -8.0, 12.6, 1.6),
        "things": [
            *snow((10, 17), (5, 13), (-1, 15), (-6, 11.6), (14, 20), (8, 20), (0, 19), (-7, 17)),
            ("tracks", 8.6, 15.6, 190),
            ("tracks", 0.6, 14.4, 186),
            ("strassenschild", 1.0, 5.9, 90),
            ("police", -9.4, 17.4, 150),
            ("beacon", -9.4, 17.4, 150),
            ("fogger", -7.6, 20.8, -40),
            ("camera", 15.2, 14.8, 180),
        ],
        "acts": [
            a("Jason Bourne", "redjacket",
              (0, 13.0, 16.4, 188, STAND), (2, 13.0, 16.4, None, WALK), (12, 1.6, 14.6, None, WALK), (20.5, -8.0, 13.2, 185, STAND)),
        ],
        "cues": [],
        "lights": [
            lit("pool", 2, 15, 0.06, 34, 15, MOON, 0.6),
            lit("wall", 0, 6.2, 3.2, 22, 7, MOON, 0.35, 90),
            lit("ball", -9.4, 17.4, 1.7, 5, 3.4, 0x2A5CFF, 1.3, 0, 1),
            lit("pool", -8, 16, 0.07, 13, 11, 0x2A5CFF, 0.8, 0, 1),
            lit("ball", -26, 12, 6, 3, 3, WARM, 0.8),
            lit("ball", -48, 13, 6, 3, 3, WHITE, 0.8),
        ],
    },
    f"{FILM}@petschek-palace": {
        "key": "bank",
        "len": 24,
        "needs": WINTER_DAY,
        "view": (15.0, -7.0, 4.6, 1.0, 0.4, 2.3),
        "things": [
            ("brassplate", 2.0, 2.3, 0),
            ("brassplate", 2.0, -0.4, 0),
            ("walllantern", 0.9, 5.2, 0),
            ("crossign", 5.0, 5.2, -20),
            ("saloon", 7.4, 9.4, 90, {"color": RED}),
            ("liftback", 7.4, -9.0, 90, {"color": BLUE}),
            *snow((4.2, 0.6), (4.4, -5.4), (4.6, 9.0), (8.6, 2.0), (9.6, -4.4)),
            ("snowgun", 11.6, 8.6, 200),
            ("camera", 11.4, -3.4, 165),
        ],
        "acts": [
            a("Jason Bourne", "ochrebag",
              (0, 1.9, 0.0, 0, STAND), (2, 1.9, 0.0, None, WALK), (5.5, 4.4, -0.6, 0, STAND), (8.5, 4.4, -0.6, 80, STAND),
              (11, 4.4, -0.6, None, WALK), (19, 4.2, -9.6, None, STAND)),
            a(None, "policeman", (0, 4.4, 14.0, -90, STAND), (4, 4.4, 14.0, None, WALK), (13.5, 3.8, 3.4, -90, STAND)),
            a(None, "policeman", (0, 3.4, 14.4, -90, STAND), (4, 3.4, 14.4, None, WALK), (13.6, 2.9, 3.6, -90, STAND)),
            *crowd("winterfolk", (3.8, -7.4, 100), (3.0, -12.0, 80)),
        ],
        "cues": [],
        "lights": [lit("wall", 1.2, 5.2, 2.8, 2.2, 2.2, WARM, 0.35)],
    },
    f"{FILM}@panska-7": {
        "key": "consulate",
        "len": 22,
        "needs": WINTER_DAY,
        "view": (8.6, 6.4, 1.8, 1.4, -1.4, 1.5),
        "things": [
            ("embassydoor", 0.75, 0, 0),
            *snow((3.4, -3.0), (3.6, 3.2), (6.2, 0.2), (3.6, -8.4)),
            ("tracks", 3.2, -5.4, 92),
            ("saloon", 5.8, -10.0, 90, {"color": BLACK}),
            ("snowgun", 8.6, -4.4, 160),
            ("camera", 3.6, 6.6, 247),
        ],
        # the guard has the door opened for him, and it falls shut behind him
        "movers": [leaf("embassyleaf", "embassydoor", 0.89, 1.13, -90, -12, 14.6, 19.0)],
        "acts": [
            a("Jason Bourne", "ochrebag",
              (0, 3.0, -11.0, 90, STAND), (1, 3.0, -11.0, None, WALK), (9.5, 2.2, -0.4, 150, STAND), (10.5, 2.2, -0.4, 150, POINT),
              (14, 2.2, -0.4, 170, STAND), (16, 2.2, -0.4, None, WALK), (17, 1.0, 0.5, None, WALK), (18.6, -1.3, 0.5, None, STAND), gone=True, into=True),
            a(None, "policeman", (0, 1.5, 1.9, 0, STAND), (9.8, 1.5, 1.3, -60, STAND), (13, 1.5, 1.3, -60, POINT), (14.2, 1.5, 1.8, -40, STAND)),
            a(None, "fur", (0, 2.6, -14.0, 90, STAND), (4, 2.6, -14.0, None, WALK), (14, 3.8, -3.0, None, WALK), (20, 3.8, 3.0, 90, STAND)),
        ],
        "cues": [],
    },
    f"{FILM}@v-cipu": {
        "key": "redcar",
        "len": 22,
        "needs": WINTER_DAY,
        "view": (-5.4, 0.2, 1.6, 4.4, 2.0, 1.1),
        "things": [
            ("mini", 4.0, 1.8, 180, {"color": RED}),
            ("minitrim", 4.0, 1.8, 180),
            *snow((1.0, 0.6), (4.0, -2.4), (7.4, 3.8), (-2.4, 3.0), (8.6, -0.4)),
            ("saloon", 13.0, 3.6, 180, {"color": BLACK}),
            ("snowgun", 1.6, -5.2, 40),
            ("camera", -4.2, -3.2, 35),
        ],
        "acts": [
            a("Marie Kreutz", "marie",
              (0, 4.4, 3.5, 200, STAND), (5, 4.4, 3.5, 200, POINT), (8, 4.4, 3.5, 210, STAND), (14, 4.4, 3.5, 180, HANDS),
              (17, 4.4, 3.5, -90, STAND)),
            a("Jason Bourne", "ochrebag",
              (0, -1.6, -3.6, 40, STAND), (1, -1.6, -3.6, None, WALK), (5, 1.6, -0.2, 40, STAND), (8, 1.6, -0.2, 40, POINT),
              (12, 1.6, -0.2, 40, STAND), (15, 1.6, -0.2, None, WALK), (17.6, 4.2, 0.4, 90, STAND)),
        ],
        "cues": [],
    },
}  # fmt: skip
