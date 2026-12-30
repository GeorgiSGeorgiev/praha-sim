"""Technical works as geometry (part type `works`): tanks, gas bells, pipes on supports, walkways, settling
basins, channels, link buildings and what stands about in the yard (docs/landmark-models.md).

A plant is hundreds of small numbers read off one height model and one aerial photo, so its rows are plain
lists in scene metres (x east, z south of Old Town Square, heights above the ground), and the part names where
they were measured (`measured`) or that they are estimates (`estimate: true`). What a row says of security
(guards, cameras, alarms) does not belong here and has no key.
"""

from __future__ import annotations

import math
from collections.abc import Callable

import numpy as np
import shapely

from .parts import CONVERTERS

Ground = Callable[[float, float], float]

ROOFS = {"hub", "bell", "disc", "shaft", "cone", "flat"}
# per list: the keys every row needs, and those it may have
ROWS: dict[str, tuple[set[str], set[str]]] = {
    "tanks": ({"at", "r", "eave", "roof", "top", "wall"}, {"cap", "ribs", "legs", "band", "ladder", "rail"}),
    "walks": ({"from", "to"}, {"w"}),
    "pipes": ({"line", "d"}, {"n", "gap", "colour", "posts"}),
    "boxes": ({"at", "w", "d", "az", "h", "wall"}, {"roof", "windows"}),
    "basins": ({"at", "r"}, {"water", "floor", "bridge"}),
    "lanes": ({"at", "w", "d", "az", "nu", "nv"}, {"water", "slabs"}),
    "containers": ({"at", "az", "colour"}, {"open", "l"}),
    "trucks": ({"at", "az", "colour"}, set()),
    "lamps": ({"at"}, {"h"}),
    "cranes": ({"at", "elbow", "tip", "colour"}, set()),
    "fences": ({"line"}, {"h"}),
    "trusses": ({"from", "to", "w", "h"}, {"end", "colour"}),
}
COLOURS = {"wall", "cap", "roof", "rail", "colour", "water", "floor"}
POST_M = 9.0  # a support under a pipe this often
BEND_M = 1.4  # pipes turn in a bend, not a corner
LIFT_M = 0.12  # water and floors of the basins lie this far over the ground they cover
FENCE_M = 2.5  # one panel of a fence
# No tree stands in a basin or grows out of a tank. The surface model's edge of a tank reads as a crown there.
TREE_OFF_M = {"tanks": 2.6, "boxes": 1.8, "basins": 1.5, "lanes": 2.0, "containers": 1.0, "trucks": 1.0}
LONG_M = {"containers": 6.06, "trucks": 9.0}  # what stands about is this long, and 2.5 m wide
LANE_RISE_M = 0.8  # long basins may lie this much higher, or a corner of the ground stands in the water


def _numbers(v: object) -> bool:
    return isinstance(v, list) and all(isinstance(q, int | float) and not isinstance(q, bool) for q in v)


def check(p: dict, j: int) -> list[str]:
    """What is wrong with a `works` part (pp validate-curated)."""
    at = f"parts[{j}]"
    out = []
    if not (p.get("estimate") is True or isinstance(p.get("measured"), str)):
        out.append(f"{at} (works) needs 'measured' (where its numbers were read off) or 'estimate: true'")
    lists = [k for k in ROWS if k in p]
    if not lists:
        out.append(f"{at} (works) needs one of {sorted(ROWS)}")
    out += [
        f"{at}: unknown key {k!r}"
        for k in p
        if k not in ROWS and k not in ("type", "name", "measured", "estimate", "note")
    ]
    for key in lists:
        need, may = ROWS[key]
        for i, q in enumerate(p[key]):
            row = f"{at}.{key}[{i}]"
            if not isinstance(q, dict) or need - set(q) or set(q) - need - may:
                out.append(f"{row} needs {sorted(need)} and may have {sorted(may)}")
                continue
            for k, v in q.items():
                if k == "roof" and key == "tanks":
                    if v not in ROOFS:
                        out.append(f"{row}.roof {v!r} is not one of {sorted(ROOFS)}")
                elif k in COLOURS:
                    if not (isinstance(v, str) and len(v) == 7 and v[0] == "#"):
                        out.append(f"{row}.{k} must be #RRGGBB")
                elif k in ("at", "from", "to", "elbow", "tip"):
                    n = 2 if k == "at" else 3
                    if not _numbers(v) or len(v) != n:
                        out.append(f"{row}.{k} must be {n} numbers")
                elif k == "line":
                    n = 3 if key == "pipes" else 2
                    if len(v) < 2 or not all(_numbers(a) and len(a) == n for a in v):
                        out.append(f"{row}.line must be two or more points")
                elif k == "band":
                    if len(v) != 3 or not _numbers(v[:2]):
                        out.append(f"{row}.band must be [from, to, colour]")
                elif not isinstance(v, int | float):
                    out.append(f"{row}.{k} must be a number")
    return out


