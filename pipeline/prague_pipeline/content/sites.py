"""The building sites of projects.json as they stand on free ground: fenced lots, cranes, containers.

A mapped site outline often runs along the middle of a street or over a path that is open. So the fence is
not drawn on the outline itself but round what is left of it once the open streets, tracks, paths, water and
the houses that stay are taken out. Nothing of a site can then stand in anybody's way.
"""

from __future__ import annotations

import math

import numpy as np
import shapely

from ..pack.fairs import Ground
from ..pack.grading_base import sample_dem

ROAD_M, PATH_M, TRACK_M, WATER_M, HOUSE_M = 0.9, 0.5, 2.6, 0.6, 0.3
TREE_M = 0.9
LOT_M2 = 120.0
CORNER_M = 0.4
WALL_SIDE_M = 0.8  # no fence along the wall of a house: the wall closes the site
MIN_FENCE_M = 1.5
PANEL_M = 3.0
JIB_M = (22.0, 48.0)
OVER_M = 9.0  # a jib passes this far over the highest roof within its reach
MAST_M = 1.6  # half the cross base of a crane
BOX = (6.1, 2.5)  # a site container
STOCK_M = 2.6  # radius of a heap or a stack of material
STEP_M = 3.0


def _polys(g) -> list[shapely.Polygon]:
    return [p for p in shapely.get_parts(g) if p.geom_type == "Polygon"]


def lots(site: shapely.Polygon, g: Ground, gone: set[int], extra: list) -> list[shapely.Polygon]:
    """The fenced pieces of a site. `extra`: new houses under construction; they are always inside."""
    area = shapely.union_all([site, *[shapely.buffer(e, 4.0, join_style="mitre") for e in extra]])
    cut = []

    def near(tree, by, skip: set[int] | None = None) -> None:
        for i in tree.query(area, predicate="dwithin", distance=float(np.max(by, initial=0.0))):
            if skip is None or int(i) not in skip:
                cut.append(
                    shapely.buffer(tree.geometries[i], by[i] if np.ndim(by) else by, cap_style="square")
                )

    near(g.t_house, HOUSE_M, gone)
    near(g.t_road, g.road_half + ROAD_M)
    near(g.t_path, g.path_half + PATH_M)
    near(g.t_tram, TRACK_M)
    near(g.t_water, WATER_M)
    left = shapely.difference(area, shapely.union_all(cut)) if cut else area
    # rounded off, so that no piece narrower than a person's room is fenced
    # (a mitred corner may reach out of the piece: only what lies in it counts)
    opened = shapely.buffer(shapely.buffer(left, -1.2, join_style="mitre"), 1.2, join_style="mitre")
    left = shapely.intersection(opened, left)
    out = [shapely.simplify(shapely.Polygon(p.exterior), CORNER_M) for p in _polys(left) if p.area >= LOT_M2]
    # a hole is something that stays inside the site (a listed house): it is not fenced off again
    return [p for p in out if p.is_valid and not p.is_empty]


def fences(lot: shapely.Polygon, g: Ground, gone: set[int]) -> list[np.ndarray]:
    """The lot's outline as fence runs, without the stretches along a house."""
    near = [int(i) for i in g.t_house.query(lot, predicate="dwithin", distance=1.0) if int(i) not in gone]
    line = lot.exterior
    if near:
        line = shapely.difference(line, shapely.union_all(shapely.buffer(g.houses[near], WALL_SIDE_M)))
    merged = shapely.line_merge(line) if line.geom_type == "MultiLineString" else line
    runs = [p for p in shapely.get_parts(merged) if p.length >= MIN_FENCE_M]
    return [_draped(shapely.get_coordinates(shapely.segmentize(r, PANEL_M)), g) for r in runs]


def ground(g: Ground, xz: np.ndarray) -> np.ndarray:
    return sample_dem(g.dem, xz[:, 0].copy(), xz[:, 1].copy())


def _draped(xz: np.ndarray, g: Ground) -> np.ndarray:
    """x, y, z rows on the ground."""
    return np.column_stack([xz[:, 0], ground(g, xz), xz[:, 1]])


def _spots(area) -> np.ndarray:
    """Grid points inside, the ones furthest from the edge first."""
    if area.is_empty:
        return np.empty((0, 2))
    x0, z0, x1, z1 = area.bounds
    xs, zs = np.meshgrid(np.arange(x0 + 1, x1, STEP_M), np.arange(z0 + 1, z1, STEP_M))
    p = shapely.points(xs.ravel(), zs.ravel())
    p = p[shapely.contains(area, p)]
    if not len(p):
        return np.empty((0, 2))
    d = shapely.distance(p, area.boundary)
    return shapely.get_coordinates(p[np.argsort(-d, kind="stable")])


