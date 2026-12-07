"""Pavements at their street's level.

A footway mapped beside a street or a tram track is its pavement, at the street's level. Its own DEM
profile is not: drawn along the edge of an embankment wall it samples the quay below at one point and
the street at the next. Under the Metronom the pavement by the trams at the Čechův most bridgehead ran
192 → 199 → 193 m within 20 m, and the terrain graded to it rose in pale spikes between the quay and
the tracks (user 2026-12-07). So each path sample that lies beside a graded street or track running
the same way takes that line's graded height, and the path's own profile is kept elsewhere.
"""

from __future__ import annotations

import numpy as np
import shapely

from . import grading

GAP_M = 3.0  # a pavement's centre this far beyond the street's edge still belongs to it
PARALLEL_COS = 0.8  # ...when it runs within ~37° of the street's direction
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
    order = np.lexsort((e, vi))
    first = np.r_[True, vi[order][1:] != vi[order][:-1]]
    v, line = vi[order][first], li[order][first]
    if not len(v):
        return 0
    at = shapely.line_locate_point(P.geoms[line], pts[v])
    road_dir = _dirs(P.geoms[line], at)
    path_dir = _dirs(paths.geoms[line_of[v]], along[v])
    par = np.abs((road_dir * path_dir).sum(axis=1)) >= PARALLEL_COS
    street = grading.profile_height(P, line, at)
    near = par & (np.abs(street - paths.h[v]) <= MAX_DIFF_M)
    paths.h[v[near]] = street[near]
    return int(near.sum())
