"""Lone peaks and pits of the terrain mesh among close terraces (terrain_tiles.tile_terrain).

Where garden walls stand nearer to each other than the mesh is wide (the palace gardens under the Castle),
single vertices took the level of the terrace beyond a wall and stood up as green tents along it
(user 2026-12-23: "messy"). Within reach of two or more terrain steps a vertex may not rise above, or lie
below, all but one of its eight neighbours by more than PEAK_M: a terrace is a surface, never a point.
"""

from __future__ import annotations

import numpy as np
import shapely

NEAR_M = 8.0
PEAK_M = 0.9
ROUNDS = 3


WAY_M = 5.0  # a grid cell beside a street or track: its bank and the end of its bridge stay as graded


def crowded(tree: shapely.STRtree | None, x: np.ndarray, z: np.ndarray, ways=None) -> np.ndarray:
    """Points with at least two terrain steps within NEAR_M and no graded street or track (`ways`,
    grading.Profiles) beside them: a track's bank between two walls is a ridge, not a spike."""
    out = np.zeros(len(x), dtype=np.int64)
    if tree is not None and len(x):
        i, _ = tree.query(shapely.points(x, z), predicate="dwithin", distance=NEAR_M)
        np.add.at(out, i, 1)
    many = out >= 2
    if ways is not None and len(ways) and many.any():
        k = np.flatnonzero(many)
        i, li = ways.tree.query(
            shapely.points(x[k], z[k]), predicate="dwithin", distance=float(ways.half.max()) + WAY_M
        )
        near = shapely.distance(shapely.points(x[k[i]], z[k[i]]), ways.geoms[li]) <= ways.half[li] + WAY_M
        many[k[i[near]]] = False
    return many


def level(h: np.ndarray, side: int, where: np.ndarray) -> int:
    """Flattens the peaks and pits of the grid `h` (side x side, row-major, in place) at `where`."""
    g = h.reshape(side, side)
    w = where.reshape(side, side)[1:-1, 1:-1]
    moved = np.zeros_like(w)
    if not w.any():
        return 0
    for _ in range(ROUNDS):
        ring = np.stack(
            [
                g[1 + dj : side - 1 + dj, 1 + di : side - 1 + di]
                for dj in (-1, 0, 1)
                for di in (-1, 0, 1)
                if di or dj
            ]
        )
        ring.sort(axis=0)
        mid = g[1:-1, 1:-1]
        new = np.where(mid > ring[-2] + PEAK_M, ring[-2], np.where(mid < ring[1] - PEAK_M, ring[1], mid))
        hit = w & (new != mid)
        if not hit.any():
            break
        g[1:-1, 1:-1] = np.where(hit, new, mid)
        moved |= hit
    return int(moved.sum())
