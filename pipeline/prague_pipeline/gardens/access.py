"""Ways into the properties: gates for cars and for people, and the path from the gate to the house."""

from __future__ import annotations

import numpy as np
import shapely

from . import fences as fe
from . import plots as pl

WICKET_M = 1.1
GATE_MAX_M = 9.0
GATE_REACH_M = 2.0  # a mapped entry this near to a property's front is its gate
PATH_W = 1.2
DOOR_IN_M = 0.4
LINK_M = 0.8  # paving that comes this near to both the front and the house is the path already
CORNER_M = 0.7
NEAR_M = 0.7  # a fence this near to a border stands on it
GAP_M = 0.9  # one gets through


def substring(line, a: float, b: float):
    """The part of a line between two distances along it."""
    xy = shapely.get_coordinates(line)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
    a, b = max(a, 0.0), min(b, s[-1])
    if b - a < 1e-3:
        return None
    at = lambda t: [np.interp(t, s, xy[:, 0]), np.interp(t, s, xy[:, 1])]  # noqa: E731
    return shapely.LineString([at(a), *xy[(s > a) & (s < b)].tolist(), at(b)])


def door(house, front) -> np.ndarray:
    """Where one enters a house whose doors nobody mapped: the middle of the wall that looks at the front."""
    xy = shapely.get_coordinates(
        shapely.get_exterior_ring(max(shapely.get_parts(house), key=lambda g: g.area))
    )
    a, b = xy[:-1], xy[1:]
    length = np.hypot(*(b - a).T)
    mid = (a + b) / 2
    far = shapely.distance(shapely.points(mid), front)
    return mid[int(np.argmin(np.where(length >= 1.6, far - 0.15 * np.minimum(length, 12), np.inf)))]


