"""Where each kind of animal of an enclosure can go: places and the straight ways between them.

Every way was checked: it stays inside all barriers with room for the body, and off rocks, trunks, walls and
trees. The web only ever moves an animal along such a way, so none can leave or walk through a thing.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
import shapely
from shapely.geometry import LineString, Point

from . import traits
from .enclosures import Enclosure
from .furnish import Furniture, perches
from .zone import Zone

LAND, WATER, PERCH, DOOR, FEED, REST = range(6)
PER_M2 = 28.0  # one place on so much ground
LEAST, MOST = 5, 34
FAN = 5  # ways from a place


@dataclass
class Nav:
    nodes: list[tuple[float, float, int, float]] = field(
        default_factory=list
    )  # x, z, kind, height over ground
    ways: list[tuple[int, int]] = field(default_factory=list)


def _spread(pts: np.ndarray, n: int, first: np.ndarray) -> np.ndarray:
    """`n` of the points, each as far as can be from those already chosen."""
    if len(pts) <= n:
        return pts
    d = np.full(len(pts), np.inf)
    for q in first:
        d = np.minimum(d, np.hypot(pts[:, 0] - q[0], pts[:, 1] - q[1]))
    pick = [int(np.argmax(np.where(np.isinf(d), 0, d)))]
    for _ in range(n - 1):
        q = pts[pick[-1]]
        d = np.minimum(d, np.hypot(pts[:, 0] - q[0], pts[:, 1] - q[1]))
        pick.append(int(np.argmax(d)))
    return pts[pick]


def _grid(area, step: float) -> np.ndarray:
    if area.is_empty:
        return np.empty((0, 2))
    x0, z0, x1, z1 = area.bounds
    gx, gz = np.meshgrid(np.arange(x0 + step / 2, x1, step), np.arange(z0 + step / 2, z1, step))
    p = np.column_stack([gx.ravel(), gz.ravel()])
    p = p[shapely.contains_xy(area, p[:, 0], p[:, 1])]
    if not len(p):
        parts = [q.representative_point() for q in shapely.get_parts(area) if q.area > 0.02]
        p = np.array([[q.x, q.y] for q in parts]).reshape(-1, 2)
    return p


def _largest(n: int, ways: list[tuple[int, int]]) -> set[int]:
    near: list[list[int]] = [[] for _ in range(n)]
    for a, b in ways:
        near[a].append(b)
        near[b].append(a)
    best: set[int] = set()
    seen: set[int] = set()
    for s in range(n):
        if s in seen:
            continue
        got, stack = {s}, [s]
        while stack:
            for k in near[stack.pop()]:
                if k not in got:
                    got.add(k)
                    stack.append(k)
        seen |= got
        if len(got) > len(best):
            best = got
    return best


def ways_for(e: Enclosure, z: Zone, f: Furniture, trees: np.ndarray, houses, wet, animal: dict) -> Nav:
    form, long = animal["form"], animal["length"]
    side = traits.width(form, long)
    trunk = shapely.union_all([Point(p).buffer(0.35) for p in trees]) if len(trees) else Point()
    pools = shapely.union_all(f.pools) if f.pools else Point()
    water = shapely.union_all([wet.intersection(z.land), pools]) if f.pools else wet.intersection(z.land)
    solid = shapely.union_all(
        [s for p, s in zip(_kinds(f), f.solid, strict=True) if p not in ("pool", "tier")]
    )
    swims = form in traits.SWIM and water.area > 1.5
    dry = z.land.difference(shapely.union_all([houses, trunk, solid]))
    ground = dry.difference(water.buffer(0.15))
    room = (dry if swims else ground).buffer(-side)
    turn = (dry if swims else ground).buffer(-max(side, 0.5 * long + 0.12))
    if turn.area < 0.12 * room.area:  # a small yard: the body turns on the spot in what room there is
        turn = room
    n = int(min(MOST, max(LEAST, z.land.area / PER_M2)))
    n = max(n, int(2.4 * sum(animal["count"])))  # and room for a whole colony to move about
    nav = Nav()
    pts: list[tuple[float, float, int, float]] = []
    for kind, x, y, _, size in f.props:
        if kind in ("feed", "shelter"):  # stands beside it
            ring = shapely.points([[x + (0.8 * size + side + 0.25) * math.cos(a),
                                    y + (0.8 * size + side + 0.25) * math.sin(a)]
                                   for a in np.linspace(0, 6.28, 16)])  # fmt: skip
            ok = [p for p in ring if room.contains(p)]
            for p in ok[:: max(1, len(ok) // 3)][:3]:
                pts.append((p.x, p.y, FEED if kind == "feed" else REST, 0.0))
    step = max(0.35, min(2.0, math.sqrt(z.land.area) / 16))
    on_land = _grid(turn.difference(water.buffer(0.3)) if swims else turn, step)
    first = np.array([p[:2] for p in pts]).reshape(-1, 2)
    pts += [(float(x), float(y), LAND, 0.0) for x, y in _spread(on_land, n, first)]
    if swims:
        depth = water.intersection(room)
        if form in traits.WADE_ONLY and form == "flamingo":
            depth = depth.difference(water.buffer(-4.0))  # near the bank
        wetp = _grid(depth, step)
        pts += [(float(x), float(y), WATER, 0.0) for x, y in _spread(wetp, max(4, n // 2), np.empty((0, 2)))]
    if not pts:
        q = max(shapely.get_parts(z.land), key=lambda p: p.area).representative_point()
        pts = [(q.x, q.y, LAND, 0.0)]
    xy = np.array([p[:2] for p in pts])
    shapely.prepare(room)
    ways: set[tuple[int, int]] = set()
    for i in range(len(xy)):
        d = np.hypot(xy[:, 0] - xy[i, 0], xy[:, 1] - xy[i, 1])
        got = 0
        for j in np.argsort(d)[1:]:
            if got >= FAN or d[j] > 45:
                break
            if d[j] > 0.2 and room.covers(LineString([xy[i], xy[j]])):
                ways.add((min(i, int(j)), max(i, int(j))))
                got += 1
    keep = sorted(_largest(len(pts), list(ways)))
    at = {k: i for i, k in enumerate(keep)}
    nav.nodes = [pts[k] for k in keep]
    nav.ways = sorted((at[a], at[b]) for a, b in ways if a in at and b in at)
    _high(e, f, z, nav, form)
    free = ground.buffer(-0.12)
    for x, y, a in f.doors:
        inside = (x + 0.45 * math.cos(a), y + 0.45 * math.sin(a))
        order = sorted((math.dist(inside, p[:2]), i) for i, p in enumerate(nav.nodes) if p[2] in (LAND, FEED))
        for d, i in order[:12]:
            way = LineString([inside, nav.nodes[i][:2]])
            if d < 30 and way.intersection(free).length > way.length - 1.2 and not way.crosses(solid):
                nav.nodes.append((x, y, DOOR, 0.0))
                nav.ways.append((i, len(nav.nodes) - 1))
                break
    return nav


def _kinds(f: Furniture) -> list[str]:
    return ["pool"] * len(f.pools) + [p[0] for p in f.props]


def _high(e: Enclosure, f: Furniture, z: Zone, nav: Nav, form: str) -> None:
    """Places on climbing frames and dead trees, for those that climb or fly."""
    if form not in traits.CLIMB | traits.FLY:
        return
    flies = form in traits.FLY
    low = [i for i, p in enumerate(nav.nodes) if p[2] == LAND]
    tops: list[int] = []
    inside = z.land.buffer(-0.35)
    for kind, x, y, turn, size in f.props:
        if kind not in ("climb", "snag"):
            continue
        own = []
        for px, py, h in perches(kind, x, y, turn, size):
            nav.nodes.append((px, py, PERCH, h))
            own.append(len(nav.nodes) - 1)
        nav.ways += [(own[0], own[1]), (own[1], own[2])]
        near = sorted((math.dist(nav.nodes[i][:2], (x, y)), i) for i in low)[:2]
        for d, i in near:
            if d < 8 and inside.covers(LineString([nav.nodes[i][:2], nav.nodes[own[0]][:2]])):
                nav.ways.append((i, own[0]))
        tops += own[1:]
    if not flies:
        keep = _largest(len(nav.nodes), nav.ways)
        if len(keep) < len(nav.nodes):
            order = sorted(keep)
            at = {k: i for i, k in enumerate(order)}
            nav.ways = [(at[a], at[b]) for a, b in nav.ways if a in at and b in at]
            nav.nodes = [nav.nodes[k] for k in order]
        return
    have = set(nav.ways)
    for i, a in enumerate(tops):
        for b in tops[i + 1 :]:
            pa, pb = nav.nodes[a], nav.nodes[b]
            if (a, b) in have or not 1.5 < math.dist(pa[:2], pb[:2]) < 16:
                continue
            if inside.covers(LineString([pa[:2], pb[:2]])):
                nav.ways.append((a, b))
