"""Shrubs and hedges where the surface model shows growth of a shrub's height.

One shrub per spot of a loosened grid whose height lies between LOW_M and HIGH_M, clear of houses, paving and
paths. Taller growth is trees (07_landuse). What kind of shrub it is nobody knows: that is generated.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..boundaries import area_polygon
from ..context import Context
from ..fetch import surface
from ..fetch.common import ensure
from ..pack.frame import scene_to_krovak
from .fences import rnd

LOW_M, HIGH_M = 0.9, 3.6
STEP_M = 2.2
CROWN_M = 4.3  # growth higher than this within CROWN_CELLS: the edge of a tree's crown, no shrub
CROWN_CELLS = 2
WALL_M = 1.4  # the model smears a house's edge this far
FENCE_M = 0.35


def highest_near(h: np.ndarray, r: int) -> np.ndarray:
    """The greatest value within r cells of each cell (a square window)."""
    out = h
    for axis in (0, 1):
        pad = [(r, r) if a == axis else (0, 0) for a in (0, 1)]
        wide = np.pad(out, pad, mode="edge")
        out = np.lib.stride_tricks.sliding_window_view(wide, 2 * r + 1, axis=axis).max(axis=-1)
    return out


def low_growth(ctx: Context, x: np.ndarray, z: np.ndarray) -> np.ndarray:
    """Height of what stands at scene points, metres above the ground; NaN beside a tall crown."""
    e, n = scene_to_krovak(x, z)
    out = np.full(len(e), np.nan)
    size = surface.CHUNK_M
    west, south = np.floor(e / size).astype(int) * size, np.floor(n / size).astype(int) * size
    for w, s in surface.chunks(area_polygon(ctx)):
        at = np.flatnonzero((west == w) & (south == s))
        if not len(at):
            continue
        h = surface.load(ensure(ctx, "surface", surface.remote(w, s), transport=surface.transport))
        h = np.where(highest_near(h, CROWN_CELLS) > CROWN_M, np.nan, h)
        i = np.clip(((s + size - n[at]) / surface.CELL_M).astype(int), 0, h.shape[0] - 1)
        j = np.clip(((e[at] - w) / surface.CELL_M).astype(int), 0, h.shape[1] - 1)
        out[at] = h[i, j]
    return out


def spots(ground: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Points of a grid of STEP_M, each moved a little, that lie on any of `ground`; and on which."""
    xs, of = [], []
    for k, (x0, z0, x1, z1) in enumerate(shapely.bounds(ground)):
        i, j = np.meshgrid(
            np.arange(np.floor(x0 / STEP_M), x1 / STEP_M), np.arange(np.floor(z0 / STEP_M), z1 / STEP_M)
        )
        i, j = i.ravel(), j.ravel()
        ident = (i * 100_003 + j).astype(np.int64)
        p = np.column_stack([(i + 0.8 * rnd(ident, 31)) * STEP_M, (j + 0.8 * rnd(ident, 32)) * STEP_M])
        shapely.prepare(ground[k])
        p = p[shapely.contains_xy(ground[k], p[:, 0], p[:, 1])]
        xs.append(p)
        of.append(np.full(len(p), k))
    return np.concatenate(xs), np.concatenate(of)


def clear(p: np.ndarray, blockers: np.ndarray, distance: float) -> np.ndarray:
    """Which points have nothing of `blockers` within a distance."""
    ok = np.ones(len(p), bool)
    if len(blockers) and len(p):
        ok[shapely.STRtree(blockers).query(shapely.points(p), predicate="dwithin", distance=distance)[0]] = (
            False
        )
    return ok


def real(ctx: Context, ground: np.ndarray, houses: np.ndarray, blockers: np.ndarray,
         fences: np.ndarray) -> np.ndarray:  # fmt: skip
    """x, z, height, row of `ground` of every shrub the surface model shows."""
    p, of = spots(ground)
    h = low_growth(ctx, p[:, 0], p[:, 1])
    ok = (h >= LOW_M) & (h <= HIGH_M)
    p, of, h = p[ok], of[ok], h[ok]
    ok = clear(p, houses, WALL_M) & clear(p, blockers, 0.2) & clear(p, fences, FENCE_M)
    return np.column_stack([p[ok], h[ok], of[ok]])


BELT_ROWS = (1.1, 2.5)  # metres behind the fence
BELT_STEP_M = 1.7
EVERGREEN = tuple(k for k in range(100) if (k / 100 + 0.005) * 3.7 % 1 >= 0.75)  # as shrub-look.ts reads it


def belt(lines: np.ndarray, ground, blockers: np.ndarray, high: tuple[float, float]) -> list[tuple]:
    """Dense evergreens behind the street fence of a known garden: x, z, height, own number (generated)."""
    out = []
    shapely.prepare(ground)
    for line in lines:
        n = int(line.length / BELT_STEP_M)
        for row, off in enumerate(BELT_ROWS):
            at = (np.arange(n) + 0.5 * (row + 1)) * BELT_STEP_M
            a, b = (
                shapely.get_coordinates(shapely.line_interpolate_point(line, at + d)) for d in (-0.1, 0.1)
            )
            u = (b - a) / np.maximum(np.hypot(*(b - a).T), 1e-6)[:, None]
            for side in (-1, 1):
                p = (a + b) / 2 + side * off * np.column_stack([-u[:, 1], u[:, 0]])
                p = p[shapely.contains_xy(ground, p[:, 0], p[:, 1])]
                p = p[clear(p, lines, off - 0.2) & clear(p, blockers, 0.3)]
                r = rnd((p * 10).astype(np.int64) @ np.array([1_000_003, 1]), 33)
                for (x, z), v in zip(p, r, strict=True):
                    h = high[0] + (high[1] - high[0]) * v
                    out.append((x, z, h, EVERGREEN[int(v * 997) % len(EVERGREEN)]))
    return out
