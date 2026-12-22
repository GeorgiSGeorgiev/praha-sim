"""What the flood barriers keep dry (user 2026-12-22: "the barriers have to stop the flooding").

The mapped lines have gaps where a gate or a sluice closes them (the mouths of the Čertovka behind
Kampa), and some end a few cells short of high ground. A flood fill found every one of them, so at the
discharge the barriers are designed for all the ground behind them stood under water. Now short gaps
between the lines are closed, and the ground the water could only reach across them is behind them: it
stays dry until the water passes the crest.
"""

from __future__ import annotations

import heapq

import numpy as np
import shapely

from .grid import FloodGrid, connected_to_seeds

GAP_CELLS = 3  # gaps up to twice this many cells (30 m) between barrier lines are closed: gates (estimate)
JOIN_M = 30.0  # the end of a line this close to another one is joined to it (a gate, a pillar; estimate)
TIE_M = 260.0  # ... else it is tied into the valley side at most this far away (estimate) ...
TIE_DEPTH_M = 1.8  # ... along ground at most this deep under the design flood
TIE_COST = 3.0  # a metre of depth costs as much as this many more metres of wall per metre
RIVER_CELLS = 4  # water wider than twice this many cells (40 m) is the river itself, never closed


def _spread(a: np.ndarray, r: int) -> np.ndarray:
    """Dilation by a square of r cells each way."""
    out = a.copy()
    for axis in (0, 1):
        src = out.copy()
        for d in range(1, r + 1):
            lo = [slice(None)] * 2
            hi = [slice(None)] * 2
            lo[axis], hi[axis] = slice(d, None), slice(None, -d)
            out[tuple(lo)] |= src[tuple(hi)]
            out[tuple(hi)] |= src[tuple(lo)]
    return out


def _shrink(a: np.ndarray, r: int) -> np.ndarray:
    return ~_spread(~a, r)


def main_river(
    grid: FloodGrid, channel: np.ndarray, walls: np.ndarray | None = None, along: np.ndarray | None = None
) -> np.ndarray:
    """The wide water of `channel` (flat bool), without mill races and other narrow side arms. With
    `walls` and `along` (cells on the river's centreline), only what is joined to the centreline without
    crossing a wall: not a pond, nor the wide mouth of a side arm on the inner side of its gate (one such
    pool let the water in behind the whole line of Kampa)."""
    c = channel.reshape(grid.shape)
    if walls is not None:
        c = c & ~walls.reshape(grid.shape)
    wide = (_spread(_shrink(c, RIVER_CELLS), RIVER_CELLS) & c).reshape(-1)
    if along is None:
        return wide
    seeds = np.zeros(grid.size, dtype=bool)
    seeds[along] = True
    return connected_to_seeds(grid, wide, seeds & wide) & wide


def joints(lines: np.ndarray) -> np.ndarray:
    """Segments from the ends of the barrier lines to the nearest other line within JOIN_M: two lines that
    end a few cells apart, side by side or at a corner, are one line of defence (close_gaps only fills a
    gap both sides of which face each other; the river came in between two such ends by Kampa)."""
    out = []
    for i, g in enumerate(lines):
        others = np.delete(lines, i)
        if g is None or g.is_empty or not len(others):
            continue
        for part in shapely.get_parts(g):
            for e in (0, -1):
                p = shapely.get_point(part, e)
                d = shapely.distance(others, p)
                k = int(np.nanargmin(d))
                if 0.01 < d[k] <= JOIN_M:
                    out.append(shapely.shortest_line(p, others[k]))
    return np.array(out, dtype=object)


