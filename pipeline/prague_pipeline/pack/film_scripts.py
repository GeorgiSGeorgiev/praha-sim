"""What is played on each film set, and what stands there (M9 part 13 C, plan C2).

One scene per place, in its own frame (metres): +x is where the main camera is and looks from, z across. The
large thing one knows the film by stands round x = 0 with its front to +x; the crew keeps behind the camera.
What happens is from data/curated/film_scenes.*.yaml; where exactly somebody stands is ours. film_layout.py
turns a scene and moves it until it fits the free ground.

things: name, x, z, turn (degrees), needed.  acts: whose role (None: nobody known), what they wear (web
render/street/film/dress.ts), steps: seconds, x, z, the way they look (degrees; None: along the way), what
they do from then on, height.  `gone`: they do not walk back to their mark, they are there again.
`into`: through a door with the last step.  `then`: seconds, what they wear from then on.
fights: seconds it lands, who, whom (numbers of acts; -1: gets up again), move, what the other one does (web
core/acting/moves.ts).  shots: seconds, who, at whom (-1: at the place), x, z, height, what it hits (metal,
stone, glass, person, water).  stairs: x, z, turn, long, wide, one step deep.  rails: x, z, x, z, height.
cues: seconds, what, x, z, height, how long.  swaps: seconds, before, after, x, z, turn.
"""

from __future__ import annotations

from .scenes import ballerina, bladerunner, bourne, casino, mission, xxx
from .scenes.kit import BOX as KIT_BOX
from .scenes.kit import FLAT as KIT_FLAT
from .scenes.kit import LIGHT as LIGHT

STAND, WALK, RUN, AIM, FIGHT, FALL, HANDS, SIT, _, POINT, DUCK = range(11)

# What the large things take up (x0, x1, z0, z1), with the timber behind them.
BOX = {
    "wreck": (-2.5, 2.5, -1.1, 2.5),
    "balloon": (-0.6, 0.6, -0.6, 0.6),
    "fogger": (-0.7, 1.0, -0.6, 0.6),
    "spytable": (-1.0, 1.0, -0.5, 0.5),
    "greymonitor": (-0.5, 0.5, -0.7, 0.7),
    "palm": (-0.7, 0.7, -0.7, 0.7),
    "snow": (-0.1, 0.1, -0.1, 0.1),
    "snowgun": (-0.7, 0.9, -0.5, 0.5),
    "bench": (-0.95, 0.95, -0.4, 0.4),
    "mini": (-1.6, 1.6, -0.85, 0.85),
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
ENTERED = {"bench", "mat"}


SCENES: dict[str, dict] = {}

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

# ---- the films made anew (docs/film-shoots.md): scenes/, each on its real place
FRAMES: dict = {}
ON_WALL: set[str] = set()
for _m in (ballerina, mission, casino, bourne, xxx, bladerunner):
    BOX |= _m.BOX
    FLAT |= _m.FLAT
    ENTERED |= _m.ENTERED
    ON_WALL |= _m.ON_WALL
    FRAMES |= _m.FRAMES
    for _k, _s in _m.SCENES.items():
        rows = [(q[:4], q[4] if len(q) > 4 else {}) for q in _s["things"]]
        SCENES[_k] = {**_s, "things": [(*q, True, o) for q, o in rows]}
BOX |= {k: v for k, v in KIT_BOX.items() if k not in BOX}
FLAT |= KIT_FLAT
