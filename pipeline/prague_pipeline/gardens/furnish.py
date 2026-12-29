"""Runs the furnishing of every garden, in a few processes side by side (things.furnish: some 10 ms each)."""

from __future__ import annotations

import os
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import shapely

from . import fences as fe
from . import plots as pl
from . import things as th

HOUSE_GAP_M = 0.45
TREE_M = 0.7  # round a trunk
WORKERS = 3
KNOWN = 3
FEW = 200  # gardens: not worth other processes


def around(grounds: np.ndarray, blockers: np.ndarray) -> np.ndarray:
    """For each ground, the union of what of `blockers` touches it."""
    out = np.full(len(grounds), shapely.Polygon(), dtype=object)
    gi, bi = shapely.STRtree(blockers).query(grounds, predicate="intersects")
    order = np.argsort(gi, kind="stable")
    gi, bi = gi[order], bi[order]
    for rows in np.split(np.arange(len(gi)), np.flatnonzero(np.diff(gi)) + 1):
        if len(rows):
            out[gi[rows[0]]] = shapely.union_all(blockers[bi[rows]])
    return out


def ways_in(runs: fe.Runs, n: int) -> tuple[list, list]:
    """Street front and gate (the middle of the wicket, else of the car gate) of each property."""
    lines: list[list] = [[] for _ in range(n)]
    gate: list = [None] * n
    for line, style, f in zip(runs.line, runs.style, runs.front, strict=True):
        if f < 0:
            continue
        lines[f].append(line)
        if style & fe.WICKET or (style & fe.GATE and gate[f] is None):
            c = shapely.get_coordinates(shapely.line_interpolate_point(line, 0.5, normalized=True))[0]
            gate[f] = (float(c[0]), float(c[1]))
    return [shapely.union_all(k) if k else None for k in lines], gate


def _some(rows: list[tuple]) -> list[th.Placed]:
    return [th.furnish(*r) for r in rows]


def furnish(p: pl.Properties, houses: np.ndarray, blockers: np.ndarray, runs: fe.Runs,
            slope: np.ndarray, known: np.ndarray) -> list[tuple[int, th.Placed]]:  # fmt: skip
    """`known`: real shrubs on each property; from KNOWN on none are made up."""
    which = np.flatnonzero(np.isin(p.kind, list(th.SHARE)))
    taken = around(p.ground[which], blockers)
    front, gate = ways_in(runs, len(p.ground))
    rows = [
        (int(p.ident[k]), int(p.kind[k]), p.ground[k], houses[p.house[k]], taken[i], front[k], gate[k],
         float(slope[k]), bool(known[k] < KNOWN))
        for i, k in enumerate(which)
    ]  # fmt: skip
    if len(rows) < FEW:
        done = _some(rows)
    else:
        parts = [rows[i : i + FEW] for i in range(0, len(rows), FEW)]
        with ProcessPoolExecutor(min(WORKERS, os.cpu_count() or 1)) as pool:
            done = [g for part in pool.map(_some, parts) for g in part]
    return list(zip(which.tolist(), done, strict=True))
