"""The room the vehicles take, seen from above, as the simulation drives them: the lanes of every street, the
turns at every junction (web/src/sim/traffic/path.ts, here a little wider) and the bodies of the trams
and buses along their lines. Nothing they cannot go round may stand in it: trunks, lamps, benches (user
2026-12-28; the web's tests/e2e/tools/bodycheck.ts drives the real bodies past everything that stands)."""

from __future__ import annotations

import numpy as np
import shapely
import shapely.ops

from ..context import Context
from ..io import read_layer
from . import sim_transit_shapes as ts
from . import stop_posts as sp
from .frame import krovak_to_scene, to_scene

TURN_M = 8.0  # a turn starts and ends this far from the node (path.ts TURN_R)
TURN_MAX_SHARE = 0.45  # … or this share of a short link
LORRY = (4.25, 1.25)  # half length and width
AIR_M = 0.25  # between a body and what stands beside it
TURN_AIR_M = 0.5  # … and in a turn, which the game lays a little otherwise
JOIN_M = 45.0  # over its last metres a one-way street moves over beside the lanes it joins (path.ts laneLat)
JOIN_COS = 0.85
MODES = {ts.TRAM: sp.TRAM_BODY, ts.BUS: sp.BUS_BODY, ts.TROLLEYBUS: sp.BUS_BODY}


def lane_counts(edges) -> tuple[np.ndarray, np.ndarray]:
    """Lanes forwards and backwards as the network packs them (a one-way street has none back)."""
    f, b = (edges[c].fillna(1).to_numpy(dtype=int) for c in ("lanes_fwd", "lanes_bwd"))
    return f, np.where(edges["oneway"].to_numpy(dtype=int) == 1, 0, b)


def half_lanes(f: np.ndarray, b: np.ndarray) -> np.ndarray:
    return np.where(b == 0, f * sp.LANE_M / 2, np.maximum(f, b) * sp.LANE_M)


def _ends(g: np.ndarray, f: np.ndarray, b: np.ndarray) -> dict[tuple, list]:
    """Per node: the ways in and out, each (points of its lanes, direction of travel) TURN_M from the node."""
    at: dict[tuple, list] = {}
    for line, nf, nb, i in zip(g, f, b, range(len(g)), strict=True):
        c = shapely.get_coordinates(line)
        if len(c) < 2:
            continue
        r = min(TURN_M, TURN_MAX_SHARE * line.length)
        for end in (0, 1):
            node = tuple(np.round(c[-end], 1))
            p, q = (line.interpolate(r + d if end == 0 else line.length - r - d) for d in (0.0, 0.5))
            out = np.array([q.x - p.x, q.y - p.y])  # away from the node
            out /= max(float(np.hypot(*out)), 1e-9)
            for lanes, way in ((nf if end == 0 else nb, "out"), (nb if end == 0 else nf, "in")):
                if not lanes:
                    continue
                go = out if way == "out" else -out
                right = np.array([-go[1], go[0]])
                first = -(lanes - 1) / 2 * sp.LANE_M if nb == 0 else sp.LANE_M / 2
                lat = {first, first + (lanes - 1) * sp.LANE_M}
                at.setdefault(node, []).append(
                    (way, i, [np.array([p.x, p.y]) + right * v for v in sorted(lat)], go)
                )
    return at


def curve(a: np.ndarray, ta: np.ndarray, b: np.ndarray, tb: np.ndarray, n: int = 12) -> np.ndarray:
    """The way of a turn from a (going ta) to b (going tb), with a straight piece before and after it."""
    span = float(np.hypot(*(b - a)))
    h = span * 2 / (3 * (1 + max(float(ta @ tb), 0.0)))
    u = np.linspace(0, 1, n)[:, None]
    c1, c2 = a + ta * h, b - tb * h
    mid = (1 - u) ** 3 * a + 3 * (1 - u) ** 2 * u * c1 + 3 * (1 - u) * u * u * c2 + u**3 * b
    return np.vstack([a - ta * LORRY[0], mid, b + tb * LORRY[0]])


def turns(g: np.ndarray, f: np.ndarray, b: np.ndarray, near: shapely.STRtree, reach: float) -> np.ndarray:
    """The bodies of a lorry through every turn within `reach` of the given points."""
    half = (LORRY[0], LORRY[1] + TURN_AIR_M)
    seen: dict = {}
    ends = {node: ways for node, ways in _ends(g, f, b).items() if len(ways) > 1}
    if not ends:
        return np.zeros(0, dtype=object)
    close, _ = near.query(shapely.points(np.array(list(ends))), predicate="dwithin", distance=30)
    nodes = list(ends)
    for k in np.unique(close):
        ways = ends[nodes[k]]
        for way, i, pts, go in ways:
            if way != "in":
                continue
            for way2, j, pts2, go2 in ways:
                if way2 != "out" or i == j:
                    continue
                # inner lane to inner lane, outer to outer
                for p, q in {(0, 0), (len(pts) - 1, len(pts2) - 1)}:
                    line = curve(pts[p], go, pts2[q], go2)
                    for _, x, z, t in sp.bodies(line, half, near, reach):
                        seen.setdefault((round(x * 5), round(z * 5), round(t * 30)), (x, z, t))
    return sp.rects(np.array(list(seen.values())), *half)


