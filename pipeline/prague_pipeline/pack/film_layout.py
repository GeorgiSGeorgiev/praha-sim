"""Puts a scene of film_scripts.py on the real ground: the turn and the place where all of it fits.

First the scene (its large things, the ways of the actors, the view of the main camera), then the machines of
the crew round it, the director's way to the actors, people who carry things about, barriers and onlookers.
Nothing overlaps, and nobody's way leads through a thing.
"""

from __future__ import annotations

import numpy as np
import shapely
from shapely.affinity import affine_transform

from .film_scripts import BOX, FLAT, LIGHT, ON_WALL
from .scenes.kit import SKID

TURNS = 24
NEAR_M = 48.0
BODY_M = 0.38
WAY_M = 0.32
TRY = 420
CROWN_M = 2.5
WALL_M = 4.0
# (the quay wall, the boat: no house behind them)
NO_HOUSE = {"hoop", "goldpane", "safeboat"}


def _frame(x: float, z: float, h: float) -> list[float]:
    c, s = np.cos(h), np.sin(h)
    return [c, -s, s, c, x, z]


def _boxed(name: str, x: float, z: float, turn: float):
    x0, x1, z0, z1 = BOX[name]
    return affine_transform(shapely.box(x0, z0, x1, z1), _frame(x, z, np.radians(turn)))


def on_wall(g, x: float, z: float, h: float, back: float) -> tuple[float, float, float, float] | None:
    """Where on the house wall behind a piece at (x, z), looking along h, it goes, which way, how far it was.

    Signs, lanterns and plates hung in the air before the wall, or half in it (user 2026-12-28)."""
    best = None
    look = np.array([np.cos(h), np.sin(h)])
    here = shapely.Point(x, z)
    for i in g.t_house.query(here, predicate="dwithin", distance=WALL_M):
        for part in shapely.get_parts(g.t_house.geometries[i]):
            c = shapely.get_coordinates(shapely.get_exterior_ring(shapely.normalize(part)))
            for p, q in zip(c[:-1], c[1:], strict=True):
                along = q - p
                n = float(np.hypot(*along))
                if n < 1.0:
                    continue
                along = along / n
                out = np.array([-along[1], along[0]])  # (the ring of a normalized polygon runs clockwise)
                if out @ look < 0.8:
                    continue
                t = float(np.clip((np.array([x, z]) - p) @ along, 0.0, n))
                foot = p + along * t
                d = float(np.hypot(*(foot - [x, z])))
                if d < WALL_M and (best is None or d < best[3]):
                    at = foot - out * back
                    best = (float(at[0]), float(at[1]), float(np.arctan2(out[1], out[0])), d)
    return best


def _way(steps: list) -> shapely.Geometry | None:
    """Where an actor's feet go on the ground (not in the air, not on a set piece over it)."""
    p = [(s[1], s[2]) for s in steps if (s[5] if len(s) > 5 else 0.0) == 0.0]
    if not p:
        return None
    return shapely.LineString(p) if len(set(p)) > 1 else shapely.Point(p[0])


def needed(s: dict) -> tuple[shapely.Geometry, list]:
    """What must lie on free ground, and the things that may be left out."""
    must = [_boxed(*q[:4]) for q in s["things"] if q[4]]

    for q in s["acts"]:
        w = _way(q["steps"][:-1] if q.get("into") else q["steps"])
        if w is not None:
            must.append(w.buffer(BODY_M))
    may = [(q, _boxed(*q[:4])) for q in s["things"] if not q[4]]
    return shapely.union_all(must), may


