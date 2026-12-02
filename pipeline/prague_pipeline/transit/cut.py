"""Cutting trips to the area, projecting stops on shapes, and cutting the shapes."""

from __future__ import annotations

import numpy as np
import pandas as pd


def kept_runs(trip: np.ndarray, inside: np.ndarray) -> list[tuple[int, int]]:
    """Per trip, the row range [lo, hi) of its longest run of consecutive `inside` stops plus one stop on
    each side when it exists. `trip` is sorted; trips without an inside stop are skipped. Ties: first run."""
    n = len(trip)
    if not n:
        return []
    brk = np.concatenate([[True], (trip[1:] != trip[:-1]) | (inside[1:] != inside[:-1])])
    starts = np.flatnonzero(brk)
    ends = np.concatenate([starts[1:], [n]])
    sel = inside[starts]
    runs = pd.DataFrame({"trip": trip[starts][sel], "lo": starts[sel], "hi": ends[sel]})
    runs["n"] = runs["hi"] - runs["lo"]
    order = ["trip", "n", "lo"]
    best = runs.sort_values(order, ascending=[True, False, True], kind="stable")
    best = best.drop_duplicates("trip")
    out = []
    for lo, hi in zip(best["lo"].to_numpy(), best["hi"].to_numpy(), strict=True):
        t = trip[lo]
        if lo > 0 and trip[lo - 1] == t:
            lo -= 1
        if hi < n and trip[hi] == t:
            hi += 1
        out.append((int(lo), int(hi)))
    out.sort()
    return out


def shape_unit(length_m: float, dist_max: float) -> float | None:
    """Metres per unit of a shape's shape_dist_traveled, found by comparing it with the geometry (m or km)."""
    if not dist_max or dist_max <= 0 or not np.isfinite(dist_max):
        return None
    ratio = length_m / dist_max
    for unit in (1.0, 1000.0):
        if 0.9 < ratio / unit < 1.1:
            return unit
    return None


def cumulative(coords: np.ndarray) -> np.ndarray:
    seg = np.hypot(*np.diff(coords, axis=0).T)
    return np.concatenate([[0.0], np.cumsum(seg)])


def project_monotone(
    coords: np.ndarray, pts: np.ndarray, hints: np.ndarray | None, window: float = 300.0
) -> tuple[np.ndarray, np.ndarray]:
    """Project each point on the polyline: (distance along it in metres, non-decreasing; distance to it).

    With `hints` (the stop's shape_dist_traveled in metres, NaN where unknown) the search is limited to
    +-window around the hint, so a loop or an out-and-back shape does not snap to the wrong pass; without a
    hint the search starts where the previous stop ended."""
    cum = cumulative(coords)
    a, d = coords[:-1], np.diff(coords, axis=0)
    seg = np.maximum((d**2).sum(axis=1), 1e-9)
    slen = np.sqrt(seg)
    pos = np.empty(len(pts))
    off = np.empty(len(pts))
    prev = 0.0
    for i, p in enumerate(pts):
        t = np.clip(((p - a) * d).sum(axis=1) / seg, 0.0, 1.0)
        proj = a + t[:, None] * d
        d2 = ((p - proj) ** 2).sum(axis=1)
        along = cum[:-1] + t * slen
        h = hints[i] if hints is not None else np.nan
        ok = np.abs(along - h) <= window if np.isfinite(h) else along >= prev - 1.0
        if not ok.any():
            ok = np.ones(len(d2), dtype=bool)
        j = int(np.argmin(np.where(ok, d2, np.inf)))
        pos[i], off[i] = along[j], np.sqrt(d2[j])
        prev = max(prev, pos[i])
    return np.maximum.accumulate(pos), off


def cut_polyline(coords: np.ndarray, s0: float, s1: float) -> np.ndarray:
    """The part of the polyline between distances s0 < s1 (metres along it)."""
    cum = cumulative(coords)
    inner = (cum > s0) & (cum < s1)
    ends = [np.array([np.interp(s, cum, coords[:, k]) for k in (0, 1)]) for s in (s0, s1)]
    return np.vstack([ends[0], coords[inner], ends[1]])