def cranes(n: int, free, houses: list[tuple], g: Ground) -> list[list[float]]:
    """[x, y, z, height of the jib over the ground, reach]: beside the shells, else in a shaft of one."""
    out: list[list[float]] = []
    want = sorted(houses, key=lambda h: -h[0].area)
    stand = shapely.buffer(free, -MAST_M - 0.4)
    for k in range(n):
        shape, high = want[k % len(want)] if want else (free, 12.0)
        c = shape.centroid
        spots = [s for s in _spots(stand) if all(math.hypot(s[0] - o[0], s[1] - o[2]) > 25 for o in out)]
        near = min(spots, key=lambda s: shapely.distance(shape, shapely.Point(s)), default=None)
        if near is None or shapely.distance(shape, shapely.Point(near)) > 15:
            if k >= len(want):
                break
            near = (c.x, c.y)
        x, z = float(near[0]), float(near[1])
        far = float(shapely.hausdorff_distance(shapely.Point(x, z), shape))
        reach = min(max(far + 2, JIB_M[0]), JIB_M[1])
        y = float(ground(g, np.array([[x, z]]))[0])
        out.append(
            [round(x, 1), round(y, 2), round(z, 1), round(_clear(g, x, z, reach, high), 1), round(reach, 1)]
        )
    # two jibs over the same place turn at different heights
    for i, a in enumerate(out):
        for b in out[:i]:
            if math.hypot(a[0] - b[0], a[2] - b[2]) < a[4] + b[4] and abs(a[3] - b[3]) < 5:
                a[3] = round(b[3] + 5.5, 1)
    return out


def _clear(g: Ground, x: float, z: float, reach: float, high: float) -> float:
    """Height of a jib over the ground at (x, z) that clears every roof within its reach."""
    y = float(sample_dem(g.dem, np.array([x]), np.array([z]))[0])
    i = g.t_house.query(shapely.Point(x, z), predicate="dwithin", distance=reach)
    roofs = g.top[i]
    top = float(np.nanmax(roofs)) - y if len(roofs) and not np.all(np.isnan(roofs)) else 0.0
    return max(high, top) + OVER_M


def stock(free, g: Ground, seed: int) -> list[list[float]]:
    """[kind, x, y, z, turn]: containers (0), heaps of soil (1), stacks of material (2) on the free ground."""
    out: list[list[float]] = []
    rng = np.random.default_rng(seed)
    left = free
    for kind, n in ((0, 3), (1, 2), (2, 4)):
        for _ in range(n):
            reach = math.hypot(*BOX) / 2 if kind == 0 else STOCK_M
            spots = _spots(shapely.buffer(left, -reach - 0.3))
            if not len(spots):
                break
            # near the fence, out of the way: from the last third of the spots by room
            s = spots[int(rng.integers(len(spots) * 2 // 3, len(spots)))]
            turn = _along(free, s) if kind != 1 else float(rng.uniform(0, math.pi))
            y = float(ground(g, np.array([s]))[0])
            out.append([kind, round(float(s[0]), 1), round(y, 2), round(float(s[1]), 1), round(turn, 2)])
            left = shapely.difference(left, shapely.Point(s).buffer(reach + 0.6))
    return out


def _along(area, p) -> float:
    """Direction of the nearest edge of an area."""
    best, turn = math.inf, 0.0
    for poly in _polys(area):
        c = shapely.get_coordinates(poly.exterior)
        for a, b in zip(c[:-1], c[1:], strict=True):
            d = shapely.distance(shapely.Point(p), shapely.LineString([a, b]))
            if d < best and np.hypot(*(b - a)) > 2:
                best, turn = float(d), math.atan2(b[1] - a[1], b[0] - a[0])
    return turn


def on_ways(fence: list[np.ndarray], g: Ground) -> float:
    """Metres of fence on an open carriageway, tram track or footpath (there must be none)."""
    total = 0.0
    for f in fence:
        line = shapely.LineString(np.asarray(f)[:, [0, 2]])
        for tree, by in ((g.t_road, g.road_half), (g.t_path, g.path_half), (g.t_tram, TRACK_M / 2)):
            for i in tree.query(line, predicate="dwithin", distance=float(np.max(by, initial=0.0))):
                way = shapely.buffer(tree.geometries[i], by[i] if np.ndim(by) else by, cap_style="flat")
                total += shapely.intersection(line, way).length
    return total


def plan(site, shells: list[tuple], n_cranes: int, g: Ground, gone: set[int], seed: int) -> dict:
    """The site as it is drawn. `shells`: (outline, height) of the new houses."""
    pieces = lots(site, g, gone, [s for s, _ in shells])
    trees = g.t_tree.query(shapely.union_all(pieces), predicate="dwithin", distance=TREE_M) if pieces else []
    free = shapely.union_all(pieces)
    taken = [shapely.buffer(s, 1.5) for s, _ in shells] + [shapely.buffer(g.trees[i], TREE_M) for i in trees]
    free = shapely.difference(free, shapely.union_all(taken)) if taken else free
    masts = cranes(n_cranes, free, shells, g)
    room = shapely.difference(free, shapely.union_all([shapely.Point(m[0], m[2]).buffer(3.5) for m in masts]))
    return {"pieces": pieces, "fence": [f for p in pieces for f in fences(p, g, gone)], "cranes": masts} | {
        "stock": stock(room, g, seed)
    }