def ties(grid: FloodGrid, depth: np.ndarray, river: np.ndarray, lines: np.ndarray) -> np.ndarray:
    """Lines from the free ends of the barriers to the valley side: ground dry at the design flood all the
    way to the edge of the grid. A mapped line may stop at a building or a quay that stands dry like an
    island; the water went round it (Klárov, behind the whole line of Malá Strana). `depth`: water over
    the ground at the design flood (flat, <= 0 dry). The way is the cheapest over shallow water."""
    dry = ~(depth > 0) & ~river
    edge = np.zeros(grid.shape, dtype=bool)
    edge[0], edge[-1], edge[:, 0], edge[:, -1] = True, True, True, True
    side = connected_to_seeds(grid, dry, edge.reshape(-1) & dry) & dry
    out = []
    for i, g in enumerate(lines):
        others = np.delete(lines, i)
        for part in shapely.get_parts(g):
            for e in (0, -1):
                p = shapely.get_point(part, e)
                if len(others) and float(np.nanmin(shapely.distance(others, p))) <= JOIN_M:
                    continue
                start = int(grid.index_of(np.array([p.x]), np.array([p.y]))[0])
                way = _cheapest(grid, start, depth, river, side)
                if way is not None and len(way) > 2:
                    x = grid.x0 + (np.array(way) % grid.nx + 0.5) * grid.cell
                    z = grid.z0 + (np.array(way) // grid.nx + 0.5) * grid.cell
                    pts = np.vstack([[p.x, p.y], np.column_stack([x, z])[1:]])
                    out.append(shapely.simplify(shapely.LineString(pts), grid.cell))
    return np.array(out, dtype=object)


def _cheapest(
    grid: FloodGrid, start: int, depth: np.ndarray, river: np.ndarray, goal: np.ndarray
) -> list[int] | None:
    """Cells of the cheapest way from `start` to a cell of `goal`, or None (Dijkstra, 8 neighbours)."""
    if start < 0:
        return None
    best = {start: 0.0}
    prev: dict[int, int] = {}
    heap = [(0.0, 0.0, start)]
    while heap:
        cost, length, a = heapq.heappop(heap)
        if cost > best[a]:
            continue
        if goal[a]:
            way = [a]
            while way[-1] in prev:
                way.append(prev[way[-1]])
            return way[::-1]
        j, i = divmod(a, grid.nx)
        for dj in (-1, 0, 1):
            for di in (-1, 0, 1):
                if (dj, di) == (0, 0) or not (0 <= j + dj < grid.nz and 0 <= i + di < grid.nx):
                    continue
                b = a + dj * grid.nx + di
                step = grid.cell * float(np.hypot(dj, di))
                deep = max(float(depth[b]), 0.0) if np.isfinite(depth[b]) else 0.0
                if river[b] or deep > TIE_DEPTH_M or length + step > TIE_M:
                    continue
                c = cost + step * (1.0 + TIE_COST * deep)
                if c < best.get(b, np.inf):
                    best[b] = c
                    prev[b] = a
                    heapq.heappush(heap, (c, length + step, b))
    return None


def close_gaps(grid: FloodGrid, walls: np.ndarray, river: np.ndarray) -> np.ndarray:
    """`walls` with the short gaps between and along the lines closed, never across the river."""
    w = walls.reshape(grid.shape)
    closed = _shrink(_spread(w, GAP_CELLS), GAP_CELLS)
    return ((closed & ~river.reshape(grid.shape)) | w).reshape(-1)


def behind(
    grid: FloodGrid, wet: np.ndarray, river: np.ndarray, walls: np.ndarray, max_iter: int = 4000
) -> np.ndarray:
    """Cells of `wet` (the extent without barriers) whose shortest way for the water from the river
    leads across a barrier. The barrier cells themselves count as behind."""
    can = (wet | walls).reshape(grid.shape)
    w = walls.reshape(grid.shape)
    open_ = (river & ~walls).reshape(grid.shape).copy()
    shut = np.zeros(grid.shape, dtype=bool)
    new_o, new_s = open_.copy(), shut.copy()
    for _ in range(max_iter):
        grow_s = np.zeros(grid.shape, dtype=bool)
        grow_o = np.zeros(grid.shape, dtype=bool)
        for src, dst in ((new_o, grow_o), (new_s, grow_s)):
            dst[1:] |= src[:-1]
            dst[:-1] |= src[1:]
            dst[:, 1:] |= src[:, :-1]
            dst[:, :-1] |= src[:, 1:]
        free = can & ~open_ & ~shut
        new_s = free & (grow_s | (grow_o & w))
        new_o = free & grow_o & ~new_s
        if not (new_s.any() or new_o.any()):
            break
        shut |= new_s
        open_ |= new_o
    return shut.reshape(-1)


def crest_q(q: np.ndarray, wse: np.ndarray, label: np.ndarray, i_design: int, freeboard: float) -> np.ndarray:
    """Discharge at which the water surface of a cell passes the crest (the design level + freeboard)."""
    lab = np.maximum(label, 0)
    if i_design + 1 >= len(q):
        return np.full(len(label), np.inf)
    rise = np.maximum(wse[i_design + 1] - wse[i_design], 1e-6)[lab]
    f = freeboard / rise
    return np.where(f <= 1, q[i_design] + f * (q[i_design + 1] - q[i_design]), np.inf)