def join_ends(g: np.ndarray, f: np.ndarray, b: np.ndarray) -> list[tuple]:
    """The end of every one-way street that goes on in a wider one, as wide as that: it may lie beside any
    of its lanes there. (Its line, half of the room.)"""
    way = [shapely.get_coordinates(q) for q in g]
    start: dict[tuple, list[int]] = {}
    for i, c in enumerate(way):
        if b[i] == 0 and len(c) > 1:
            start.setdefault(tuple(np.round(c[0], 1)), []).append(i)
    out = []
    for i, c in enumerate(way):
        if b[i] or len(c) < 2:
            continue
        for j in start.get(tuple(np.round(c[-1], 1)), ()):
            u, v = c[-1] - c[-2], way[j][1] - way[j][0]
            if f[j] <= f[i] or u @ v < JOIN_COS * np.hypot(*u) * np.hypot(*v):
                continue
            end = shapely.ops.substring(g[i], max(g[i].length - JOIN_M, 0), g[i].length)
            out.append((end, f[j] * sp.LANE_M / 2 - (sp.LANE_M / 2 - LORRY[1]) + TURN_AIR_M))
    return out


def joins(g: np.ndarray, f: np.ndarray, b: np.ndarray) -> list:
    return [end.buffer(half) for end, half in join_ends(g, f, b)]


_LINES: dict[tuple, list] = {}


def _transit_lines(path, ctx: Context) -> list[tuple[int, np.ndarray]]:
    """(mode, line) of every tram and bus shape as the game runs it, worked out once a run."""
    key = (str(path), path.stat().st_mtime_ns)
    if key not in _LINES:
        df = read_layer(path, "shapes")
        snapper = ts.ShapeSnapper(ctx)
        _LINES[key] = [
            (
                m,
                np.column_stack(
                    krovak_to_scene(*np.asarray(snapper.process(m, np.asarray(g.coords)[:, :2])[0]).T)
                ),
            )
            for g, m in zip(df.geometry.to_numpy(), df["mode"].to_numpy(dtype=int), strict=True)
            if m in MODES
        ]
    return _LINES[key]


def transit_bodies(ctx: Context, around: np.ndarray, reach: float, air: float = AIR_M) -> np.ndarray:
    """Where trams and buses pass near the given points, on the lines the game runs them on."""
    near = shapely.STRtree(shapely.points(around))
    seen: dict = {}
    for mode, line in _transit_lines(ctx.paths.build("10_transit") / "transit.gpkg", ctx):
        for key, x, z, a in sp.bodies(line, MODES[mode], near, reach):
            seen.setdefault((mode == ts.TRAM, *key), (x, z, a, MODES[mode]))
    rows = np.array([(x, z, a, h[0], h[1] + air) for x, z, a, h in seen.values()]).reshape(-1, 5)
    return sp.rects(rows[:, :3], rows[:, 3], rows[:, 4])


def read_edges(ctx: Context):
    """The streets the network has, but for those in tunnels."""
    edges = read_layer(
        ctx.paths.build("06_roads") / "roads.gpkg",
        "edges",
        columns=["lanes_fwd", "lanes_bwd", "tunnel", "oneway"],
    )
    return edges[~edges["tunnel"].fillna(False).to_numpy(dtype=bool)]


def load(ctx: Context, around: np.ndarray, reach: float = 9.0) -> tuple[np.ndarray, dict]:
    """(shapes nothing may stand in near the given points, counts)."""
    edges = read_edges(ctx)
    g = to_scene(edges.geometry.to_numpy())
    f, b = lane_counts(edges)
    # (a body in the middle of the outer lane ends 0.32 m inside it)
    strips = shapely.buffer(g, half_lanes(f, b) - (sp.LANE_M / 2 - LORRY[1]) + AIR_M)
    tree = shapely.STRtree(shapely.points(around))
    turning = turns(g, f, b, tree, reach)
    lines = transit_bodies(ctx, around, reach)
    joining = joins(g, f, b)
    counts = {"streets": len(strips), "joining": len(joining), "turning": len(turning), "transit": len(lines)}
    shapes = np.empty(len(strips) + len(joining) + len(turning) + len(lines), dtype=object)
    shapes[:] = [*strips, *joining, *turning, *lines]
    return shapes, counts