def fit(p, at: tuple[float, float], s: dict) -> tuple[tuple[float, float, float] | None, float]:
    """The best place and turn: most of the things that may be left out stand, near the real point."""
    must, may = needed(s)
    g = p.grid
    d = np.hypot(g[:, 0] - at[0], g[:, 1] - at[1])
    o = np.argsort(d)
    o = o[d[o] < NEAR_M]
    o = o[:: max(1, len(o) // TRY)]
    free = p.free
    best, score = None, -np.inf
    for k in range(TURNS):
        h = 2 * np.pi * k / TURNS
        turned = affine_transform(must, _frame(0, 0, h))
        others = [affine_transform(b, _frame(0, 0, h)) for _, b in may]
        moved = np.array([affine_transform(turned, [1, 0, 0, 1, *g[i]]) for i in o], dtype=object)
        ok = np.flatnonzero(shapely.contains_properly(free, moved))
        for j in ok:
            q = g[o[j]]
            v = -0.06 * d[o[j]]
            if v + len(may) < score:
                continue
            v += sum(free.contains(affine_transform(b, [1, 0, 0, 1, *q])) for b in others)
            if v > score:
                v -= hidden(p.g, q, h)
            if v > score:
                best, score = (float(q[0]), float(q[1]), float(h)), v
    return best, score


def hidden(g, q, h: float) -> float:
    """How much trees and houses hide the scene from the side its front looks to."""
    see = affine_transform(shapely.Polygon([(1, -4), (1, 4), (24, 9), (24, -9)]), _frame(*q, h))
    trees = len(g.t_tree.query(see, predicate="dwithin", distance=CROWN_M))
    i = g.t_house.query(see, predicate="intersects")
    walls = float(shapely.area(shapely.intersection(g.t_house.geometries[i], see)).sum()) if len(i) else 0.0
    walls += sum(b.intersection(see).area for b in g.blocks)
    return 0.7 * trees + walls / 45


def lay(p, at: tuple[float, float], s: dict, fixed: tuple[float, float, float] | None = None) -> dict | None:
    """The scene in the city's own metres: things, acts, cues; `taken` what the crew keeps off.

    `fixed`: the frame of a scene that belongs to one real wall or street (film_places.py)."""
    best, score = (fixed, 0.0) if fixed else fit(p, at, s)
    if best is None:
        return None
    x0, z0, h0 = best
    c, si = np.cos(h0), np.sin(h0)

    def to(x: float, z: float) -> list[float]:
        return [round(x0 + c * x - si * z, 2), round(z0 + si * x + c * z, 2)]

    def way(t) -> float | None:
        return None if t is None else round(float(np.arctan2(*_dir(np.radians(t) + h0))), 3)

    things, taken, misfits, moved = [], [], [], []
    shift: dict[
        str, tuple[float, float]
    ] = {}  # what hangs on the wall goes to it, and what hangs on that with it
    left = 0
    for name, x, z, turn, req, *more in s["things"]:
        opts = more[0] if more else {}
        b = affine_transform(_boxed(name, x, z, turn), _frame(x0, z0, h0))
        if not req and (not p.free.contains(b) or any(t.intersects(b) for t in taken)):
            left += 1
            continue
        if name not in FLAT and not opts.get("y"):
            taken.append(b)
        if fixed and name not in ON_WALL and (why := in_the_way(p.g, b)):
            misfits.append(f"{name} {x:g},{z:g}: {why}")
        if any(name == q[2] for q in s.get("swaps", [])):
            continue  # (it is there only after its moment)
        rest = [opts.get("y", 0), opts.get("color", -1), opts.get("mask", -1), opts.get("size", 1)]
        place = [*to(x, z), way(turn)]
        if name in ON_WALL and name not in NO_HOUSE:
            # (`out`: so far the front of the model stands before the outline of the house)
            hung = on_wall(p.g, *place, BOX[name][0] - opts.get("out", 0.0))
            if hung is None:
                misfits.append(f"{name} {x:g},{z:g}: no wall behind it")
            else:
                shift[name] = (hung[0] - place[0], hung[1] - place[1])
                place = [round(hung[0], 2), round(hung[1], 2), round(hung[2], 3)]
                moved.append((name, round(hung[3], 2)))
        things.append([name, *place, *([round(float(v), 2) for v in rest] if opts else [])])
    ways = []

    def steps(rows: list) -> list:
        return [
            [r[0], *to(r[1], r[2]), way(r[3]), r[4], *([r[5]] if len(r) > 5 and r[5] else [])] for r in rows
        ]

    def moves(m: dict) -> list:
        dx, dz = shift.get(m.get("part"), (0.0, 0.0))
        return [[t, round(x + dx, 2), round(z + dz, 2), *r] for t, x, z, *r in steps(m["steps"])]

    for q in s["acts"]:
        w = _way(q["steps"])
        if w is not None:
            ways.append(affine_transform(w, _frame(x0, z0, h0)).buffer(WAY_M + 0.1))
    return {
        "at": best,
        "score": round(float(score), 1),
        "things": things,
        "taken": taken,
        "ways": ways,
        "left": left,
        "hung": moved,
        "misfits": misfits
        + driven(p.g, s, best)
        + [f"{q['look']}: way" for q in s["acts"] if fixed and _blocked(p.g, q, best)],
        "view": [*to(*v[:2]), v[2], *to(*v[3:5]), v[5]] if (v := s.get("view")) else None,
        "lights": [
            [LIGHT[k], *to(x, z), y, w, hi, c, v, round(float(h0 + np.radians(t)), 3), f]
            for k, x, z, y, w, hi, c, v, t, f in s.get("lights", [])
        ],
        "acts": [{**q, "steps": steps(q["steps"])} for q in s["acts"]],
        "movers": [{**q, "steps": moves(q)} for q in s.get("movers", [])],
        "cues": [
            [t, kind, *([x, z] if kind == "window" else to(x, z)), y, dur]
            for t, kind, x, z, y, dur in s["cues"]
        ],
        "fights": [list(q) for q in s.get("fights", [])],
        "shots": [[t, a, b, *to(x, z), y, what] for t, a, b, x, z, y, what in s.get("shots", [])],
        "stairs": [[*to(x, z), way(r), *q] for x, z, r, *q in s.get("stairs", [])],
        "rails": [[*to(a, b), *to(c, d), up] for a, b, c, d, up in s.get("rails", [])],
        "swaps": [[t, b, a, *to(x, z), way(r)] for t, b, a, x, z, r in s.get("swaps", [])],
    }


def driven(g, s: dict, at) -> list[str]:
    """Cars that go through a house or a thing of the set on their way, looked at every tenth of a second."""
    out = []
    solid = [
        (q[0], _boxed(*q[:4])) for q in s["things"] if q[0] not in FLAT and not (q[5:] and q[5].get("y"))
    ]
    for m in s.get("movers", []):
        if m["name"] not in BOX or not at:
            continue
        p = m["steps"]
        told: set[str] = set()
        for t in np.arange(p[0][0], p[-1][0] + 0.05, 0.1):
            k = max(i for i, q in enumerate(p) if q[0] <= t + 1e-6)
            a, b = p[k], p[min(k + 1, len(p) - 1)]
            u = (t - a[0]) / (b[0] - a[0]) if b[0] > a[0] else 0.0
            x, z = a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u
            moves = np.hypot(b[1] - a[1], b[2] - a[2]) > 0.05
            h = a[3] if a[3] is not None else None
            if h is None or (moves and a[4] != SKID):
                h = np.degrees(np.arctan2(b[2] - a[2], b[1] - a[1])) if moves else 0.0
            box = _boxed(m["name"], x, z, h).buffer(-0.08)
            hit = [n for n, q in solid if q.intersects(box)]
            if len(g.t_house.query(affine_transform(box, _frame(*at)), predicate="intersects")):
                hit.append("house")
            for n in set(hit) - told:
                told.add(n)
                out.append(f"{m['name']} at {t:.1f} s ({x:.1f}, {z:.1f}): {n}")
    return out


def in_the_way(g, b) -> str:
    """What of the real place stands where this is put ('': nothing)."""
    if len(g.t_house.query(b.buffer(-0.15), predicate="intersects")):
        return "house"
    if len(g.t_water.query(b, predicate="intersects")):
        return "water"
    if len(g.t_tree.query(b, predicate="dwithin", distance=0.3)):
        return "tree"
    c = shapely.get_coordinates(b)
    lev = g.level(c[:, 0], c[:, 1])
    return f"slope {float(np.ptp(lev)):.1f}" if np.ptp(lev) > 0.9 else ""


def _blocked(g, q: dict, at) -> bool:
    w = _way(q["steps"][:-1] if q.get("into") else q["steps"])
    if w is None:
        return False
    w = affine_transform(w, _frame(*at)).buffer(0.25)
    return any(len(t.query(w, predicate="intersects")) for t in (g.t_house, g.t_water))


def _dir(a: float) -> tuple[float, float]:
    return float(np.sin(a)), float(np.cos(a))


def clear(p, a, b, taken: list, r: float = WAY_M) -> bool:
    line = shapely.LineString([a, b]).buffer(r)
    return bool(p.free.contains(line)) and not any(t.intersects(line) for t in taken)


def walks(p, mid: tuple[float, float], taken: list, n: int, seed: int) -> list[list[float]]:
    """Straight ways about the set for those who carry things: there and back, clear of all else."""
    g = p.grid
    d = np.hypot(g[:, 0] - mid[0], g[:, 1] - mid[1])
    c = g[(d > 5) & (d < 26)]
    busy = shapely.union_all(taken)
    c = c[shapely.distance(busy, shapely.points(c)) > WAY_M + 0.05] if len(c) else c
    rng = np.random.default_rng(seed)
    out: list[list[float]] = []
    own = list(taken)
    for _ in range(700):
        if len(out) >= n or len(c) < 2:
            break
        a, b = c[rng.integers(len(c))], c[rng.integers(len(c))]
        if not 6 < np.hypot(*(a - b)) < 20 or not clear(p, a, b, own):
            continue
        out.append([round(float(v), 2) for v in (*a, *b)])
        own.append(shapely.LineString([a, b]).buffer(0.4))
    taken += own[len(taken) :]
    return out


def talk(p, scene: dict, camera: list, taken: list, seen=None) -> dict | None:
    """The director: beside the camera, and a clear way to one of the actors to speak to them."""
    # (a little further from the camera in a lane full of things)
    return _talk(p, scene, camera, taken, seen, 4.0) or _talk(p, scene, camera, taken, seen, 9.0)


def _talk(p, scene: dict, camera: list, taken: list, seen, reach: float) -> dict | None:
    g = p.grid
    cam = np.array(camera[1:3])
    d = np.hypot(g[:, 0] - cam[0], g[:, 1] - cam[1])
    near = g[(d > 1.1) & (d < reach)]
    # (not before one's eyes, where there is another place)
    if seen is not None and len(near):
        aside = near[shapely.distance(seen, shapely.points(near)) > BODY_M]
        near = aside if len(aside) else near
    marks = [
        (i, np.array(q["steps"][0][1:3]))
        for i, q in enumerate(scene["acts"])
        if len(q["steps"][0]) < 6 or q["steps"][0][5] < 1
    ]
    others = [*taken, *scene["ways"]]
    g = g[shapely.distance(shapely.union_all(taken), shapely.points(g)) > WAY_M]
    for i, m in sorted(marks, key=lambda q: (scene["acts"][q[0]]["role"] is None, q[0])):
        e = np.hypot(g[:, 0] - m[0], g[:, 1] - m[1])
        # (as near as one gets: some play inside)
        by = g[(e > 0.9) & (e < 7.5)]
        far = np.hypot(*(by - m).T)
        for b in by[np.argsort(far)]:
            for a in near[np.argsort(np.hypot(*(near - b).T))][:8]:
                # (at the mark one may step on the line the actor will take; it is not taken yet)
                if clear(p, a, b, taken) and not any(o.contains(shapely.Point(a)) for o in others):
                    return {
                        "at": [round(float(v), 2) for v in a],
                        "to": [round(float(v), 2) for v in b],
                        "act": i,
                    }
    if len(near):
        for a in near:
            if not any(o.contains(shapely.Point(a)) for o in others):
                return {
                    "at": [round(float(v), 2) for v in a],
                    "to": [round(float(v), 2) for v in a],
                    "act": 0,
                }
    return None
