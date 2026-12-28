"""The closed ground of a film set (docs/film-shoots.md 6; user 2026-12-28: nobody but cast and crew).

A ring round the set and round what its camera sees of the street, cut at the houses and where the
ground lies on another level (the road over an embankment). At each way in stands a row of barriers from
wall to wall with somebody who guards it; the simulation shuts all ways inside (web sim/events/gatherings.ts).
"""

from __future__ import annotations

import numpy as np
import shapely

from . import course as cs

SEES_M = 20.0  # behind what the camera looks at the picture ends, or is out of focus
SEES_RAD = 0.42  # half the angle of its picture
BESIDE_M = 2.0  # round the ground of the set itself
LEVEL_M = 3.5  # higher or lower than this against the set is another street
CELL_M = 0.5
MOST_HALF_M = 9.0  # a row of barriers reaches so far to each side of its way, or to the wall
FOOT_HALF_M = 1.6
APART_M = 2.5
WALL_GAP_M = 0.15
DECK_M = 5.2  # half the Charles Bridge between its parapets


def seen(camera: list, mid) -> shapely.Polygon:
    """The ground in the picture of the main camera."""
    c = np.array(camera[1:3], float)
    v = np.array(mid, float) - c
    far = float(np.hypot(*v)) + SEES_M
    a = np.arctan2(v[1], v[0])
    arc = [c + far * np.array([np.cos(a + w), np.sin(a + w)]) for w in np.linspace(-SEES_RAD, SEES_RAD, 9)]
    back = c - 1.5 * v / max(np.hypot(*v), 1e-6)
    return shapely.Polygon([back, *arc])


def ring(g, ground, camera: list, mid, deck=None) -> shapely.Polygon:
    """The closed ground: one piece, without the houses, on the level of the set."""
    want = shapely.union(ground.buffer(BESIDE_M), seen(camera, mid))
    if deck is not None:
        # (all the width of the bridge, as long as the set)
        line = shapely.intersection(shapely.union_all(g.named[deck]), ground.buffer(6.0))
        return _outline(shapely.buffer(line, DECK_M, cap_style="flat"), ground)
    i = g.t_house.query(want, predicate="intersects")
    if len(i):
        want = shapely.difference(want, shapely.union_all(g.houses[i]))
    x0, z0, x1, z1 = want.bounds
    x, z = np.meshgrid(np.arange(x0, x1, CELL_M), np.arange(z0, z1, CELL_M))
    x, z = x.ravel() + CELL_M / 2, z.ravel() + CELL_M / 2
    own = shapely.contains_xy(ground, x, z)
    y = g.level(x, z)
    y0 = float(np.nanmedian(y[own])) if own.any() else float(g.level(*mid)[0])
    off = ~(np.abs(y - y0) < LEVEL_M) & ~own
    if off.any():
        h = CELL_M / 2 + 0.01
        want = shapely.difference(
            want, shapely.union_all(shapely.box(x[off] - h, z[off] - h, x[off] + h, z[off] + h))
        )
    return _outline(want, ground)


def floor(g, area: shapely.Polygon) -> float:
    """Height of the ground of the set (m): who walks on a bridge over it is not on it."""
    c = shapely.get_coordinates(shapely.segmentize(area.exterior, 3.0))
    return round(float(np.nanmedian(g.level(c[:, 0], c[:, 1]))), 1)


def _outline(area, ground) -> shapely.Polygon:
    """The piece the set is on, without holes and slivers."""
    area = shapely.buffer(shapely.buffer(area, -0.6), 0.6)
    parts = shapely.get_parts(area)
    parts = parts[shapely.get_type_id(parts) == 3]
    best = max(parts, key=lambda q: q.intersection(ground).area)
    return shapely.simplify(shapely.Polygon(best.exterior), 0.4)


def _reach(solid, p: np.ndarray, n: np.ndarray, most: float) -> float:
    """Metres from p along n to a wall, at most `most`."""
    hit = shapely.intersection(shapely.LineString([p, p + n * most]), solid)
    return most if hit.is_empty else max(0.4, float(shapely.Point(p).distance(hit)) - WALL_GAP_M)


def ways_in(g, ways: cs.Ways, area: shapely.Polygon, deck: bool = False) -> list[list[float]]:
    """Where ways come in: x, z, direction of the row of barriers, half its length."""
    edge = shapely.get_exterior_ring(area)
    near = area.buffer(12.0)
    solid = shapely.union_all(g.houses[g.t_house.query(near, predicate="intersects")])
    found = []
    level = cs.BRIDGE if deck else cs.GROUND
    seg = np.stack([ways.p[ways.a], ways.p[ways.b]], axis=1)
    own = np.flatnonzero(
        (ways.level == level) & (np.hypot(*(ways.mid - [area.centroid.x, area.centroid.y]).T) < 160)
    )
    rows = [(seg[k], bool(ways.car[k]), float(ways.width[k])) for k in own]
    if not deck:
        for line in ways.stairs:
            if near.intersects(shapely.LineString(line)):
                rows += [(np.array(q), False, 2.0) for q in zip(line[:-1], line[1:], strict=True)]
    for s, car, width in rows:
        x = shapely.intersection(shapely.LineString(s), edge)
        if x.is_empty:
            continue
        v = (s[1] - s[0]) / max(np.hypot(*(s[1] - s[0])), 1e-6)
        n = np.array([-v[1], v[0]])
        for q in shapely.get_coordinates(x):
            half = MOST_HALF_M if car else max(FOOT_HALF_M, width / 2 + 0.6)
            a, b = _reach(solid, q, n, half), _reach(solid, q, -n, half)
            m = q + n * (a - b) / 2
            found.append((car, (a + b) / 2, m, float(np.arctan2(n[1], n[0]))))
    out: list[tuple] = []
    for _, half, m, h in sorted(found, key=lambda q: (-q[0], -q[1])):
        u = np.array([np.cos(h), np.sin(h)])
        line = shapely.LineString([m - u * half, m + u * half])
        if any(line.distance(o) < APART_M and o.distance(shapely.Point(m)) < APART_M for o, _ in out):
            continue
        out.append((line, [round(float(v), 2) for v in (*m, h, half)]))
    return [r for _, r in out]


def shuts(g, ways: cs.Ways, area: shapely.Polygon) -> dict:
    """What the ring closes, for the counts: metres of streets for cars and of tram tracks."""
    lines = shapely.linestrings(
        np.stack([ways.p[ways.a], ways.p[ways.b]], axis=1)[(ways.level == cs.GROUND) & ways.car]
    )
    i = g.t_tram.query(area, predicate="intersects")
    rails = shapely.length(shapely.intersection(g.t_tram.geometries[i], area)).sum() if len(i) else 0.0
    return {
        "m2": round(area.area),
        "road_m": round(float(shapely.length(shapely.intersection(lines, area)).sum())),
        "rail_m": round(float(rails)),
    }
