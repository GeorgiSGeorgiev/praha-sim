"""Underground car parks (user 2026-12-22, by the Palladium: "vehicles spawn there out of nowhere").

OSM maps the way into an underground car park as a service road that ends, or goes on as a tunnel. In
the network it became a stub in the open street on which cars appeared and vanished, or a tunnel at a
default depth that fell 10 m over 20 m. Here each such way gets a ramp: a straight sunken lane from the
street down to a car park level under it, with a covered stretch behind, where the cars come and go
unseen. The renderer cuts the ground open over the ramp (web render/tiles/garage-ramps.ts) and draws
its floor, walls and mouth from the same numbers, so the cars drive on the drawn floor.

Which ways: the open ends of service roads in tunnels, and dead ends of service roads at a mapped
`amenity=parking_entrance`. The depth and the slope are estimates (a car park level is about 3 m high).
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field

import numpy as np
import shapely

from . import sim_heights as sh
from . import tunnel_graph

SERVICE_CLASS = 9
DEPTH_M = 3.0  # the floor of the car park under the street (estimate)
SLOPE_MAX = 0.24  # a car park ramp is at most about this steep (estimate)
RAMP_M = 21.0  # its length where there is room ...
RAMP_MIN_M = DEPTH_M / SLOPE_MAX  # ... and at least
COVER_M = 6.5  # the way goes on at least this far behind the ramp, under cover: a car's length and more
STREET_GAP_M = 1.5  # the ramp starts this far past the edge of the street it leaves
BEND_M = 0.7  # a ramp's lane strays at most this far from the straight line between its ends
LOW_M = 2.4  # the least depth of a covered way
HALF_M = {1: 1.9, 2: 3.1}  # half the width between its walls, one lane or two (estimate)
EXTEND_M = 16.0  # a way that ends in the car park is drawn out under the ground at most this far
SNAP_M = 14.0  # a mapped entrance this near a dead end belongs to it
IN_BUILDING_M2 = 1.5  # a ramp may overlap a building by this much (its mouth in the wall)
CROSS_DEG = 35.0  # another lane crossing the open cut at a steeper angle than this is a street over it
PASSAGE_MAX_M = 50.0  # a through way under cover shorter than this is a passage at street level

Ground = Callable[[np.ndarray], np.ndarray]


@dataclass
class Found:
    ramps: list[dict] = field(default_factory=list)
    nodes: set[int] = field(default_factory=set)  # ends where cars come and go under the ground
    edges: set[int] = field(default_factory=set)  # edges whose heights are set here
    counts: dict = field(default_factory=dict)


def _length(p: np.ndarray) -> float:
    return float(np.hypot(*np.diff(p, axis=0).T).sum())


def find(
    polys: list[np.ndarray],
    ys: list[np.ndarray],
    vfs: list[np.ndarray],
    frm: np.ndarray,
    to: np.ndarray,
    cls: np.ndarray,
    tunnel: np.ndarray,
    bridge: np.ndarray,
    half: np.ndarray,
    two_way: np.ndarray,
    entrances: np.ndarray,
    ground: Ground,
    foot: np.ndarray | None = None,
    node_xz: np.ndarray | None = None,
    area=None,
    barred=None,
) -> Found:
    """The car park ramps; sets heights, flags and `tunnel` of their edges in place (and adds vertices to
    `polys` where a ramp begins and ends). `entrances`: (n, 2) mapped car park entrances, scene m;
    `foot`: building footprints; `node_xz`: node positions, moved with the end of a way drawn out;
    `area`: the ground drawn in detail, no ramp outside it; `barred`: ground of tunnel portals."""
    out = Found()
    at: dict[int, list[int]] = {}
    for k in range(len(polys)):
        at.setdefault(int(frm[k]), []).append(k)
        at.setdefault(int(to[k]), []).append(k)
    service = (cls == SERVICE_CLASS) & ~bridge
    built = shapely.STRtree(np.asarray(foot, dtype=object)) if foot is not None and len(foot) else None
    site = _Site(out, polys, ys, vfs, frm, to, at, half, two_way, ground, built, node_xz)
    site.area, site.barred = area, barred
    lanes = np.flatnonzero(~tunnel & ~bridge)
    site.lanes, site.lane_tree = lanes, shapely.STRtree([shapely.LineString(polys[k]) for k in lanes])
    skipped = site.skipped = {
        "passage": 0,
        "no_room": 0,
        "bent": 0,
        "in_building": 0,
        "outside": 0,
        "blocked": 0,
    }

    # the ways in tunnels, piece by piece: the edges joined under the ground
    seen: set[int] = set()
    for k0 in np.flatnonzero(tunnel & service):
        if int(k0) in seen:
            continue
        todo, comp = [int(k0)], []
        seen.add(int(k0))
        while todo:
            k = todo.pop()
            comp.append(k)
            for n in (int(frm[k]), int(to[k])):
                for m in at[n]:
                    if tunnel[m] and m not in seen:
                        seen.add(m)
                        todo.append(m)
        if not all(service[k] for k in comp):
            continue  # part of a road tunnel
        nodes = {int(n) for k in comp for n in (frm[k], to[k])}
        ends = [n for n in nodes if len(at[n]) == 1]
        mouths = [n for n in nodes if any(not tunnel[m] for m in at[n])]
        if not ends and sum(_length(polys[k]) for k in comp) < PASSAGE_MAX_M:
            skipped["passage"] += 1
            continue
        spots = None if node_xz is None else node_xz[ends].copy()
        before = {k: (polys[k], ys[k], vfs[k]) for k in comp}
        for k in comp:  # at the car park's level throughout; the ramps are cut into it below
            ys[k] = sh.to_u16(ground(polys[k]) - DEPTH_M)
            vfs[k] = vfs[k] | np.uint8(sh.V_UNDER)
        made: list[dict] = []
        for n in mouths:
            open_ = [m for m in at[n] if not tunnel[m]]
            inner = next(m for m in at[n] if tunnel[m])
            if len(open_) != 1 or not service[open_[0]] or len(at[n]) != 2:
                # straight off a street: the ramp lies in the covered way itself
                way, start = [inner], n
            else:
                way = [open_[0], inner]
                start = int(to[way[0]]) if int(frm[way[0]]) == n else int(frm[way[0]])
            for k in way:
                before.setdefault(k, (polys[k], ys[k], vfs[k]))
            r = site.ramp(way, start, inner in at[ends[0]] if len(ends) == 1 else False)
            if r is None:
                break
            made.append(r)
        out.edges.update(comp)
        if len(made) == len(mouths) and made:
            out.ramps.extend(made)
            out.nodes.update(ends)
            _even(polys, ys, vfs, sorted({*comp, *(k for r in made for k in r["way"])}), made, ground)
            for r in made:
                del r["way"]
            continue
        # no ramp fits: it stays in the street, a gate in a wall where it ends
        for k, (p, _, f) in before.items():
            polys[k], ys[k] = p, np.full(len(p), sh.DRAPE, dtype=np.uint16)
            vfs[k] = f & ~np.uint8(sh.V_UNDER)
        if spots is not None:
            node_xz[ends] = spots
        for k in comp:
            tunnel[k] = False
        out.nodes.update(ends)
    # dead ends in the open at a mapped entrance
    if len(entrances):
        tree = shapely.STRtree(shapely.points(entrances))
        for n, ks in at.items():
            if len(ks) != 1 or not service[ks[0]] or tunnel[ks[0]] or n in out.nodes:
                continue
            k = ks[0]
            p = polys[k][0] if int(frm[k]) == n else polys[k][-1]
            if not len(tree.query(shapely.Point(p), predicate="dwithin", distance=SNAP_M)):
                continue
            far = int(to[k]) if int(frm[k]) == n else int(frm[k])
            r = site.ramp([k], far, True)
            if r is not None:
                del r["way"]
                out.ramps.append(r)
                out.edges.add(k)
                out.nodes.add(n)
                tunnel[k] = True
    out.counts = {"ramps": len(out.ramps), "ends": len(out.nodes), "skipped": skipped}
    return out


def _even(
    polys: list[np.ndarray],
    ys: list[np.ndarray],
    vfs: list[np.ndarray],
    edges: list[int],
    made: list[dict],
    ground: Ground,
) -> None:
    """The covered ways run evenly from the foot of one ramp to the foot of the next. At DEPTH_M under
    every bump of the street, two ramps under the main station met a floor 3 m higher (user 2026-12-22)."""
    runs = []
    for k in edges:
        under = np.flatnonzero(vfs[k] & sh.V_UNDER)
        if len(under) > 1 and _length(polys[k][under]) > 0.1:
            runs.append((k, under))
    if not runs:
        return
    feet = np.array([[r["x"] + r["dx"] * r["len"], r["z"] + r["dz"] * r["len"]] for r in made])
    floor = np.array([r["floor"] for r in made])

    def blind(p: np.ndarray) -> np.ndarray:  # an end inside the car park: level with the ramp nearest it
        return floor[np.argmin(np.hypot(*(p[:, None] - feet[None]).transpose(2, 0, 1)), axis=1)]

    solved, _ = tunnel_graph.solve([shapely.LineString(polys[k][u]) for k, u in runs], feet, floor, blind)
    for (k, u), (at, h) in zip(runs, solved, strict=True):
        if len(at) < 2:
            continue
        s = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(polys[k][u], axis=0).T))])
        # never out of the ground where it falls away between them
        ys[k][u] = sh.to_u16(np.minimum(np.interp(s, at, h), ground(polys[k][u]) - LOW_M))


@dataclass
class _Site:
    out: Found
    polys: list[np.ndarray]
    ys: list[np.ndarray]
    vfs: list[np.ndarray]
    frm: np.ndarray
    to: np.ndarray
    at: dict[int, list[int]]
    half: np.ndarray
    two_way: np.ndarray
    ground: Ground
    built: shapely.STRtree | None
    node_xz: np.ndarray | None
    skipped: dict = field(default_factory=dict)
    area: shapely.Geometry | None = None
    barred: shapely.Geometry | None = None
    lanes: np.ndarray | None = None
    lane_tree: shapely.STRtree | None = None

    def ramp(self, way: list[int], start: int, ends_here: bool) -> dict | None:
        """One ramp down the edges `way` from node `start` (at the street); None where it does not fit.
        `ends_here`: the way ends in the car park, so it may be drawn out under the ground."""
        return _ramp(self, way, start, ends_here)


def _blocked(site: _Site, way: list[int], a: np.ndarray, b: np.ndarray, w: float) -> str | None:
    """What stands in the ramp's whole width (its middle line alone missed walls and houses in half of
    it, user 2026-12-23: "barriers and walls on top of the entrance")."""
    d = (b - a) / max(float(np.hypot(*(b - a))), 1e-6)
    side = np.array([-d[1], d[0]]) * (w + 0.2)
    box = shapely.Polygon([a - side, a + side, b + d + side, b + d - side])
    if site.area is not None and not shapely.contains(site.area, box):
        return "outside"
    if site.built is not None:
        near = site.built.geometries[site.built.query(box, predicate="intersects")]
        if shapely.area(shapely.intersection(near, box)).sum() > IN_BUILDING_M2:
            return "in_building"
    if site.barred is not None and shapely.intersects(site.barred, box):
        return "blocked"
    cut = shapely.LineString([a + d, b])
    for i in site.lane_tree.query(cut, predicate="intersects") if site.lane_tree is not None else []:
        if int(site.lanes[i]) in way:
            continue
        c = shapely.get_coordinates(shapely.intersection(site.lane_tree.geometries[i], box))
        v = c[-1] - c[0] if len(c) > 1 else d
        if abs(v @ d) < np.cos(np.radians(CROSS_DEG)) * np.hypot(*v):
            return "blocked"
    return None


def _ramp(site: _Site, way: list[int], start: int, ends_here: bool) -> dict | None:
    polys, ys, vfs, frm, to = site.polys, site.ys, site.vfs, site.frm, site.to
    at, half, ground, skipped = site.at, site.half, site.ground, site.skipped
    line = []  # the way from the street, its edges one after the other
    n = start
    for k in way:
        p = polys[k] if int(frm[k]) == n else polys[k][::-1]
        line.append(p)
        n = int(to[k]) if int(frm[k]) == n else int(frm[k])
    xy = np.vstack([line[0], *(p[1:] for p in line[1:])])
    cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])
    total = float(cum[-1])
    street = max((float(half[m]) for m in at[start] if m not in way), default=0.0)
    s0 = street + STREET_GAP_M if len(at[start]) > 1 else 1.0
    first = _length(line[0]) if len(line) > 1 else None
    tip = None
    short = s0 + RAMP_MIN_M + COVER_M - total
    if ends_here and short > 0:
        if short > EXTEND_M:
            skipped["no_room"] += 1
            return None
        # the way goes on under the ground far enough for a car to be out of sight
        u = (xy[-1] - xy[-2]) / max(float(np.hypot(*(xy[-1] - xy[-2]))), 1e-6)
        tip = xy[-1] + u * (short + 0.5)
        xy, line[-1] = np.vstack([xy, tip]), np.vstack([line[-1], tip])
        cum = np.append(cum, total + short + 0.5)
        total = float(cum[-1])
    room = total - COVER_M - s0
    # where the open way ends is where the mouth is, if the ramp fits before it
    if first is not None and first - s0 >= RAMP_MIN_M:
        room = min(room, first - s0)
        s0 = max(s0, first - RAMP_M)
        room = first - s0
    if room < RAMP_MIN_M:
        skipped["no_room"] += 1
        return None
    s1 = s0 + min(room, RAMP_M)

    def point(s: float) -> np.ndarray:
        return np.array([np.interp(s, cum, xy[:, 0]), np.interp(s, cum, xy[:, 1])])

    # straight enough: the ramp may be shortened from the street's side
    while True:
        a, b = point(s0), point(s1)
        inside = [point(s) for s in np.linspace(s0, s1, 9)[1:-1]]
        off = max(shapely.distance(shapely.LineString([a, b]), shapely.Point(q)) for q in inside)
        if off <= BEND_M:
            break
        if s1 - s0 - 1.0 < RAMP_MIN_M:
            skipped["bent"] += 1
            return None
        s0 += 1.0
    # an open cut cannot lie inside a building (its mouth may be in the wall)
    if site.built is not None:
        cut = shapely.LineString([a, b])
        for m in site.built.query(cut, predicate="intersects"):
            if shapely.length(shapely.intersection(cut, site.built.geometries[m])) > 1.0:
                skipped["in_building"] += 1
                return None
    w = HALF_M[2 if any(site.two_way[k] for k in way) else 1]
    if (why := _blocked(site, way, a, b, w)) is not None:
        skipped[why] += 1
        return None
    g = ground(np.vstack([a, b]))
    top, floor = float(g[0]), float(g[1]) - DEPTH_M
    # heights: the street down to s0, the floor's plane to s1, then under the ground
    base = 0.0
    for k, p in zip(way, line, strict=True):
        c = base + np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
        add = [s for s in (s0, s1) if c[0] + 0.05 < s < c[-1] - 0.05 and np.abs(c - s).min() > 0.05]
        s_all = np.sort(np.concatenate([c, add]))
        q = np.column_stack([np.interp(s_all, c, p[:, 0]), np.interp(s_all, c, p[:, 1])])
        u = np.clip((s_all - s0) / (s1 - s0), 0.0, 1.0)
        y = np.where(
            s_all <= s0, ground(q), np.where(s_all < s1, top + (floor - top) * u, ground(q) - DEPTH_M)
        )
        y = np.where(np.abs(s_all - s1) < 0.06, floor, y)
        f = np.zeros(len(q), dtype=np.uint8)
        f[s_all > s1 - 0.06] = sh.V_UNDER
        yy = sh.to_u16(y)
        # in the street it drapes, but for the vertex the ramp begins at
        early = s_all < s0 - 0.06
        early[:-1] &= early[1:] | (s_all[1:] < s0 - 0.06)
        yy[early] = sh.DRAPE
        if int(frm[k]) != start:
            q, yy, f = q[::-1], yy[::-1], f[::-1]
        start = int(to[k]) if int(frm[k]) == start else int(frm[k])
        polys[k], ys[k], vfs[k] = q.copy(), yy.copy(), f.copy()
        base = float(c[-1])
    d = (b - a) / max(float(np.hypot(*(b - a))), 1e-6)
    side = np.array([-d[1], d[0]])
    # the street beside it, left and right of the way down, at its top and at its mouth
    beside = ground(
        np.vstack([a - side * (w + 0.6), a + side * (w + 0.6), b - side * (w + 0.6), b + side * (w + 0.6)])
    )
    if tip is not None and site.node_xz is not None:
        site.node_xz[n] = tip
    site.out.edges.update(way)
    return {
        "way": list(way),
        "x": round(float(a[0]), 2),
        "z": round(float(a[1]), 2),
        "dx": round(float(d[0]), 4),
        "dz": round(float(d[1]), 4),
        "len": round(float(np.hypot(*(b - a))), 2),
        "half": w,
        "top": round(top, 2),
        "floor": round(floor, 2),
        "beside": [round(float(v), 2) for v in beside],
    }
