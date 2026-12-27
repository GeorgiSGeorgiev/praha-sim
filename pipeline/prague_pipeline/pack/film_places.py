"""Where exactly the scenes of the films stand: on the real place, dressed as it is (docs/film-shoots.md 1).

A frame is a point and a compass direction the scene's front (+x) looks to. `wall`: "house" puts the origin on
the nearest house wall that looks that way, "bank" at the foot of the river wall behind the point, so what
belongs to the building stands on the building. The points: docs/film-shoots.md.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..era.build import load_curated
from ..landmarks import riverside
from .frame import wgs84_to_scene

WALL_REACH_M = 25.0
TURNED = 0.55  # a wall may look so far aside from the wanted way (rad)


def heading(compass: float) -> float:
    """The scene heading (atan2(dz, dx)) of a compass direction in degrees."""
    a = np.radians(compass)
    return float(np.arctan2(-np.cos(a), np.sin(a)))


def frame(
    g, at: tuple[float, float], face: float, wall: str | None
) -> tuple[tuple[float, float, float], dict]:
    """x, z, heading of a scene, and how far the wall is from the point."""
    x, z = (float(v) for v in wgs84_to_scene(at[1], at[0]))
    h = heading(face)
    if wall == "house":
        return _house(g, x, z, h)
    if wall == "bank":
        return _bank(g, x, z, h)
    return (x, z, h), {}


def _house(g, x: float, z: float, h: float) -> tuple[tuple[float, float, float], dict]:
    p = shapely.Point(x, z)
    best = None
    for i in g.t_house.query(p.buffer(WALL_REACH_M), predicate="intersects"):
        for part in shapely.get_parts(g.houses[i]):
            part = shapely.orient_polygons(part)
            rings = [shapely.get_coordinates(r) for r in (part.exterior, *part.interiors)]  # (yards too)
            for a, b in ((a, b) for c in rings for a, b in zip(c[:-1], c[1:], strict=True)):
                v = b - a
                n = float(np.hypot(*v))
                if n < 1.5:
                    continue
                # (counter-clockwise in x, z: the outside is to the right of the way)
                out = np.arctan2(-v[0], v[1])
                off = float(np.angle(np.exp(1j * (out - h))))
                if abs(off) > TURNED:
                    continue
                u = float(np.clip(np.dot([x - a[0], z - a[1]], v) / n**2, 0.0, 1.0))
                q = a + u * v
                d = float(np.hypot(*(q - [x, z])))
                if best is None or d < best[0]:
                    best = (d, float(q[0]), float(q[1]), float(out), n, u * n)
    if best is None:
        return (x, z, h), {"wall": None}
    d, x, z, h, n, along = best
    return (x, z, h), {"wall_m": round(d, 1), "wall_long": round(n, 1), "along": round(along, 1)}


def _bank(g, x: float, z: float, h: float) -> tuple[tuple[float, float, float], dict]:
    """On the wall of the embankment the landmark model draws there (landmarks/riverside.py)."""
    for r in load_curated("landmark_models"):
        for q in r["parts"]:
            if q.get("type") != "embankment":
                continue
            line = [tuple(float(v) for v in wgs84_to_scene(q[k]["lon"], q[k]["lat"])) for k in ("from", "to")]
            w = riverside.on_wall(riverside.trace(g.level, *line), x, z)
            if w and w["d"] < WALL_REACH_M:
                return (w["x"], w["z"], float(np.arctan2(w["nz"], w["nx"]))), {
                    "wall_m": round(w["d"], 1),
                    "wall_high": round(w["top"] - w["foot"], 1),
                }
    return (x, z, h), {"wall": None}


def survey(g, at: tuple[float, float, float], reach: float = 24.0, step: float = 2.0) -> list[str]:
    """What the ground is like round a frame, for the one who writes the scene: rows from the back to the
    camera (+x down), z from left to right; # house, ~ water, else the level over the origin (dm)."""
    x0, z0, h = at
    c, s = np.cos(h), np.sin(h)
    base = float(g.level(x0 + c, z0 + s)[0])
    v = np.arange(-reach, reach + 0.1, step)
    rows = ["z      " + "".join(f"{w:4.0f}" for w in v)]
    for u in np.arange(-10.0, reach + 0.1, step):
        px, pz = x0 + c * u - s * v, z0 + s * u + c * v
        lev = g.level(px, pz)
        row = ""
        for a, b, y in zip(px, pz, lev, strict=True):
            dot = shapely.Point(a, b)
            if len(g.t_house.query(dot, predicate="intersects")):
                row += "   #"
            elif len(g.t_water.query(dot, predicate="intersects")):
                row += "   ~"
            elif len(g.t_tree.query(dot, predicate="dwithin", distance=1.5)):
                row += "   T"
            else:
                row += f"{round((y - base) * 10):4d}"
        rows.append(f"x {u:4.0f} {row}")
    return rows
