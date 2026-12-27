"""What is played on each film set, and what stands there (M9 part 13 C, plan C2).

One scene per place, in its own frame (metres): +x is where the main camera is and looks from, z across. The
large thing one knows the film by stands round x = 0 with its front to +x; the crew keeps behind the camera.
What happens is from data/curated/film_scenes.*.yaml; where exactly somebody stands is ours. film_layout.py
turns a scene and moves it until it fits the free ground.

things: name, x, z, turn (degrees), needed.  acts: whose role (None: nobody known), what they wear (web
render/street/film/dress.ts), steps: seconds, x, z, the way they look (degrees; None: along the way), what
they do from then on, height.  `gone`: they do not walk back to their mark, they are there again.
cues: seconds, what, x, z, height, how long.  swaps: seconds, before, after, x, z, turn.
"""

from __future__ import annotations

STAND, WALK, RUN, AIM, FIGHT, FALL, HANDS, SIT, _, POINT, DUCK = range(11)

# What the large things take up (x0, x1, z0, z1), with the timber behind them.
BOX = {
    "aquarium": (-4.9, 1.3, -5.6, 5.6),
    "wreck": (-2.5, 2.5, -1.1, 2.5),
    "balloon": (-0.6, 0.6, -0.6, 0.6),
    "fogger": (-0.7, 1.0, -0.6, 0.6),
    "spytable": (-1.0, 1.0, -0.5, 0.5),
    "office": (-4.3, 2.7, -4.0, 4.0),
    "greymonitor": (-0.5, 0.5, -0.7, 0.7),
    "poker": (-2.4, 2.4, -2.4, 2.4),
    "rearing": (-1.6, 1.4, -0.9, 0.9),
    "miami": (-2.0, 2.0, -4.9, 4.9),
    "palm": (-0.7, 0.7, -0.7, 0.7),
    "palacewall": (-1.8, 1.6, -4.2, 4.2),
    "snow": (-0.1, 0.1, -0.1, 0.1),
    "snowgun": (-0.7, 0.9, -0.5, 0.5),
    "bench": (-0.95, 0.95, -0.4, 0.4),
    "willow": (-0.4, 0.4, -0.4, 0.4),
    "mini": (-1.6, 1.6, -0.85, 0.85),
    "trayrail": (-6.4, 7.8, -1.8, 1.9),
    "club": (-1.9, 1.7, -5.1, 5.1),
    "dining": (-4.3, 0.3, -3.7, 3.7),
    "scaffold": (-1.3, 1.3, -1.3, 1.3),
    "rounddoor": (-2.1, 1.2, -5.2, 5.2),
    "hotel": (-2.0, 2.7, -6.1, 6.1),
    "concierge": (-0.5, 0.5, -1.0, 1.0),
    "dancer": (-0.55, 0.55, -0.4, 0.4),
    "gunshop": (-4.4, 1.7, -4.7, 4.7),
    "grenades": (-0.55, 0.55, -0.4, 0.4),
    "spinner": (-7.1, 2.8, -1.5, 1.5),
    "advert": (-1.7, 0.1, -2.8, 2.8),
    "noodles": (-2.2, 1.7, -3.0, 3.0),
    "station": (-3.9, 2.7, -6.1, 6.1),
    "saloon": (-2.5, 2.5, -1.0, 1.0),
    "suv": (-2.4, 2.4, -1.05, 1.05),
    "sportRed": (-2.4, 2.4, -1.1, 1.1),
    "camera": (-0.8, 0.8, -0.7, 0.7),
    "crane": (-1.9, 2.0, -1.1, 1.1),
    "lamp": (-0.8, 0.8, -0.8, 0.8),
    "sign": (-0.4, 0.4, -0.35, 0.9),
    "mat": (-1.4, 1.4, -1.1, 1.1),
}
FLAT = {"snow"}  # one walks over it
# One walks into these, sits at them or lands on them: the scene is made for it.
ENTERED = {"aquarium", "office", "miami", "palacewall", "bench", "dining", "trayrail", "club", "rounddoor"}
ENTERED |= {"concierge", "hotel", "gunshop", "noodles", "station", "mat"}


def a(role, look, *steps, gone=False):
    return {"role": role, "look": look, "steps": [list(s) for s in steps], "gone": gone}


def still(look, x, z, turn, act=STAND, y=0.0):
    return a(None, look, (0, x, z, turn, act, y))


