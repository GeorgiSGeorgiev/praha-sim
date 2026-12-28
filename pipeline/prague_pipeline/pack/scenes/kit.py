"""What the scenes are written with."""

from __future__ import annotations

STAND, WALK, RUN, AIM, FIGHT, FALL, HANDS, SIT, _, POINT, DUCK, RIDE, JUMP, DROP, SKID = range(15)
# How a car looks after a crash (web render/agents/batch.ts): in front, from its right or left, panes; ways of bending.
DENT_F, DENT_R, DENT_RIGHT, DENT_LEFT, SHATTER = 1 << 15, 1 << 16, 1 << 18, 1 << 19, 1 << 20
BENT = 1 << 21
LIGHT = {"pool": 0, "wall": 1, "ball": 2, "shaft": 3}
# colours of web render/street/looks.ts HEX
CREAM, BLACK, GOLD, BROWN, RED, BLUE = range(6)
CHAMPAGNE = 30
SLATE = 23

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
    "runner": (-0.32, 0.32, -1.1, 1.1),
    "bench": (-0.95, 0.95, -0.4, 0.4),
    "balloon": (-0.6, 0.6, -0.6, 0.6),
    "fogger": (-0.7, 1.0, -0.6, 0.6),
    "generator": (-1.2, 1.2, -0.7, 0.7),
    "coupe": (-2.38, 2.38, -0.95, 0.95),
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
    "burnt": (-2.3, 2.3, -1.0, 1.7),
}
FLAT = {"snow", "slush", "carpet", "runner", "mat", "cable"}  # one walks over it


def a(role, look, *steps, gone=False, items=(), inside=None, into=False, then=None):
    """Someone: whose role, what they wear, seconds – x – z – the way they look – what they do – height.

    `items`: from – to – what they have in the hand (web render/street/film/arms.ts); `inside`: from – to in a car, not seen.
    `into`: the last step leads through a door. `then`: from this second on they wear that."""
    out = {"role": role, "look": look, "steps": [list(s) for s in steps], "gone": gone}
    return (
        out
        | ({"items": [list(q) for q in items]} if items else {})
        | ({"inside": list(inside)} if inside else {})
        | ({"into": 1} if into else {})
        | ({"then": list(then)} if then else {})
    )


def still(look, x, z, turn, act=STAND, y=0.0):
    return a(None, look, (0, x, z, turn, act, y))


def crowd(look, *at):
    return [still(look, x, z, t) for x, z, t in at]


def car(name, color, *steps, hit=None, roll=None, seen=None, part=None):
    """A thing that moves: seconds, x, z, the way it looks (None: along the way). `hit`: when another one runs into
    it, how it looks from then on, to which side it rocks. `roll`: from – to it goes over onto its roof, to its right (1) or left (-1).
    A fifth number in a step, SKID: it looks where that step says while it moves. `seen`: there only from – to;
    `part`: it hangs on this other piece and lies on the ground as that does."""
    out = {
        "name": name,
        "color": color,
        "steps": [[t, x, z, h, *(act or [WALK])] for t, x, z, h, *act in steps],
    }
    out |= ({"seen": list(seen)} if seen else {}) | ({"part": part} if part else {})
    return out | ({"hit": list(hit)} if hit else {}) | ({"roll": list(roll)} if roll else {})


def lit(kind, x, z, y, wide, high, colour, strength, turn=0, flicker=0):
    return (kind, x, z, y, wide, high, colour, strength, turn, flicker)


def leaf(name, part, x, z, shut, wide_open, *times):
    """The leaf of a door, hung at x, z on the piece `part`: it stands open from – to, for each pair of `times`."""
    steps = [(0, x, z, shut, STAND)]
    for k, t in enumerate(times):
        steps.append((t, x, z, shut if k % 2 else wide_open, STAND))
    return car(name, 0, *steps, part=part)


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