def _bends(line: list[list[float]], r: float = BEND_M) -> list[list[float]]:
    """The way of a pipe with its corners turned into bends."""
    pts = [np.array(q, float) for q in line]
    out = [pts[0]]
    for a, b, c in zip(pts, pts[1:], pts[2:], strict=False):
        u, v = a - b, c - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        if lu < 1e-6 or lv < 1e-6:
            continue
        cos = float(np.dot(u, v) / (lu * lv))
        if cos < -0.985:  # as good as straight
            out.append(b)
            continue
        k = min(r, 0.45 * lu, 0.45 * lv)
        p, q = b + u / lu * k, b + v / lv * k
        out += [(1 - t) ** 2 * p + 2 * t * (1 - t) * b + t * t * q for t in (0, 0.33, 0.67, 1)]
    out.append(pts[-1])
    return [[round(float(v), 2) for v in q] for q in out]


def _posts(line: list[list[float]], every: float) -> list[list[float]]:
    """[x, z, height of the pipe, bearing] of the supports along the level stretches of a pipe."""
    out = []
    for a, b in zip(line, line[1:], strict=False):
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        if length < 3 or min(a[2], b[2]) < 0.8:
            continue
        n = max(1, round(length / every))
        az = math.degrees(math.atan2(b[0] - a[0], -(b[1] - a[1]))) % 360
        for i in range(n):
            t = (i + 0.5) / n
            out.append([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, az])
    return out


def works(p: dict, x0: float, z0: float, t: str = "works") -> dict:
    w = {k: [dict(q) for q in p[k]] for k in ROWS if p.get(k)}
    xs, zs = zip(*_corners(w), strict=True)
    cx, cz = (min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2
    return {
        "type": t,
        "name": p.get("name"),
        "x": round(cx, 2),
        "z": round(cz, 2),
        "plan": "rect",
        "w": round(max(xs) - min(xs), 1),
        "d": round(max(zs) - min(zs), 1),
        "az": 0.0,
        "bodyTop": max([float(q["top"]) for q in w.get("tanks", [])] or [1.0]),
        "works": w,
    }


def _corners(w: dict) -> list[tuple[float, float]]:
    out = []
    for rows in w.values():
        for q in rows:
            r = float(q.get("r", 0.0))
            for x, z, *_ in q.get("line") or [q.get("at") or q["from"]]:
                out += [(x - r, z - r), (x + r, z + r)]
    return out


def _box(q: dict) -> shapely.Polygon:
    a = math.radians(q["az"])
    r, f = (math.cos(a), math.sin(a)), (math.sin(a), -math.cos(a))
    x, z = q["at"]
    hw, hd = q["w"] / 2, q["d"] / 2
    return shapely.Polygon(
        [
            (x + u * hw * r[0] + v * hd * f[0], z + u * hw * r[1] + v * hd * f[1])
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))
        ]
    )


def outline(p: dict) -> shapely.Geometry:
    """Where the part stands instead of the mapped bodies: its tanks and link buildings, not its yard."""
    w = p["works"]
    return shapely.union_all(
        [shapely.Point(q["at"]).buffer(q["r"] + 0.6) for q in w.get("tanks", [])]
        + [_box(q).buffer(0.4) for q in w.get("boxes", [])]
    )


