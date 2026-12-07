"""Retaining walls at a road's or track's edge where the hill rises straight from it (user 2026-12-07).

Nábřeží Edvarda Beneše runs under the Letná slope behind a retaining wall 4-6 m high for some 600 m,
but no line runs along the wall's top (the slope above is wooded) and OSM maps no wall there, so
neither the line pairs nor the mapped walls of pack/steps.py found it: the road ran up a smooth green
bank. The DEM shows the wall plainly: beside the road edge the ground rises 3-4 m within 4 m (DMR 5G
smooths a vertical wall over a cell or two), steeper than any bank (a 1:1.5 bank rises 2.7 m in 4 m).

Every graded road (class <= EDGE_MAX_ROAD_CLASS) and track is probed on both sides at each profile
sample: the DEM every metre from its edge out to EDGE_REACH_M. Where a window of EDGE_RUN_M starting
within EDGE_FOOT_M of the edge rises at least EDGE_RISE_M (or, with no rise near the edge, one starting
within EDGE_FAR_FOOT_M rises EDGE_FAR_RISE_M: a sheer wall behind a verge), and its foot is near the
line's level, a wall stands at the foot: bottom = the line's profile, top = the DEM where the steep rise
ends (capped at EDGE_MAX_M above the bottom). Only rises: a drop beside a line is a quay or an
embankment that the line pairs and the mapped walls already handle. Points inside another line's band (a
sidewalk, the other carriageway) or within DEDUPE_M of a step already found are dropped; the rest form
runs per line and side, like the line pairs.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..terrain import Grid
from .grading import STEP_M, Profiles, sample_dem

# motorway ... service: the service way at the foot of the 19 m wall east of the main station's
# track field had a 125 m gap of bare cliff (user 2026-12-07); footways on slopes: no
EDGE_MAX_ROAD_CLASS = 9
EDGE_REACH_M = 16  # probe this far beyond the edge (whole metres)
EDGE_FOOT_M = 4  # the rise starts within this of the edge (a pavement, a verge)
EDGE_RUN_M = 4  # ... and climbs EDGE_RISE_M within this run
EDGE_RISE_M = 3.0  # (a 1:1.5 bank climbs 2.7 m in 4 m, the Letná wall 3.2-4.1 m in the DEM)
EDGE_RISE_ON_M = 2.0  # a wall found goes on through samples rising this much (one weak DEM sample is no gap)
EDGE_FOOT_TOL_M = 1.5  # the foot of the rise lies at most this above the line's level
EDGE_TOP_GRADE = 0.75  # the wall's top: where the DEM climbs slower than this per metre (the Letná
# slope above the wall climbs 0.6-0.7: a gentler top grade ran the wall 12 m up the hill)
EDGE_FAR_FOOT_M = 12  # a sheer wall (EDGE_FAR_RISE_M in one run) may start this far out (a yard road,
EDGE_FAR_RISE_M = 6.0  # a verge: the main station's east wall stands 10-11 m off the service way)
FOOT_BACK_M = 0.3  # ...walking back down while the DEM still falls this much per metre
EDGE_MAX_M = 20.0  # higher is the hillside behind the wall (the main station's east wall: 18 m)
BAND_CLEAR_M = 0.45
DEDUPE_M = 8.0
RUN_BREAK = 4
MIN_LEN_M = 12.0


def find(levels: Profiles, dem: Grid, near: list, paths: Profiles | None = None, cls=None) -> list:
    """Steps (pack/steps.Step) at line edges under a sheer rise of the DEM; `near`: steps found
    already; `cls`: road class per line of `levels` (tracks: any value; None: all lines)."""
    from .steps import Step, _dedupe, _orient

    L = levels
    if not len(L):
        return []
    sel = np.ones(len(L), dtype=bool)
    if cls is not None:
        rail = L.rail if L.rail is not None else np.zeros(len(L), dtype=bool)
        sel = rail | (np.asarray(cls) <= EDGE_MAX_ROAD_CLASS)
    line_of = np.repeat(np.arange(len(L)), L.count)
    k = np.arange(int(L.count.sum())) - L.start[line_of]
    keep = sel[line_of]
    line_of, k = line_of[keep], k[keep]
    if not len(k):
        return []
    along = np.minimum(k * STEP_M, L.length[line_of])
    h = L.h[L.start[line_of] + k]
    pts = shapely.line_interpolate_point(L.geoms[line_of], along)
    px, pz = shapely.get_x(pts), shapely.get_y(pts)
    p1 = shapely.line_interpolate_point(L.geoms[line_of], np.minimum(along + 1.0, L.length[line_of]))
    p0 = shapely.line_interpolate_point(L.geoms[line_of], np.maximum(along - 1.0, 0.0))
    dx, dz = shapely.get_x(p1) - shapely.get_x(p0), shapely.get_y(p1) - shapely.get_y(p0)
    dl = np.hypot(dx, dz)
    dl[dl == 0] = 1.0
    nx, nz = -dz / dl, dx / dl  # left of travel
    s_m = np.arange(EDGE_REACH_M + 1, dtype=float)
    W = EDGE_RUN_M
    trees = [L.tree] + ([paths.tree] if paths is not None and len(paths) else [])
    bands = [L] + ([paths] if paths is not None and len(paths) else [])
    taken = shapely.STRtree([shapely.LineString(s.xz) for s in near]) if near else None
    out = []
    for side in (1.0, -1.0):
        ox, oz = nx * side, nz * side
        off0 = L.half[line_of]
        qx = (px + ox * off0)[:, None] + ox[:, None] * s_m
        qz = (pz + oz * off0)[:, None] + oz[:, None] * s_m
        D = sample_dem(dem, qx.ravel(), qz.ravel()).reshape(qx.shape)
        rise = D[:, W : EDGE_FAR_FOOT_M + W + 1] - D[:, : EDGE_FAR_FOOT_M + 1]
        rise = np.where(np.isfinite(rise), rise, -np.inf)
        ok = np.isfinite(rise).any(axis=1)
        # the steepest window near the edge; one further out only for a sheer wall none near matches
        j_near = np.argmax(rise[:, : EDGE_FOOT_M + 1], axis=1)
        j_far = np.argmax(rise, axis=1)
        r_near = rise[np.arange(len(D)), j_near]
        r_far = rise[np.arange(len(D)), j_far]
        use_far = (r_near < EDGE_RISE_ON_M) & (r_far >= EDGE_FAR_RISE_M)
        j = np.where(use_far, j_far, j_near)
        r = np.where(ok, np.where(use_far, r_far, r_near), 0.0)
        # a far wall's steepest run starts part way up (the DEM smooths a wall over a cell or two):
        # its foot is where the rise begins
        rows = np.arange(len(D))
        for _ in range(EDGE_FAR_FOOT_M):
            back = use_far & (j > 0)
            back[back] = D[rows[back], j[back]] - D[rows[back], j[back] - 1] >= FOOT_BACK_M
            if not back.any():
                break
            j[back] -= 1
        foot = D[rows, j]
        weak = ok & (r >= EDGE_RISE_ON_M) & (foot - h <= EDGE_FOOT_TOL_M) & np.isfinite(foot)
        strong = weak & (r >= EDGE_RISE_M)
        wall = weak
        # the top: climb on from the end of the window while the DEM stays steep
        top = D[np.arange(len(D)), j + W].copy()
        for i in np.flatnonzero(wall):
            t = j[i] + W
            while t + 2 <= EDGE_REACH_M and D[i, t + 2] - D[i, t] >= 2 * EDGE_TOP_GRADE:
                t += 2
            top[i] = D[i, t]
        top = np.minimum(top, h + EDGE_MAX_M)
        at = off0 + j + 0.5
        sx, sz = px + ox * at, pz + oz * at
        idx = np.flatnonzero(wall & np.isfinite(top) & (top - h >= EDGE_RISE_ON_M))
        if not len(idx):
            continue
        q = shapely.points(sx[idx], sz[idx])
        bad = np.zeros(len(idx), dtype=bool)
        for tree, B in zip(trees, bands, strict=True):
            qi, ql = tree.query(q, predicate="dwithin", distance=float(B.half.max()) + BAND_CLEAR_M)
            own = (B is L) & (ql == line_of[idx][qi])
            inside = (shapely.distance(q[qi], B.geoms[ql]) - B.half[ql] < BAND_CLEAR_M) & ~own
            bad[qi[inside]] = True
        if taken is not None:
            ti, _ = taken.query(q, predicate="dwithin", distance=DEDUPE_M)
            bad[ti] = True
        idx = idx[~bad]
        if not len(idx):
            continue
        lo, ks = line_of[idx], k[idx]
        brk = np.r_[True, (lo[1:] != lo[:-1]) | (ks[1:] - ks[:-1] > RUN_BREAK), True]
        edges = np.flatnonzero(brk)
        for a, b in zip(edges[:-1], edges[1:], strict=True):
            ii = idx[a:b]
            if b - a < 3 or int(strong[ii].sum()) < 3:  # a run needs three sheer samples
                continue
            xz = np.column_stack([sx[ii], sz[ii]])
            if len(xz) >= 5:
                xz[2:-2] = (xz[:-4] + xz[1:-3] + xz[2:-2] + xz[3:-1] + xz[4:]) / 5
            if float(np.hypot(*np.diff(xz, axis=0).T).sum()) < MIN_LEN_M:
                continue
            up = xz + np.column_stack([ox[ii], oz[ii]]) * 3.0
            xz, tp, bt = _orient(xz, top[ii].copy(), h[ii].copy(), up)
            out.append((float(at[ii].mean()), Step(xz, tp, bt, "edge")))
    # the road and the tracks on it all found the wall: the line nearest it keeps it, the others'
    # copies (dark fins standing in the slope beside it) are dropped
    return _dedupe([st for _, st in sorted(out, key=lambda r: r[0])])
