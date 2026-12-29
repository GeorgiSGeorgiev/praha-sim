"""Pavements at their street's level.

A footway mapped beside a street or a tram track is its pavement, at the street's level. Its own DEM
profile is not: drawn along the edge of an embankment wall it samples the quay below at one point and
the street at the next. Under the Metronom the pavement by the trams at the Čechův most bridgehead ran
192 → 199 → 193 m within 20 m, and the terrain graded to it rose in pale spikes between the quay and
the tracks (user 2026-12-07). So each path sample that lies beside a graded street or track running
the same way takes that line's graded height, and the path's own profile is kept elsewhere. A pavement
between a street and a yard 2.5 m over it follows one of them (it hopped from sample to sample between the
two: a crumpled pavement at -1455, -2238, user 2026-12-29).
"""

from __future__ import annotations

import numpy as np
import shapely

from . import grading

GAP_M = 3.0  # a pavement's centre this far beyond the street's edge still belongs to it
PARALLEL_COS = 0.8  # ...when it runs within ~37° of the street's direction
HOP = 20.0  # a metre up or down from one sample to the next is worth this many metres of nearness
MAX_DIFF_M = 8.0  # a larger gap is a path on another level that happens to run alongside


def _dirs(geoms: np.ndarray, along: np.ndarray) -> np.ndarray:
    length = shapely.length(geoms)
    a = shapely.line_interpolate_point(geoms, np.minimum(along + 1.0, length))
    b = shapely.line_interpolate_point(geoms, np.maximum(along - 1.0, 0.0))
    d = np.column_stack([shapely.get_x(a) - shapely.get_x(b), shapely.get_y(a) - shapely.get_y(b)])
    return d / np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]


def follow_streets(paths: grading.Profiles, P: grading.Profiles) -> int:
    """Set path samples beside a parallel graded street or track to its height (in place on
    paths.h); returns the samples changed."""
    if paths is None or not len(paths) or P is None or not len(P):
        return 0
    line_of = np.repeat(np.arange(len(paths)), paths.count)
    k = np.arange(paths.count.sum()) - paths.start[line_of]
    along = np.minimum(k * grading.STEP_M, paths.length[line_of])
    pts = shapely.line_interpolate_point(paths.geoms[line_of], along)
    reach = float(P.half.max()) + GAP_M
    vi, li = P.tree.query(pts, predicate="dwithin", distance=reach)
    if not len(vi):
        return 0
    e = shapely.distance(pts[vi], P.geoms[li]) - P.half[li]
    ok = e <= GAP_M
    vi, li, e = vi[ok], li[ok], e[ok]
    at = shapely.line_locate_point(P.geoms[li], pts[vi])
    par = np.abs((_dirs(P.geoms[li], at) * _dirs(paths.geoms[line_of[vi]], along[vi])).sum(axis=1))
    street = grading.profile_height(P, li, at)
    ok = (par >= PARALLEL_COS) & (np.abs(street - paths.h[vi]) <= MAX_DIFF_M)
    vi, e, street = vi[ok], e[ok], street[ok]
    if not len(vi):
        return 0
    pick = _one_level(vi, line_of[vi], e, street)
    paths.h[vi[pick]] = street[pick]
    return len(pick)


def _one_level(at: np.ndarray, path: np.ndarray, e: np.ndarray, level: np.ndarray) -> np.ndarray:
    """Of the streets beside each sample (`at`, sorted by path) the one to follow, as indices: the nearest,
    but without hopping between two at different levels along one path (cheapest way through the samples)."""
    order = np.lexsort((e, at))
    at, path, e, level = at[order], path[order], e[order], level[order]
    first = np.flatnonzero(np.r_[True, at[1:] != at[:-1]])
    last = np.r_[first[1:], len(at)]
    cost = np.maximum(e, -1.0).copy()
    back = np.full(len(at), -1)
    for k in range(1, len(first)):
        a0, a1, b0, b1 = first[k - 1], last[k - 1], first[k], last[k]
        if path[a0] != path[b0]:
            continue
        hop = cost[a0:a1][None, :] + HOP * np.abs(level[b0:b1][:, None] - level[a0:a1][None, :])
        j = hop.argmin(axis=1)
        cost[b0:b1] += hop[np.arange(b1 - b0), j]
        back[b0:b1] = a0 + j
    out = []
    k = len(first) - 1
    while k >= 0:
        q = int(first[k] + cost[first[k] : last[k]].argmin())
        while True:
            out.append(q)
            k -= 1
            if back[q] < 0:
                break
            q = int(back[q])
    return order[np.array(out, dtype=int)]