def car_gates(entries: np.ndarray, p: pl.Properties, houses: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Mapped entries that lead into a property, not through a house: the line, the property."""
    length = shapely.length(entries)
    ok = (length >= 1.8) & (length <= GATE_MAX_M)
    ok[np.unique(shapely.STRtree(houses).query(entries, predicate="dwithin", distance=0.5)[0])] = False
    e = entries[ok]
    a, b = fe.sides(e, p.ground)
    who = np.maximum(a, b)
    return e[who >= 0], who[who >= 0]


def cut(runs: fe.Runs, i: int, spot, f: int):
    """Puts a wicket into run i, as near to `spot` as the run allows; returns its line."""
    line = runs.line[i]
    s = float(shapely.line_locate_point(line, shapely.Point(spot)))
    lo = min(CORNER_M, (line.length - WICKET_M) / 2)
    s = min(max(s - WICKET_M / 2, lo), line.length - WICKET_M - lo)
    gate = substring(line, s, s + WICKET_M)
    style, h, tone, real = runs.style[i], runs.height[i], runs.tone[i], runs.real[i]
    rest = [substring(line, 0, s), substring(line, s + WICKET_M, line.length)]
    rest = [r for r in rest if r is not None and r.length > 0.15]
    runs.line[i] = rest[0]
    for r in rest[1:]:
        runs.add(r, style, h, tone, real, f)
    runs.add(gate, style + fe.WICKET, h, tone, False, f)
    return gate


def shut(p: pl.Properties, runs: fe.Runs, houses: np.ndarray, which: np.ndarray) -> np.ndarray:
    """The properties among `which` one cannot get into: fences and houses all round, no gate, no gap."""
    lines = np.array(runs.line, dtype=object)
    gates = np.array([s >= fe.GATE for s in runs.style])
    ring = shapely.boundary(p.ground[which])
    has = np.zeros(len(which), bool)
    has[np.unique(shapely.STRtree(lines[gates]).query(ring, predicate="dwithin", distance=NEAR_M)[0])] = True
    # (only those with a fence at all can be shut)
    tree = shapely.STRtree(lines[~gates])
    near = np.zeros(len(which), bool)
    near[np.unique(tree.query(ring, predicate="dwithin", distance=NEAR_M)[0])] = True
    rows = np.flatnonzero(near & ~has)
    walls = np.concatenate([shapely.buffer(lines[~gates], NEAR_M, quad_segs=1), shapely.buffer(houses, 0.6)])
    left = ring[rows].copy()
    gi, wi = shapely.STRtree(walls).query(left, predicate="intersects")
    order = np.argsort(gi, kind="stable")
    gi, wi = gi[order], wi[order]
    for k in np.split(np.arange(len(gi)), np.flatnonzero(np.diff(gi)) + 1):
        if len(k):
            left[gi[k[0]]] = shapely.difference(left[gi[k[0]]], shapely.union_all(walls[wi[k]]))
    parts, i = shapely.get_parts(shapely.line_merge(left), return_index=True)
    open_ = np.zeros(len(rows), bool)
    open_[i[shapely.length(parts) >= GAP_M]] = True
    return which[rows[~open_]]


def let_in(p: pl.Properties, runs: fe.Runs, which: np.ndarray, ways: np.ndarray) -> int:
    """A wicket for each of the shut properties, where its fence comes nearest to a street or a path."""
    lines = np.array(runs.line, dtype=object)
    ok = np.array([s < fe.GATE for s in runs.style]) & (shapely.length(lines) >= WICKET_M + 0.4)
    rows = np.flatnonzero(ok)
    tree, streets = shapely.STRtree(lines[rows]), shapely.STRtree(ways)
    done = 0
    pieces: dict[
        int, list[int]
    ] = {}  # what a run cut before is now: a fence two neighbours share has two gates
    for k in which.tolist():
        near = rows[tree.query(shapely.boundary(p.ground[k]), predicate="dwithin", distance=NEAR_M)].tolist()
        near = [j for i in near for j in pieces.get(i, [i]) if runs.line[j].length >= WICKET_M + 0.4]
        edge = shapely.buffer(shapely.boundary(p.ground[k]), NEAR_M, quad_segs=1)
        # (the part of the run that is this property's, not where it goes on along the next one)
        own = [shapely.intersection(runs.line[i], edge) for i in near]
        near = [(i, g) for i, g in zip(near, own, strict=True) if g.length >= WICKET_M]
        if not near:
            continue
        part = np.array([g for _, g in near], dtype=object)
        to = streets.nearest(part)
        best = int(np.argmin(shapely.distance(part, ways[to])))
        i, g = near[best]
        spot = shapely.get_coordinates(shapely.shortest_line(g, ways[to[best]]))[0]
        n = len(runs.line)
        cut(runs, i, spot, k)
        whole = next((w for w, js in pieces.items() if i in js), i)
        pieces.setdefault(whole, [i]).extend(range(n, len(runs.line) - 1))  # (the last one is the gate)
        done += 1
    return done


def wickets(runs: fe.Runs, p: pl.Properties, houses: np.ndarray, doors: dict[int, np.ndarray],
            paving: np.ndarray, has_gate: np.ndarray) -> tuple[list, dict]:  # fmt: skip
    """Cuts a small gate into each home's street front and gives the paths from there to the door.
    `doors`: a mapped entrance of a house. Returns (paths as (line, width, property), counts)."""
    by: dict[int, list[int]] = {}
    for i, f in enumerate(runs.front):
        if f >= 0 and runs.style[i] < fe.GATE:
            by.setdefault(f, []).append(i)
    tree = shapely.STRtree(paving) if len(paving) else None
    paths, count = [], {"wickets": 0, "paths_real": 0, "paths_generated": 0, "front_without_room": 0}
    for f in sorted(by):
        rows = by[f]
        house = houses[p.house[f]]
        whole = shapely.union_all([runs.line[i] for i in rows])
        at = doors.get(int(p.house[f]))
        at = door(house, whole) if at is None else at
        near = tree.query(house, predicate="dwithin", distance=LINK_M).tolist() if tree is not None else []
        link = [g for g in near if shapely.distance(paving[g], whole) < LINK_M]
        if link:
            g = paving[min(link, key=lambda k: paving[k].distance(shapely.Point(at)))]
            spot = shapely.get_coordinates(shapely.shortest_line(g, whole))[1]
            inside = shapely.intersection(shapely.buffer(g, LINK_M), whole)
            if inside.length > WICKET_M:
                spot = shapely.get_coordinates(
                    shapely.line_interpolate_point(
                        max(shapely.get_parts(inside), key=lambda q: q.length), 0.5, normalized=True
                    )
                )[0]
        else:
            spot = at
        i = min(
            rows,
            key=lambda k: (runs.line[k].length < WICKET_M + 1, runs.line[k].distance(shapely.Point(spot))),
        )
        line = runs.line[i]
        if line.length < WICKET_M + 0.4:
            count["front_without_room"] += 1
            continue
        gate = cut(runs, i, spot, f)
        count["wickets"] += 1
        if link:
            count["paths_real"] += 1
            continue
        m = shapely.get_coordinates(shapely.line_interpolate_point(gate, 0.5, normalized=True))[0]
        path = around(m, at, house)
        if path is not None and path.length > 1.0:
            paths.append((path, PATH_W, f))
            count["paths_generated"] += 1
    return paths, count


def around(a: np.ndarray, b: np.ndarray, house):
    """A path from the gate to the door that goes round the house's corners, not through it."""
    straight = shapely.LineString([a, b])
    if shapely.length(shapely.intersection(straight, shapely.buffer(house, -0.2))) < 0.3:
        return straight
    ring = shapely.get_exterior_ring(shapely.convex_hull(shapely.buffer(house, 1.1, join_style="mitre")))
    s, t = (float(shapely.line_locate_point(ring, shapely.Point(q))) for q in (a, b))
    lo, hi = min(s, t), max(s, t)
    one = substring(ring, lo, hi)
    back = [substring(ring, hi, ring.length), substring(ring, 0, lo)]
    two = np.concatenate([shapely.get_coordinates(k) for k in back if k is not None])
    way = shapely.get_coordinates(one) if one is not None and one.length <= ring.length / 2 else two
    if len(way) < 2:
        return straight
    if np.hypot(*(way[0] - a)) > np.hypot(*(way[-1] - a)):
        way = way[::-1]
    return shapely.LineString([a, *way.tolist(), b])