def place(p: dict, ground_at: Ground, ground: float) -> None:
    """Every row onto the ground where it stands (absolute heights from here on)."""

    def at(x: float, z: float) -> float:
        y = float(ground_at(x, z))
        return y if math.isfinite(y) else ground

    def level(area: shapely.Geometry, rise: float = 0.0) -> float:
        a, b, c, d = area.bounds
        ys = [
            at(x, z)
            for x in np.linspace(a, c, 9)
            for z in np.linspace(b, d, 9)
            if shapely.intersects_xy(area, x, z)
        ]
        # (not the very highest: a bank that reaches over the rim would lift the whole basin into the air)
        if not ys:
            return ground
        return float(min(max(ys), np.percentile(ys, 85) + rise))

    w = p["works"]
    for q in w.get("tanks", []):
        ring = [at(*q["at"])] + [
            at(q["at"][0] + q["r"] * math.cos(a), q["at"][1] + q["r"] * math.sin(a))
            for a in np.linspace(0, 2 * math.pi, 8, endpoint=False)
        ]
        q["y"], q["foot"] = round(float(np.median(ring)), 2), round(min(ring), 2)
    for key in ("boxes", "containers", "trucks", "lamps", "cranes"):
        for q in w.get(key, []):
            q["y"] = round(at(*q["at"]), 2)
    for q in w.get("basins", []):
        q["y"] = round(level(shapely.Point(q["at"]).buffer(q["r"])) + LIFT_M, 2)
    for q in w.get("lanes", []):
        q["y"] = round(level(_box(q), LANE_RISE_M) + LIFT_M, 2)
    for q in w.get("walks", []):
        for k in ("from", "to"):
            x, z, h = q[k]
            q[k] = [x, z, round(at(x, z) + h, 2)]
    for q in w.get("trusses", []):
        # (both ends stand on the banks; between them there is only water)
        for k in ("from", "to"):
            x, z, h = q[k]
            q[k] = [x, z, round(at(x, z) + h, 2)]
    for q in w.get("cranes", []):
        for k in ("elbow", "tip"):
            q[k] = [q[k][0], q[k][1], round(q["y"] + q[k][2], 2)]
    for q in w.get("pipes", []):
        every = float(q.pop("posts", POST_M))
        rows = _posts(q["line"], every) if every else []
        q["posts"] = [
            [round(x, 2), round(z, 2), round(at(x, z), 2), round(at(x, z) + h, 2), round(az, 1)]
            for x, z, h, az in rows
        ]
        q["line"] = _bends([[x, z, at(x, z) + h] for x, z, h in q["line"]])
    for q in w.get("fences", []):
        pts = []
        for a, b in zip(q["line"], q["line"][1:], strict=False):
            n = max(1, round(math.hypot(b[0] - a[0], b[1] - a[1]) / FENCE_M))
            pts += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]
        pts.append(tuple(q["line"][-1]))
        q["line"] = [[round(x, 2), round(z, 2), round(at(x, z), 2)] for x, z in pts]
    p["y0"] = round(at(p["x"], p["z"]), 2)


def taken(landmarks: list[dict]) -> np.ndarray:
    """The ground that the tanks, basins, containers and lorries of all works take, with room round it."""
    areas: list[shapely.Geometry] = []
    for lm in landmarks:
        for p in lm.get("parts", []):
            w = p.get("works") or {}
            for key, off in TREE_OFF_M.items():
                for q in w.get(key, []):
                    if key in LONG_M:
                        q = {"at": q["at"], "az": q["az"], "w": 2.5, "d": q.get("l", LONG_M[key])}
                    areas.append(
                        shapely.Point(q["at"]).buffer(q["r"] + off) if "r" in q else _box(q).buffer(off)
                    )
    return np.array(areas, dtype=object)


def clear_trees(trees: np.ndarray, landmarks: list[dict]) -> tuple[np.ndarray, int]:
    """The tree rows (x, z, …) without those in or against what `taken` lists; how many."""
    areas = taken(landmarks)
    if not len(areas) or not len(trees):
        return trees, 0
    hit = np.unique(shapely.STRtree(areas).query(shapely.points(trees[:, :2]), predicate="within")[0])
    return np.delete(trees, hit, axis=0), len(hit)


CONVERTERS |= {"works": works}
