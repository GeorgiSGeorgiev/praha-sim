"""What the scenes are written with."""

from __future__ import annotations

STAND, WALK, RUN, AIM, FIGHT, FALL, HANDS, SIT, _, POINT, DUCK = range(11)
LIGHT = {"pool": 0, "wall": 1, "ball": 2, "shaft": 3}
# colours of web render/street/looks.ts HEX
CREAM, BLACK, GOLD, BROWN, RED, BLUE = range(6)

# What common things take up (x0, x1, z0, z1).
BOX = {
    "camera": (-0.8, 0.8, -0.7, 0.7),
    "crane": (-1.9, 2.0, -1.1, 1.1),
    "lamp": (-0.8, 0.8, -0.8, 0.8),
    "tent": (-1.7, 1.7, -1.7, 1.7),
    "table": (-1.3, 1.3, -0.7, 0.7),
    "rail": (-3.0, 3.0, -0.6, 0.6),
    "mat": (-1.4, 1.4, -1.1, 1.1),
    "carpet": (-3.5, 3.5, -1.1, 1.1),
    "bench": (-0.95, 0.95, -0.4, 0.4),
    "balloon": (-0.6, 0.6, -0.6, 0.6),
    "fogger": (-0.7, 1.0, -0.6, 0.6),
    "generator": (-1.2, 1.2, -0.7, 0.7),
    "saloon": (-2.5, 2.5, -1.0, 1.0),
    "liftback": (-2.2, 2.2, -0.95, 0.95),
    "suv": (-2.4, 2.4, -1.05, 1.05),
    "sportRed": (-2.4, 2.4, -1.1, 1.1),
    "muscle": (-2.5, 2.5, -1.0, 1.0),
    "mini": (-1.6, 1.6, -0.85, 0.85),
    "van": (-2.8, 2.8, -1.15, 1.15),
    "truck": (-4.2, 4.2, -1.3, 1.3),
    "police": (-2.3, 2.3, -0.95, 0.95),
    "snow": (-0.1, 0.1, -0.1, 0.1),
    "slush": (-0.1, 0.1, -0.1, 0.1),
    "cable": (-0.1, 0.1, -0.1, 0.1),
}
FLAT = {"snow", "slush", "carpet", "mat", "cable"}  # one walks over it


def a(role, look, *steps, gone=False):
    """Someone: whose role, what they wear, seconds – x – z – the way they look – what they do – height."""
    return {"role": role, "look": look, "steps": [list(s) for s in steps], "gone": gone}


def still(look, x, z, turn, act=STAND, y=0.0):
    return a(None, look, (0, x, z, turn, act, y))


def crowd(look, *at):
    return [still(look, x, z, t) for x, z, t in at]


def car(name, color, *steps):
    """A thing that moves: seconds, x, z, the way it looks (None: along the way)."""
    return {"name": name, "color": color, "steps": [[t, x, z, h, WALK] for t, x, z, h in steps]}


def lit(kind, x, z, y, wide, high, colour, strength, turn=0, flicker=0):
    return (kind, x, z, y, wide, high, colour, strength, turn, flicker)


def headlights(x, z, turn):
    """The lights of a car that stands: two cold cones before it, two red points behind it."""
    import math

    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))

    def at(u, v):
        return x + c * u - s * v, z + s * u + c * v

    out = [lit("pool", *at(6.5, 0), 0.05, 10, 7, 0xDCE8FF, 0.5, turn)]
    for v in (-0.68, 0.68):
        out += [
            lit("ball", *at(2.4, v), 0.66, 1.5, 1.1, 0xEAF2FF, 1.5),
            lit("ball", *at(-2.4, v), 0.8, 0.8, 0.6, 0xFF2018, 1.0),
        ]
    return out
