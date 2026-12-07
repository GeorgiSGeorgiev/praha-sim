"""Humps and dips taken out of street and track profiles (user report 2026-12-07).

A graded profile is the DEM median across the line, smoothed over 20 m (tracks 60 m). Where a street
runs along the foot of a slope (the embankment roads under Letná) or beside a lower road, the samples
catch the slope or the cutting and the drawn road rose and fell by a metre or two over a few dozen
metres. Real streets and tracks there run on an even grade. So the profile becomes the taut string
through the band of +-TOL_M around it: the shortest line between the profile's two end heights that
never leaves the band. A rise or dip less than TOL_M high between two level stretches turns into the
straight line from the height at the start of the hilly section to the height at its end; an even
grade is already taut and stays; where the string touches the band's edge the feature is taller than
the band (a real crest, an underpass) and that stretch keeps its profile.
A line's end heights never change, so junctions still meet.
"""

from __future__ import annotations

import numpy as np

TOL_M = 1.0
MEET_M = 0.05


def taut(lo: np.ndarray, hi: np.ndarray, step: float) -> np.ndarray:
    """Shortest path from lo[0] (= hi[0]) to lo[-1] (= hi[-1]) through the band lo <= y <= hi, sampled
    `step` apart (greedy string pulling: from each bend, keep the widest slope window still open)."""
    n = len(lo)
    y = np.empty(n)
    i = 0
    y[0] = lo[0]
    while i < n - 1:
        smin, smax, kmin, kmax = -np.inf, np.inf, i + 1, i + 1
        bend = None
        for k in range(i + 1, n):
            dx = (k - i) * step
            a, b = (lo[k] - y[i]) / dx, (hi[k] - y[i]) / dx
            if a > smax:  # the band rose above the window: bend down at the window's top point
                bend = (kmax, hi[kmax])
                break
            if b < smin:  # the band fell below the window: bend up at its bottom point
                bend = (kmin, lo[kmin])
                break
            if a > smin:
                smin, kmin = a, k
            if b < smax:
                smax, kmax = b, k
        if bend is None:  # the end is reachable: aim at it
            s = (lo[n - 1] - y[i]) / ((n - 1 - i) * step)
            y[i + 1 :] = y[i] + s * step * np.arange(1, n - i)
            break
        k, yk = bend
        y[i + 1 : k + 1] = y[i] + (yk - y[i]) * np.arange(1, k - i + 1) / (k - i)
        i = k
    return y


def flatten(h: np.ndarray, step: float, tol: float = TOL_M) -> int:
    """Replace the profile `h` (in place) by its taut string within +-tol, ends fixed. Returns 1 when a
    sample moved by more than 0.3 m (a hump or dip was taken out), else 0."""
    if len(h) < 3:
        return 0
    lo, hi = h - tol, h + tol
    lo[0] = hi[0] = h[0]
    lo[-1] = hi[-1] = h[-1]
    y = taut(lo, hi, step)
    # where the string touches the band's edge the feature is taller than the band (a real crest, an
    # underpass): the string would only shave it and lift its shoulders, so that stretch keeps h
    # (out to where the string meets the profile again, both shoulders included)
    d = y - h
    meet = np.abs(d) < MEET_M
    keep = np.zeros(len(d), dtype=bool)
    for k in np.flatnonzero(np.abs(d[1:-1]) >= tol - 1e-3) + 1:
        if keep[k]:
            continue
        a = k
        while a > 0 and not meet[a]:
            a -= 1
        b = k
        while b < len(d) - 1 and not meet[b]:
            b += 1
        keep[a : b + 1] = True
    d[keep] = 0.0
    moved = float(np.abs(d).max())
    h += d
    return int(moved > 0.3)