def crowd(look, *at):
    return [still(look, x, z, t) for x, z, t in at]


SCENES: dict[str, dict] = {
    # ---- Mission: Impossible
    "film-mission-impossible-1996@charles-bridge": {
        "key": "bridge",
        "len": 24,
        "things": [
            ("balloon", -1.6, 9.5, 0, True),
            ("balloon", -1.6, -9.5, 0, True),
            ("fogger", 0.6, -6.5, 100, True),
            ("fogger", 2.3, 7.4, -100, False),
            ("spytable", 1.9, 5.2, 90, False),
            ("camera", 2.4, -2.6, 150, True),
        ],
        "acts": [
            a(
                "Jim Phelps",
                "darkcoat",
                (0, -0.6, -5.5, 90, STAND),
                (1, -0.6, -5.5, None, WALK),
                (5, -1.6, 0.0, -90, POINT),
                (8.5, -1.9, 0.0, 0, HANDS),
                (10.5, -2.4, 0.1, 0, FALL, 0.0),
                (11.6, -3.6, 0.1, 0, FALL, 1.1),
                (13.2, -7.0, 0.2, 0, FALL, -8.0),
                gone=True,
            ),
            a(
                "Ethan Hunt",
                "tuxblack",
                (0, 0.4, 9.0, -90, STAND),
                (12, 0.4, 9.0, None, RUN),
                (15, -2.0, 1.4, 180, POINT),
                (19, -2.0, 1.4, None, WALK),
                (21, -2.0, -1.4, 180, DUCK),
            ),
        ],
        "cues": [(8.4, "shot", 1.2, -8.0, 1.4, 0.3), (13.0, "splash", -7.5, 0.2, -8.0, 2.5)],
    },
    "film-mission-impossible-1996@na-kampe": {
        "key": "carfire",
        "len": 22,
        "things": [
            ("wreck", 0, 0, 20, True),
            ("fogger", -1.5, -6, 90, False),
            ("fogger", -1.5, 6.5, -90, False),
            ("balloon", -4, 4.5, 0, False),
            ("spytable", 8.5, -5, 90, False),
            ("camera", 9.5, 0.5, 180, True),
            ("camera", 7.5, 5.5, 215, False),
        ],
        "swaps": [(6.0, "saloon", "wreck", 0, 0, 20)],
        "acts": [
            a(
                "Ethan Hunt",
                "tuxblack",
                (0, 7.6, -4.0, 160, STAND),
                (1, 7.6, -4.0, None, WALK),
                (6, 3.8, -2.6, 180, FALL),
                (6.7, 5.4, -3.2, 180, FALL),
                (10, 5.4, -3.2, 180, DUCK),
                (13, 5.4, -3.2, 180, STAND),
                (15.5, 5.4, -3.2, None, RUN),
                (18.5, 6.0, -8.5, None, STAND),
            ),
            a(
                None,
                "policeman",
                (0, 5.5, 8.5, 200, STAND),
                (12, 5.5, 8.5, None, RUN),
                (16, 3.6, 3.6, 200, POINT),
            ),
            a(
                None,
                "policeman",
                (0, 6.7, 8.5, 200, STAND),
                (12.4, 6.7, 8.5, None, RUN),
                (16, 4.8, 4.4, 200, STAND),
            ),
        ],
        "cues": [(6.0, "blast", 0, 0, 0, 15.5)],
    },
    "film-mission-impossible-1996@old-town-square": {
        "key": "aquarium",
        "len": 19,
        "things": [
            ("aquarium", 0, 0, 0, True),
            ("spytable", 8.0, -5.5, 90, False),
            ("camera", 10.5, -1.5, 180, True),
            ("camera", 6.0, 6.0, 215, False),
            ("mat", 5.2, 1.0, 10, False),
        ],
        "swaps": [(8.6, "tank", "shards", 0, 0, 0)],
        "acts": [
            a(
                "Ethan Hunt",
                "tuxblack",
                (0, -1.5, 0.95, -90, SIT, 0.12),
                (6.0, -1.5, 0.95, -90, STAND, 0.12),
                (7.0, -1.5, 0.95, None, WALK, 0.12),
                (8.8, -0.7, 0.9, 0, STAND, 0.12),
                (9.1, -0.7, 0.9, None, RUN, 0.12),
                (9.6, 0.3, 0.9, 0, RUN, 0.85),
                (10.0, 1.5, 0.9, 0, RUN, 0.95),
                (10.4, 2.5, 0.9, 0, RUN, 0.0),
                (13.2, 8.2, 3.4, None, STAND),
            ),
            a(
                "Eugene Kittridge",
                "suit",
                (0, -1.5, -0.95, 90, SIT, 0.12),
                (8.7, -1.5, -0.95, 90, DUCK, 0.12),
                (13, -1.5, -0.95, 60, POINT, 0.12),
            ),
            a(None, "gown", (0, -1.6, 4.8, -90, SIT, 0.12), (8.8, -1.6, 4.8, -90, DUCK, 0.12)),
            a(None, "suit", (0, -1.6, -4.8, 90, SIT, 0.12), (8.8, -1.6, -4.8, 90, HANDS, 0.12)),
        ],
        "cues": [(8.6, "burst", 0.9, 0, 1.7, 4.5), (8.6, "shot", 0.8, 0.0, 1.6, 0.4)],
    },
    # ---- Casino Royale
    "film-casino-royale-2006@danube-house": {
        "key": "office",
        "len": 19,
        "inside": True,
        "things": [
            ("office", 0, 0, 0, True),
            ("greymonitor", 6.6, -3.4, 0, True),
            ("camera", 6.2, 0.4, 180, True),
            ("camera", 4.0, 4.6, 225, False),
            ("snowgun", 0.5, 6.0, 180, False),
        ],
        "acts": [
            a(
                "James Bond",
                "peacoat",
                (0, -2.42, 0.0, 0, SIT, 0.1),
                (12.5, -2.42, 0.0, 0, STAND, 0.1),
                (13.6, -2.42, 0.0, 0, AIM, 0.1),
                (17, -2.42, 0.0, 0, STAND, 0.1),
            ),
            a(
                "Dryden",
                "greysuit",
                (0, 2.1, 2.2, 180, STAND, 0.1),
                (1.5, 2.1, 2.2, None, WALK, 0.1),
                (4.6, -0.5, 0.3, 180, STAND, 0.1),
                (8.5, -0.5, 0.3, 180, AIM, 0.1),
                (12.0, -0.5, 0.3, 180, STAND, 0.1),
                (14.6, -0.5, 0.3, 180, FALL, 0.1),
            ),
        ],
        "cues": [(14.5, "shot", -1.75, 0.1, 1.45, 0.3)],
    },
    "film-casino-royale-2006@vitkov-memorial": {
        "key": "bodies",
        "len": 21,
        "inside": True,
        "things": [
            ("poker", 0, 0, 0, True),
            ("rearing", -0.6, 5.4, -25, True),
            ("camera", 7.8, 1.0, 180, True),
            ("camera", 5.2, -5.4, 135, False),
        ],
        "acts": [
            a(
                "James Bond",
                "leather",
                (0, 6.2, 4.6, 200, STAND),
                (1, 6.2, 4.6, None, WALK),
                (5, 3.5, 2.0, -90, FIGHT),
                (13.5, 3.5, 2.0, -90, STAND),
                (15, 3.5, 2.0, None, WALK),
                (19, 6.4, -2.6, None, STAND),
            ),
            a(
                "Alex Dimitrios",
                "linen",
                (0, 3.0, -1.0, 180, POINT),
                (3.5, 3.0, -1.0, None, WALK),
                (5, 3.5, 1.1, 90, FIGHT),
                (13.2, 3.5, 1.1, 90, FALL),
            ),
            still("blackhat", 2.6, 6.6, 190),
            *crowd("summer", (1.8, 7.8, 200), (-3.4, 2.2, -30), (-3.2, -2.4, 20), (2.0, -4.0, 130)),
        ],
        "cues": [],
    },
    "film-casino-royale-2006@ministry-of-transport": {
        "key": "miami",
        "len": 22,
        "things": [
            ("miami", 0, 0, 0, True),
            ("palm", 3.2, -4.2, 0, True),
            ("palm", 3.2, 4.2, 120, True),
            ("palm", 7.5, -6.2, 220, False),
            ("palm", 5.3, 8.0, 60, False),
            ("sportRed", 5.6, -6.6, 80, False),
            ("camera", 11, 1.0, 180, True),
        ],
        "acts": [
            a(
                "James Bond",
                "leather",
                (0, 0.6, 0.0, 0, STAND),
                (2, 0.6, 0.0, None, WALK),
                (6, 4.8, 0.3, 20, POINT),
                (13, 4.8, 0.3, None, WALK),
                (18, 9.0, 4.6, None, STAND),
            ),
            a(
                None,
                "bagman",
                (0, 7.0, 3.4, 200, STAND),
                (9, 7.0, 3.4, 200, POINT),
                (12, 7.0, 3.4, None, WALK),
                (18, 9.2, 8.6, None, STAND),
            ),
            *crowd(
                "summer",
                (3.6, 2.0, 180),
                (4.4, 2.7, 200),
                (3.4, -1.6, 180),
                (6.0, -2.4, 160),
                (6.9, -1.6, 190),
                (5.6, 4.6, 215),
            ),
            still("parka", 6.4, 5.6, 200),
        ],
        "cues": [],
    },
    # ---- The Bourne Identity
    "film-the-bourne-identity-2002@senovazne-namesti-13": {
        "key": "wall",
        "len": 27,
        "things": [
            ("palacewall", 0, 0, 0, True),
            ("snowgun", 3.4, -5.8, 100, True),
            ("mat", 1.4, 2.9, 90, False),
            ("camera", 7.2, 0.4, 180, True),
            ("crane", 7.0, 5.4, 200, False),
        ],
        "movers": [
            {
                "name": "redbag",
                "color": 4,
                "steps": [
                    [0, 0.3, 2.2, 0, 0, 5.69],
                    [12, 0.3, 2.2, 0, 0, 5.69],
                    [12.5, 1.0, 2.3, 0, 0, 4.9],
                    [13.4, 1.9, 2.4, 40, 0, 0.0],
                ],
            }
        ],
        "acts": [
            a(
                "Jason Bourne",
                "ochre",
                (0, 0.95, -2.2, 0, STAND, 5.8),
                (3, 0.95, -2.2, None, WALK, 5.8),
                (4.5, 0.95, -1.55, 90, STAND, 5.8),
                (5, 0.95, -1.55, None, WALK, 5.8),
                (5.8, 0.28, -1.1, None, WALK, 5.69),
                (8.6, 0.28, 1.3, 180, STAND, 5.69),
                (10, 0.28, 1.3, 180, HANDS, 5.69),
                (11.2, 0.8, 1.3, 180, HANDS, 4.7),
                (18, 0.45, 1.3, 180, HANDS, 2.2),
                (19.5, 0.45, 1.3, 180, HANDS, 2.2),
                (20.1, 0.75, 1.3, 180, DUCK, 0.0),
                (21.2, 0.75, 1.3, None, WALK, 0.0),
                (25.4, 4.4, 3.6, None, STAND, 0.0),
                gone=True,
            ),
            a(None, "marine", (0, 0.9, -3.45, 90, STAND, 5.8), (13, 0.9, -3.45, 60, POINT, 5.8)),
        ],
        "cues": [],
    },
    "film-the-bourne-identity-2002@kampa-park": {
        "key": "bench",
        "needs": "snow",
        "len": 24,
        "things": [
            ("bench", 0, 0, -90, True),
            ("willow", -2.6, 3.4, 0, False),
            ("willow", -2.4, -4.2, 90, False),
            ("camera", 7.4, -0.4, 180, True),
            ("camera", 4.5, 5.0, 220, False),
        ],
        "swaps": [(16.5, None, "jacket", 2.4, -1.5, 30)],
        "acts": [
            a(
                "Jason Bourne",
                "redjacket",
                (0, 0.0, 0.2, 0, SIT),
                (8, 0.55, 0.2, 0, STAND),
                (9, 0.75, 0.2, 0, FIGHT),
                (13, 0.75, 0.2, 0, AIM),
                (15.5, 0.75, 0.2, 0, HANDS),
                (18, 0.75, 0.2, None, RUN),
                (22, 5.6, -6.5, None, STAND),
            ),
            a(
                None,
                "policeman",
                (0, 6.0, 1.9, 180, STAND),
                (1, 6.0, 1.9, None, WALK),
                (4.6, 1.75, 0.9, 200, POINT),
                (9, 1.75, 0.9, 200, FIGHT),
                (11.2, 1.75, 0.9, 200, FALL),
            ),  # fmt: skip
            a(
                None,
                "policeman",
                (0, 6.0, 0.6, 180, STAND),
                (1, 6.0, 0.6, None, WALK),
                (4.6, 1.85, -0.5, 170, STAND),
                (9, 1.85, -0.5, 170, FIGHT),
                (12.4, 1.85, -0.5, 170, FALL),
            ),  # fmt: skip
        ],
        "cues": [],
    },
    "film-the-bourne-identity-2002@v-cipu": {
        "key": "redcar",
        "len": 20,
        "things": [
            ("mini", 0, 0, 90, True),
            ("snowgun", -0.4, -4.2, 90, False),
            ("camera", 5.4, -1.2, 180, True),
        ],
        "acts": [
            a(
                "Marie Kreutz",
                "marie",
                (0, 1.5, 1.5, -40, STAND),
                (6, 1.5, 1.5, -40, POINT),
                (9, 1.5, 1.5, -40, STAND),
                (15, 1.5, 1.5, None, WALK),
                (16.2, 1.3, 0.5, 180, STAND),
            ),  # fmt: skip
            a(
                "Jason Bourne",
                "ochrebag",
                (0, 3.6, -5.2, 90, STAND),
                (1, 3.6, -5.2, None, WALK),
                (5, 2.5, 0.2, 130, STAND),
                (8, 2.5, 0.2, 130, POINT),
                (12, 2.5, 0.2, 130, STAND),
                (15, 2.5, 0.2, None, WALK),
                (17.4, 1.4, -1.9, 180, STAND),
            ),  # fmt: skip
        ],
        "cues": [],
    },
    # ---- xXx
    "film-xxx-2002@municipal-house": {
        "key": "sniper",
        "len": 18,
        "inside": True,
        "things": [
            ("dining", 0, 0, 0, True),
            ("scaffold", 10.5, -3.6, 160, True),
            ("camera", 6.4, 1.4, 185, True),
            ("camera", 4.0, 5.2, 225, False),
        ],
        "acts": [
            a(
                "Xander Cage",
                "fur",
                (0, -1.2, 1.05, -90, SIT, 0.12),
                (6.5, -1.2, 1.05, 0, POINT, 0.12),
                (10.5, -1.2, 1.05, 0, STAND, 0.12),
                (11, -1.2, 1.05, None, RUN, 0.12),
                (11.5, -0.35, 0.9, 0, RUN, 0.12),
                (11.9, 0.7, 0.8, None, RUN, 0.0),
                (14.6, 6.0, 5.6, None, STAND, 0.0),
            ),
            a("Yelena", "yelena", (0, -1.2, -1.05, 90, SIT, 0.12), (9.2, -1.2, -1.05, 90, DUCK, 0.12)),
            a(None, "sniper", (0, 10.0, -3.3, 160, DUCK, 5.3)),
        ],
        "cues": [
            (6.8, "gleam", -0.75, 1.05, 1.35, 3.0),
            (9.0, "shot", 8.9, -3.0, 5.9, 0.3),
        ],
    },
    "film-xxx-2002@radnicke-schody": {
        "key": "tray",
        "len": 13,
        "things": [
            ("trayrail", 0, 0, -90, True),
            ("camera", 7.0, -2.5, 180, True),
            ("crane", 6.0, 4.5, 200, False),
        ],
        "movers": [
            {
                "name": "tray",
                "color": 15,
                "steps": [
                    [0, 0.75, 6.0, -90, 0, 3.97],
                    [2.4, 0.75, 6.0, -90, 0, 3.97],
                    [6.6, 0.75, -4.4, -90, 0, 0.93],
                    [7.2, 0.75, -6.4, -90, 0, 0.2],
                ],
            }
        ],
        "acts": [
            a(
                "Xander Cage",
                "fur",
                (0, 0.75, 6.0, -90, STAND, 4.0),
                (2.4, 0.75, 6.0, -90, HANDS, 4.0),
                (6.6, 0.75, -4.4, -90, HANDS, 0.96),
                (7.2, 0.75, -6.4, -90, DUCK, 0.23),
                (8.4, 0.75, -6.4, None, RUN, 0.2),
                (10.5, 4.4, -8.4, None, STAND, 0.0),
                gone=True,
            ),
            a(None, "waiter", (0, -0.6, 5.6, -60, STAND, 3.0), (2.6, -0.6, 5.6, -80, POINT, 3.0)),
            a(None, "thug", (0, -0.5, 4.9, -90, STAND, 3.0), (3, -0.5, 4.9, -90, AIM, 3.0)),
        ],
        "cues": [(4.2, "shot", -0.4, 4.1, 4.4, 0.3), (5.0, "shot", -0.4, 4.1, 4.4, 0.3)],
    },
    "film-xxx-2002@old-town-square": {
        "key": "club",
        "len": 20,
        "things": [
            ("club", 0, 0, 0, True),
            ("camera", 10.0, 0.5, 180, True),
            ("crane", 8.0, 6.0, 200, False),
        ],
        "acts": [
            a(
                None,
                "tuxblack",
                (0, 8.4, -3.0, 160, STAND),
                (1, 8.4, -3.0, None, WALK),
                (7.5, 2.6, 0.0, 180, STAND),
                (9, 2.6, 0.0, 0, POINT),
                (12, 2.6, 0.0, None, WALK),
                (15, 0.4, 0.0, 180, STAND),
            ),
            a(None, "thug", (0, 1.2, 1.3, 0, STAND), (8, 1.2, 1.3, -40, POINT), (11, 1.2, 1.3, 0, STAND)),
            *[
                still("rocker", x, z, 180 + 12 * (k % 5 - 2), HANDS)
                for k, (x, z) in enumerate(
                    [
                        (3.2, 2.1),
                        (4.0, 3.0),
                        (3.4, 4.0),
                        (4.9, 2.0),
                        (5.0, 4.0),
                        (3.3, -2.6),
                        (4.1, -3.8),
                        (3.2, -4.6),
                        (5.4, -4.4),
                        (5.9, 3.1),
                    ]  # fmt: skip
                )
            ],
        ],
        "cues": [(t, "jet", 1.4, z, 0.6, 1.4) for t in (0.5, 5.0, 9.5, 14.0) for z in (-2.1, 2.1)],
    },
    # ---- Ballerina
    "film-ballerina-2025@rasinovo-naplavka": {
        "key": "door",
        "len": 21,
        "things": [
            ("rounddoor", 0, 0, 0, True),
            ("concierge", 2.3, 3.3, -60, True),
            ("dancer", 5.8, -4.2, 90, False),
            ("camera", 8.4, 1.2, 180, True),
        ],
        "acts": [
            a(
                "Eve Macarro",
                "eve",
                (0, 7.4, -1.0, 170, STAND),
                (1, 7.4, -1.0, None, WALK),
                (6.5, 2.4, 1.2, 60, POINT),
                (10.5, 2.4, 1.2, None, WALK),
                (12, 2.2, 0.0, 180, STAND),
                (14, 2.2, 0.0, None, WALK),
                (16, 0.5, 0.0, 180, STAND),
            ),
            a(
                "Prague Concierge",
                "concierge",
                (0, 1.5, 3.5, -60, STAND),
                (6.8, 1.5, 3.5, -50, POINT),
                (10, 1.5, 3.5, -50, STAND),
            ),  # fmt: skip
            still("doorman", 1.5, 1.45, 0),
            still("doorman", 1.5, -1.45, 0),
        ],
        "cues": [(7.5, "gleam", 2.5, 3.2, 1.2, 1.2)],
    },
    "film-ballerina-2025@nova-scena": {
        "key": "hotel",
        "len": 24,
        "things": [
            ("hotel", 0, 0, 0, True),
            ("saloon", 6.4, -5.0, 70, True),
            ("mat", 6.6, 3.2, 0, False),
            ("mat", 4.0, 5.0, 90, False),
            ("camera", 11.0, 0.4, 180, True),
            ("crane", 9.5, 6.5, 205, False),
        ],
        "acts": [
            a(
                "Eve Macarro",
                "eve",
                (0, 1.0, 0.5, 0, STAND),
                (5, 1.0, 0.5, None, RUN),
                (6.6, 4.4, 1.0, 30, FIGHT),
                (11, 4.4, 1.0, None, RUN),
                (12.4, 4.6, -3.0, 45, DUCK),
                (14, 4.6, -3.0, 45, AIM),
                (18.5, 4.6, -3.0, 45, STAND),
            ),
            a(
                "Daniel Pine",
                "pine",
                (0, 1.0, -0.6, 0, STAND),
                (5.4, 1.0, -0.6, None, RUN),
                (7.0, 3.7, -1.0, 20, AIM),
                (16.4, 3.7, -1.0, 20, FALL),
            ),
            a(
                "Lena",
                "lena",
                (0, 9.0, 4.4, 200, STAND),
                (15.5, 9.0, 4.4, 200, AIM),
                (17.5, 9.0, 4.4, 200, STAND),
            ),
            a(
                None,
                "cultist",
                (0, 9.2, 1.9, 190, STAND),
                (3, 9.2, 1.9, None, RUN),
                (6.4, 5.3, 1.5, 210, FIGHT),
                (10.8, 5.3, 1.5, 210, FALL),
            ),  # fmt: skip
            a(
                None,
                "cultist",
                (0, 8.6, 3.0, 200, STAND),
                (4, 8.6, 3.0, None, RUN),
                (6.6, 6.8, 1.2, 200, AIM),
                (9.2, 6.8, 1.2, 200, FALL),
            ),  # fmt: skip
            a(
                None,
                "cultist",
                (0, 8.0, -1.8, 180, STAND),
                (6, 8.0, -1.8, 175, AIM),
                (15.0, 8.0, -1.8, 175, FALL),
            ),
        ],
        "cues": [
            *[
                (t, "window", k, 0, 0, 0.25)
                for t, k in [
                    (0.6, 1),
                    (1.0, 1),
                    (1.7, 2),
                    (2.0, 5),
                    (2.6, 2),
                    (3.1, 6),
                    (3.3, 6),
                    (4.2, 5),
                    (7.8, 0),
                    (8.6, 7),
                    (13, 3),
                    (13.4, 3),
                ]
            ],  # fmt: skip
            (8.9, "shot", 4.6, -0.7, 1.5, 0.3),
            (9.1, "shot", 4.6, -0.7, 1.5, 0.3),
            (7.4, "shot", 7.1, -1.7, 1.5, 0.3),
            (12.8, "shot", 7.1, -1.7, 1.5, 0.3),
            (14.8, "shot", 5.2, -2.4, 1.5, 0.3),
            (16.3, "shot", 8.2, 4.0, 1.5, 0.3),
        ],
    },
    "film-ballerina-2025@hastalske-namesti": {
        "key": "gunshop",
        "len": 23,
        "inside": True,
        "things": [
            ("gunshop", 0, 0, 0, True),
            ("grenades", 2.6, -3.4, 20, True),
            ("mat", 5.8, 3.0, 0, False),
            ("camera", 8.5, -1.0, 180, True),
            ("camera", 3.4, 5.8, 230, False),
        ],
        "acts": [
            a(
                "Frank",
                "frank",
                (0, -1.7, -1.2, 0, POINT, 0.1),
                (6.5, -1.7, -1.2, 20, HANDS, 0.1),
                (8.5, -1.7, -1.2, 0, DUCK, 0.1),
            ),  # fmt: skip
            a(
                "Eve Macarro",
                "eve",
                (0, 0.3, -1.2, 180, STAND, 0.1),
                (6.2, 0.3, -1.2, None, RUN, 0.1),
                (7.6, 0.2, 1.4, 0, DUCK, 0.1),
                (9.5, 0.2, 1.4, 20, AIM, 0.1),
                (12.4, 0.2, 1.4, 20, POINT, 0.1),
                (14.2, 0.2, 1.4, 0, DUCK, 0.1),
                (18, 0.2, 1.4, 0, STAND, 0.1),
            ),
            a(
                None,
                "cultist",
                (0, 8.6, 3.8, 200, STAND),
                (4, 8.6, 3.8, None, RUN),
                (6, 6.2, 2.0, 190, AIM),
                (11, 6.2, 2.0, 190, FALL),
            ),  # fmt: skip
            a(
                None,
                "cultist",
                (0, 9.4, 2.4, 190, STAND),
                (5, 9.4, 2.4, None, RUN),
                (8, 6.4, 3.6, 200, AIM),
                (14.4, 6.4, 3.6, 200, FALL),
            ),  # fmt: skip
            a(
                None,
                "cultist",
                (0, 9.6, 0.4, 190, STAND),
                (8, 9.6, 0.4, None, RUN),
                (10, 7.2, 0.4, 175, AIM),
                (14.5, 7.2, 0.4, 175, FALL),
            ),  # fmt: skip
        ],
        "cues": [
            (6.5, "shot", 5.3, 1.8, 1.5, 0.3),
            (8.6, "shot", 5.5, 3.3, 1.5, 0.3),
            (9.2, "shot", 5.5, 3.3, 1.5, 0.3),
            (10.8, "shot", 1.1, 1.7, 1.55, 0.3),
            (12.9, "throw", 0.9, 1.6, 1.6, 1.4),
            (14.3, "boom", 6.6, 2.4, 0.2, 4.0),
        ],
    },
    # ---- Blade Runner 2099
    "film-blade-runner-2099@nova-scena": {
        "key": "neonstreet",
        "len": 22,
        "things": [
            ("advert", -1.5, 0, 0, True),
            ("noodles", 0.4, -6.4, 12, True),
            ("spinner", 0.6, 6.4, 15, True),
            ("sign", 2.4, -2.4, 0, False),
            ("sign", 2.2, 2.6, 0, False),
            ("camera", 10.0, 0.0, 180, True),
        ],
        "acts": [
            a(
                "Olwen Resch",
                "olwen",
                (0, 7.6, -4.2, 170, STAND),
                (1.5, 7.6, -4.2, None, WALK),
                (7, 3.8, -0.6, 70, STAND),
                (9.5, 3.8, -0.6, 70, AIM),
                (14, 3.8, -0.6, 70, STAND),
                (15.5, 3.8, -0.6, None, WALK),
                (19.5, 6.8, 3.0, None, STAND),
            ),
            a(
                "Cora",
                "cora",
                (0, 2.8, -3.2, 180, STAND),
                (7.5, 2.8, -3.2, None, RUN),
                (9.4, 4.4, 3.4, None, HANDS),
                (15, 4.4, 3.4, -120, STAND),
            ),
            *crowd("umbrella", (5.6, -2.6, 150), (6.4, 1.6, 200), (3.1, 1.4, 180), (6.0, 4.8, 220)),
            *[still("neonfolk", x, z, 192, SIT, 0.35) for x, z in [(2.1, -7.0), (1.9, -5.0)]],
        ],
        "cues": [(11.0, "shot", 4.0, 0.1, 1.5, 0.3)],
    },
    "film-blade-runner-2099@hradcanska-metro": {
        "key": "station",
        "len": 20,
        "things": [
            ("station", 0, 0, 0, True),
            ("sign", 4.4, -6.8, 0, False),
            ("camera", 8.2, 0.6, 180, True),
        ],
        "acts": [
            a(
                "Cora",
                "cora",
                (0, 0.4, -5.2, 90, STAND, 0.35),
                (1, 0.4, -5.2, None, WALK, 0.35),
                (6, 0.4, 0.2, 0, STAND, 0.35),
                (8.5, 0.4, 0.2, 150, POINT, 0.35),
                (11.5, 0.4, 0.2, None, RUN, 0.35),
                (13.6, 0.4, 5.2, None, STAND, 0.35),
            ),
            a(
                "Olwen Resch",
                "olwen",
                (0, 1.3, -5.6, 90, STAND, 0.35),
                (7, 1.3, -5.6, None, WALK, 0.35),
                (11, 1.3, -1.6, 90, AIM, 0.35),
                (16, 1.3, -1.6, 90, STAND, 0.35),
            ),
            *[
                still("umbrella" if k % 2 else "neonfolk", x, z, t, STAND, 0.35)
                for k, (x, z, t) in enumerate(
                    [(-1.2, -1.6, 0), (-1.0, 1.5, 20), (-1.1, 2.7, -20), (1.6, 3.4, 0), (1.5, 1.5, 10)]
                )
            ],  # fmt: skip
            still("neonfolk", -1.55, -3.6, 0, SIT, 0.68),
        ],
        "cues": [],
    },
}

# Jobs that the scene notes give in English only.
JOBS = {
    "gaffer": "vrchní osvětlovač",
    "first camera assistant": "první asistent kamery",
    "builder of the balloon lamps": "stavitel balonových světel",
    "Czech production manager": "vedoucí české produkce",
    "Czech production service": "česká produkční služba",
    "second unit director and camera": "režie a kamera druhého štábu",
    "first assistant director": "první asistent režie",
    "special effects floor supervisor": "vedoucí efektů na place",
}
