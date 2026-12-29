"""The closed areas between the zoo's mapped fences, walls and buildings: raw material of the enclosures."""

from __future__ import annotations

import numpy as np
import shapely
from shapely.geometry import LineString, Point

from .osm_zoo import Thing

SNAP_M = 3.0  # a fence that stops this close to another line, wall or building meets it in reality
MIN_FACE_M2 = 8.0
WALLS = {"fence", "wall", "retaining_wall", "hedge"}


def barrier_lines(things: dict[str, Thing]) -> dict[str, object]:
    """The mapped barriers and house walls as lines, by OSM id."""
    out = {}
    for t in things.values():
        if t.tags.get("barrier") in WALLS or ("building" in t.tags and "building:part" not in t.tags):
            g = t.geom.boundary if "Polygon" in t.geom.geom_type else t.geom
            if g.length > 1.0 and "Line" in g.geom_type:
                out[t.id] = g
    return out


def joined(lines: dict[str, object], snap: float = SNAP_M) -> list[object]:
    """The lines, with a short piece added where one of them stops just before the next."""
    keys = list(lines)
    geoms = [lines[k] for k in keys]
    tree = shapely.STRtree(geoms)
    out = list(geoms)
    for i, g in enumerate(geoms):
        for part in shapely.get_parts(g):
            if part.is_ring:
                continue
            a, b = Point(part.coords[0]), Point(part.coords[-1])
            if part.length > 4 * snap and 0 < a.distance(b) <= snap:  # a yard whose own ends nearly meet
                out.append(LineString([a, b]))
                continue
            for end in (a, b):
                near = [j for j in tree.query(end, "dwithin", snap) if j != i]
                best = min(((geoms[j].distance(end), j) for j in near), default=None)
                if best is None or best[0] < 1e-3:
                    continue
                other = geoms[best[1]]
                out.append(LineString([end, other.interpolate(other.project(end))]))
    return out


def faces(things: dict[str, Thing], extra: list[object] = (), snap: float = SNAP_M) -> list[object]:
    """Closed areas between the lines, largest first; house insides are left out."""
    net = shapely.unary_union(
        [shapely.set_precision(g, 0.01) for g in [*joined(barrier_lines(things), snap), *extra]]
    )
    houses = shapely.unary_union(
        [t.geom for t in things.values() if "building" in t.tags and t.geom.area > 0]
    )
    out = [
        f
        for f in shapely.get_parts(shapely.polygonize([net]))
        if f.area > MIN_FACE_M2 and not houses.contains(f.representative_point())
    ]
    return sorted(out, key=lambda f: -f.area)


def ring(poly) -> np.ndarray:
    return np.asarray(poly.exterior.coords)[:-1]
