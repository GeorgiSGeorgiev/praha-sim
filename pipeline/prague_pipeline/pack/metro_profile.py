"""A smooth underground profile for metro shapes, instead of a fixed depth under the bumpy surface.

The metro used to sit METRO_FALLBACK_DEPTH_M under the DEM at every vertex, so it climbed every hill and
dropped into every valley. Now, per shape:

1. depth per vertex by line (the OSM subway way it runs along: "Metro A/B/C"), METRO_DEPTH_M;
2. target = ground smoothed over SMOOTH_M of track - depth (also smoothed), never above ground - MIN_COVER_M,
   lowered where needed so it climbs and falls at most MAX_GRADE;
3. vertices on a bridge deck or a surface section (the Nusle bridge) are fixed anchors, and the
   underground track reaches them at no more than MAX_GRADE (y within anchor ± MAX_GRADE x distance).
"""

from __future__ import annotations

import numpy as np

# Estimates: the median platform depth below the surface of each line's stations in and near the pilot
# (cs.wikipedia station articles, cross-checked for Muzeum and Náměstí Míru against metropraha.eu and
# denik.cz): A 28-53 m (median 34), B 35-40 m (39), C 0-21 m (shallow cut-and-cover, about 10).
METRO_DEPTH_M = {"A": 34.0, "B": 39.0, "C": 10.0}
DEFAULT_DEPTH_M = 15.0  # a vertex with no named subway way near it
SMOOTH_M = 400.0
STEP_M = 10.0
MIN_COVER_M = 4.0
MAX_GRADE = 0.04  # Prague metro grades stay under 4 % (an estimate for easing, not a mapped grade)


def line_letter(name: object) -> str | None:
    """'Metro C' -> 'C' (None when the name carries no line letter)."""
    if not isinstance(name, str):
        return None
    tail = name.strip().split()[-1:] or [""]
    return tail[0].upper() if tail[0].upper() in METRO_DEPTH_M else None


def _smooth(s: np.ndarray, v: np.ndarray, window: float) -> np.ndarray:
    """Running mean over `window` metres of arc length (uniform resampling, edges held)."""
    if len(s) < 2 or s[-1] <= 0:
        return v.copy()
    grid = np.arange(0.0, s[-1] + STEP_M, STEP_M)
    g = np.interp(grid, s, v)
    n = max(int(window / STEP_M) | 1, 1)
    pad = np.pad(g, n // 2, mode="edge")
    sm = np.convolve(pad, np.ones(n) / n, mode="valid")
    return np.interp(s, grid, sm[: len(grid)])


def _grade_limited(s: np.ndarray, y: np.ndarray) -> np.ndarray:
    """The highest profile at or below `y` that climbs and falls at most MAX_GRADE (keeps the cover)."""
    out = y.copy()
    ds = np.diff(s) * MAX_GRADE
    for i in range(1, len(out)):
        out[i] = min(out[i], out[i - 1] + ds[i - 1])
    for i in range(len(out) - 2, -1, -1):
        out[i] = min(out[i], out[i + 1] + ds[i])
    return out


def underground(
    xz: np.ndarray, ground: np.ndarray, depth: np.ndarray, anchor: np.ndarray, anchor_y: np.ndarray
) -> np.ndarray:
    """Heights (m) along one shape; `anchor` vertices are fixed at `anchor_y` (decks, surface)."""
    s = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xz, axis=0).T))]) if len(xz) else np.zeros(0)
    ok = np.isfinite(ground)
    if not ok.any():
        return np.where(anchor, anchor_y, np.nan)
    gr = np.interp(s, s[ok], ground[ok])
    y = np.minimum(_smooth(s, gr, SMOOTH_M) - _smooth(s, depth, SMOOTH_M), gr - MIN_COVER_M)
    y = _grade_limited(s, y)
    if anchor.any():
        sa, ya = s[anchor], anchor_y[anchor]
        if len(sa) > 400:  # bound the n x m work; anchors are dense along decks anyway
            pick = np.unique(np.linspace(0, len(sa) - 1, 400).round().astype(int))
            sa, ya = sa[pick], ya[pick]
        d = np.abs(s[:, None] - sa[None, :])
        lo = (ya[None, :] - MAX_GRADE * d).max(axis=1)
        hi = (ya[None, :] + MAX_GRADE * d).min(axis=1)
        y = np.minimum(np.maximum(y, lo), hi)
        y[anchor] = anchor_y[anchor]
    return y
