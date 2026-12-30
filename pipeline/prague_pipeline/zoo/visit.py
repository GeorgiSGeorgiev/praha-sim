"""Where visitors go: the net of paths, the places to look into an enclosure, and what else there is."""

from __future__ import annotations

import math

import numpy as np
import shapely
import shapely.ops
from shapely.geometry import LineString, Point

from .enclosures import Enclosure, visitor_paths
from .osm_zoo import Thing

LOOK_M = 0.75  # from the first barrier
LOOK_STEP_M = 1.4
LOOK_MOST = 26
REACH_M = (6.5, 11.0, 16.0)  # to the path: the nearest that gives a place
# half the thickness of a barrier (web barriers.ts), and the room somebody standing there needs
THICK_M = {"rocks": 1.15, "wall": 0.24, "logfence": 0.12}
STAND_M = 0.2
OVER_M = 26.0  # an island is seen over this much water
SNAP_M = 0.6
ALONG_M = 0.75  # half the width of a door for two
FOOD = {"fast_food", "restaurant", "cafe"}


def net(
    things: dict[str, Thing], outline, gates=(), joins=()
) -> tuple[list[np.ndarray], list[int], np.ndarray, np.ndarray]:
    """(the ways between two crossings, 1 = steps, their end nodes, the nodes' places); the largest net."""
    ways = [t for t in visitor_paths(things) if t.tags.get("access") not in ("private", "no")]
    area = outline.buffer(12.0).buffer(-9.0)  # (OSM maps it in two parts, and a boardwalk joins them)
    # a gate may stand before the mapped edge: its way in belongs to the net
    area = shapely.union_all([area, *(shapely.Point(g).buffer(24.0) for g in gates)])
    geoms = [g for t in ways if not (g := t.geom.intersection(area)).is_empty]
    geoms += joins
    steps = shapely.union_all([t.geom.buffer(0.2) for t in ways if t.tags.get("highway") == "steps"])
    u = shapely.unary_union([shapely.set_precision(g, 0.01) for g in geoms])
    lines = [g for g in shapely.get_parts(shapely.line_merge(u)) if g.length > 0.05]
    ends: list[tuple[float, float]] = []
    index: dict[tuple[int, int], int] = {}

    def node(c) -> int:
        k = (round(c[0] / SNAP_M), round(c[1] / SNAP_M))
        for dx in (0, -1, 1):
            for dz in (0, -1, 1):
                i = index.get((k[0] + dx, k[1] + dz))
                if i is not None and math.dist(ends[i], c) < SNAP_M:
                    return i
        ends.append((float(c[0]), float(c[1])))
        index[k] = len(ends) - 1
        return len(ends) - 1

    rows = []
    for g in lines:
        c = np.asarray(g.simplify(0.08).coords)[:, :2]
        a, b = node(c[0]), node(c[-1])
        if a == b and g.length < 4:
            continue
        rows.append((a, b, c, int(steps.contains(g.interpolate(0.5, normalized=True)))))
    parent = list(range(len(ends)))

    def root(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b, _, _ in rows:
        parent[root(a)] = root(b)
    total: dict[int, float] = {}
    for a, _, c, _ in rows:
        total[root(a)] = total.get(root(a), 0) + float(np.hypot(*np.diff(c, axis=0).T).sum())
    main = max(total, key=lambda k: total[k])
    rows = [r for r in rows if root(r[0]) == main]
    used = sorted({i for r in rows for i in r[:2]})
    at = {k: i for i, k in enumerate(used)}
    pairs = np.array([[at[a], at[b]] for a, b, _, _ in rows])
    return [r[2] for r in rows], [r[3] for r in rows], pairs, np.array([ends[k] for k in used])


class Finder:
    """The nearest point of the net: way number and metres along it."""

    def __init__(self, ways: list[np.ndarray]):
        self.lines = [LineString(w) for w in ways]
        self.tree = shapely.STRtree(self.lines)

    def at(self, x: float, z: float) -> tuple[int, float, float]:
        p = Point(x, z)
        i = int(self.tree.nearest(p))
        return i, float(self.lines[i].project(p)), float(self.lines[i].distance(p))


def looks(e: Enclosure, find: Finder, blocked, first: list[np.ndarray]) -> list[list[float]]:
    """Places outside the first barrier with a free way to a path: x, z, heading, way, metres along it."""
    for reach in REACH_M:
        out = []
        for line in first:
            ls = LineString(line)
            n = max(1, int(ls.length // LOOK_STEP_M))
            for k in range(n):
                s = (k + 0.5) * ls.length / n
                p, q = ls.interpolate(max(0, s - 0.3)), ls.interpolate(min(ls.length, s + 0.3))
                d = np.array([q.x - p.x, q.y - p.y])
                if np.hypot(*d) < 1e-6:
                    continue
                d /= np.hypot(*d)
                m = ls.interpolate(s)
                nrm = np.array([-d[1], d[0]])
                if e.ring.contains(Point(m.x + 0.2 * nrm[0], m.y + 0.2 * nrm[1])):
                    nrm = -nrm
                x, y = m.x + LOOK_M * nrm[0], m.y + LOOK_M * nrm[1]
                i, along, far = find.at(x, y)
                if far > reach:
                    continue
                to = find.lines[i].interpolate(along)
                if LineString([(x, y), (to.x, to.y)]).intersection(blocked).length > 0.05:
                    continue
                if blocked.distance(Point(x, y)) < 0.25 and blocked.contains(Point(x, y)):
                    continue
                out.append([x, y, math.atan2(-nrm[1], -nrm[0]), i, along, far])
        if len(out) >= 2:
            if len(out) > LOOK_MOST:
                pick = np.linspace(0, len(out) - 1, LOOK_MOST).round().astype(int)
                out = [out[k] for k in pick]
            return out
    return []


def room_to_stand(rows: list[dict]) -> list[str]:
    """Drops places to look in from that are in a barrier (as thick as drawn); returns who has none left."""
    solid = []
    for r in rows:
        for kind, _, _, flat in r["lines"]:
            solid.append(LineString(np.reshape(flat, (-1, 2))).buffer(THICK_M.get(kind, 0.08) + STAND_M))
    tree = shapely.STRtree(solid)
    none = []
    for r in rows:
        if not r["look"]:
            continue
        spots = shapely.points([q[:2] for q in r["look"]])
        shut = set(tree.query(spots, "within")[0].tolist())
        r["look"] = [q for k, q in enumerate(r["look"]) if k not in shut]
        if not r["look"]:
            none.append(r["id"])
    return none


def from_path(e: Enclosure, find: Finder, solid) -> list[list[float]]:
    """Places on the paths themselves from which the yard is seen, over water or another yard."""
    ring = e.ring.exterior
    out, taken = [], []
    for s in np.arange(LOOK_STEP_M / 2, ring.length, LOOK_STEP_M):
        m = ring.interpolate(s)
        i, along, far = find.at(m.x, m.y)
        to = find.lines[i].interpolate(along)
        sight = LineString([(m.x, m.y), (to.x, to.y)])
        if far > OVER_M or far < 0.2 or sight.intersection(solid).length > 0.3:
            continue
        if sight.intersection(e.ring.buffer(-0.1)).length > 0.2:  # the far side
            continue
        ux, uy = (m.x - to.x) / far, (m.y - to.y) / far
        step = min(0.7, 0.5 * far)
        x, y = to.x + step * ux, to.y + step * uy
        if any(math.hypot(x - a, y - b) < 0.9 for a, b in taken):
            continue
        taken.append((x, y))
        out.append([x, y, math.atan2(uy, ux), i, along, step])
    if len(out) > LOOK_MOST:
        out = [out[k] for k in np.linspace(0, len(out) - 1, LOOK_MOST).round().astype(int)]
    return out


def inner_path(e: Enclosure, paths, find: Finder) -> tuple[list[np.ndarray], list[list[float]], list]:
    """The visitors' way through a walk-through exhibit, and its doors (x, z, heading in).

    Where OSM has no path inside, one is laid from door to door past the middle.
    """
    inside = paths.intersection(e.ring)
    lines = [
        np.asarray(g.coords)[:, :2]
        for g in shapely.get_parts(shapely.line_merge(inside) if "Multi" in inside.geom_type else inside)
        if g.geom_type == "LineString" and g.length > 2.0
    ]
    extra = []
    if not lines:
        front = [LineString(p) for k, p in e.sides if k == "front"] or [LineString(e.ring.exterior)]
        side = max(front, key=lambda s: s.length)
        a, b = side.interpolate(0.12, normalized=True), side.interpolate(0.88, normalized=True)
        c = e.ring.centroid
        mid = [(a.x + 2 * c.x) / 3, (a.y + 2 * c.y) / 3], [(b.x + 2 * c.x) / 3, (b.y + 2 * c.y) / 3]
        line = np.array([[a.x, a.y], *mid, [b.x, b.y]])
        lines = [line]
        ends = []
        for p in (a, b):
            i, along, _ = find.at(p.x, p.y)
            q = find.lines[i].interpolate(along)
            ends.append([q.x, q.y])
        extra = [np.vstack([ends[0], line, ends[1]])]
    doors = []
    for c in lines:
        for p, q in ((c[0], c[1]), (c[-1], c[-2])):
            if e.ring.exterior.distance(Point(p)) < 0.3:
                doors.append([float(p[0]), float(p[1]), math.atan2(q[1] - p[1], q[0] - p[0])])
    return lines, doors, extra


def without_doors(line: np.ndarray, doors: list[list[float]]) -> list[np.ndarray]:
    """A barrier with the openings of the double doors left out."""
    if not doors:
        return [line]
    g = LineString(line).difference(shapely.union_all([Point(d[0], d[1]).buffer(ALONG_M) for d in doors]))
    if g.geom_type == "MultiLineString" and np.allclose(line[0], line[-1]):
        g = shapely.line_merge(g)
    return [np.asarray(p.coords) for p in shapely.get_parts(g) if p.length > 0.1]


def places(things: dict[str, Thing], find: Finder) -> list[dict]:
    """Restaurants, shops, toilets, playgrounds, maps and lookouts by the paths."""
    out = []
    for t in things.values():
        g = t.tags
        if g.get("access") in ("private", "no"):
            continue
        kind = (
            "food" if g.get("amenity") in FOOD
            else "shop" if "shop" in g and g["shop"] != "survey"
            else "wc" if g.get("amenity") == "toilets"
            else "play" if g.get("leisure") == "playground"
            else "map" if g.get("information") in ("map", "board", "guidepost")
            else "view" if g.get("tourism") == "viewpoint"
            else "table" if g.get("leisure") == "picnic_table"
            else ""
        )  # fmt: skip
        if not kind:
            continue
        c = t.geom.centroid
        i, along, far = find.at(c.x, c.y)
        if far < 30:
            out.append({"k": kind, "x": c.x, "z": c.y, "name": t.name, "way": i, "at": along, "id": t.id})
    return sorted(out, key=lambda r: (r["k"], r["id"]))
