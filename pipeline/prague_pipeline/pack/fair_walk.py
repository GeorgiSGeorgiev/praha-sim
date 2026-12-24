"""Where people can walk at a market (fairs.json `walk`): a grid of the ground round its stalls and tables
that is free of houses, stalls, trees, carriageways, tracks, walls, water and
monuments. Small islands are left out."""

from __future__ import annotations

import numpy as np
import shapely

CELL_M = 0.5
REACH_M = 8.0  # round the stalls, tables and places to stand
HOUSE_M, ROAD_M, TRAM_M, TREE_M, WATER_M, WALL_M = 0.6, 0.4, 1.7, 0.6, 1.5, 0.3
MONUMENT_M = 6.5
LEAST_M2 = 30.0
LEVEL_M = 3.0
YEAR = 366


def _days(f: dict) -> set[int]:
    """Days of the year (about) on which a fair stands."""

    def day(md: str) -> int:
        return (int(md[:2]) - 1) * 31 + int(md[3:])

    if "easter" in f:
        return set(range(day("03-10"), day("05-10")))
    if "near" in f:
        d = day(f["near"])
        return set(range(d - 5, d + 6))
    if "from" not in f:
        return set(range(400))
    a, b = day(f["from"]), day(f["to"])
    return set(range(a, b + 1)) if a <= b else set(range(a, 400)) | set(range(0, b + 1))


def _bodies(g, f: dict) -> list:
    """What a fair puts on the ground."""
    from . import fairs as fs

    out = []
    p = np.array(f.get("stalls", []), dtype=float).reshape(-1, 3)
    if len(p):
        out += list(
            fs._boxes(p[:, :2], p[:, 2], fs.STALL_W + 0.4, fs.STALL_D / 2 + 0.15, fs.STALL_D / 2 + 0.3)
        )
    t = np.array(f.get("tables", []), dtype=float).reshape(-1, 3)
    if len(t):
        out += list(fs._boxes(t[:, :2], t[:, 2] + np.pi / 2, 2.2, 1.0, 1.0))
    if f.get("tree"):
        x, z, h = f["tree"]
        out.append(shapely.Point(x, z).buffer(max(0.24 * h, 0.8)))
    out += [shapely.Point(x, z).buffer(5.0) for x, z, _ in f.get("stage", [])]
    out += [shapely.Point(x, z).buffer(13.0) for x, z, _ in f.get("tops", [])]
    return out


def grid(g, f: dict, others: list[dict]) -> list[int] | None:
    """[x0, z0 (dm), columns, rows, then runs of blocked, free, blocked … cells row by row]."""
    at = [
        np.array(f.get(k, []), dtype=float).reshape(-1, n)[:, :2] for k, n in (("stalls", 3), ("tables", 3))
    ]
    at.append(np.array(f.get("stand", []), dtype=float).reshape(-1, 2))
    p = np.concatenate(at)
    if not len(p):
        return None
    reach = shapely.union_all(shapely.buffer(shapely.points(p), REACH_M))
    days = _days(f)
    cut = _bodies(g, f)
    own = shapely.union_all(cut)
    for o in others:
        if o is not f and np.hypot(o["x"] - f["x"], o["z"] - f["z"]) < 400 and days & _days(o):
            # (two on the same ground are never held together: web core/fairs.ts settle)
            theirs = _bodies(g, o)
            if not shapely.union_all(theirs).intersects(own):
                cut += theirs
    for tree, by in (
        (g.t_house, HOUSE_M),
        (g.t_road, g.road_half + ROAD_M),
        (g.t_tram, TRAM_M),
        (g.t_tree, TREE_M),
        (g.t_water, WATER_M),
    ):
        i = tree.query(reach, predicate="dwithin", distance=float(np.max(by)))
        if len(i):
            cut += list(shapely.buffer(tree.geometries[i], by[i] if np.ndim(by) else by))
    cut += [shapely.Point(m).buffer(MONUMENT_M) for m in g.monuments]
    # (a gap narrower than two cells is no way through)
    k = np.hypot(g.solids[:, 0] - f["x"], g.solids[:, 1] - f["z"]) < 700
    for x0, z0, x1, z1, r, _, ground in g.solids[k]:
        if ground == 1:
            cut.append(shapely.LineString([(x0, z0), (x1, z1)]).buffer(r + WALL_M))
    free = shapely.buffer(shapely.difference(reach, shapely.union_all(cut)), -0.25)
    parts = shapely.get_parts(free)
    free = shapely.union_all(parts[shapely.area(parts) >= LEAST_M2])
    if free.is_empty:
        return None
    shapely.prepare(free)
    x0, z0, x1, z1 = free.bounds
    x0, z0 = np.floor(x0), np.floor(z0)
    nx, nz = int((x1 - x0) / CELL_M) + 1, int((z1 - z0) / CELL_M) + 1
    a, b = np.meshgrid(x0 + (np.arange(nx) + 0.5) * CELL_M, z0 + (np.arange(nz) + 0.5) * CELL_M)
    ok = shapely.contains_xy(free, a, b)
    ok &= np.abs(g.level(a.ravel(), b.ravel()).reshape(ok.shape) - g.level(f["x"], f["z"])[0]) < LEVEL_M
    if not ok.any():
        return None
    flat = ok.ravel().astype(np.int8)
    ends = np.flatnonzero(np.diff(flat)) + 1
    runs = np.diff(np.concatenate([[0], ends, [len(flat)]]))
    if flat[0]:
        runs = np.concatenate([[0], runs])
    return [int(x0 * 10), int(z0 * 10), nx, nz, *(int(r) for r in runs)]


def cells(walk: list[int]) -> np.ndarray:
    """The grid again, as rows of booleans (checks)."""
    _, _, nx, nz, *runs = walk
    return np.repeat(np.arange(len(runs)) % 2 == 1, runs).reshape(nz, nx)
