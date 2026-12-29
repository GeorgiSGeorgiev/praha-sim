"""Terrain steps found from line pairs and mapped walls, and cut at crossings (pack/steps.py)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from .. import osm
from ..context import Context
from ..terrain import Grid
from . import crossings
from .frame import to_scene
from .grading import STEP_M, Profiles, profile_height, sample_dem
from .step_core import (
    BAND_CLEAR_M,
    BESIDE_SIN,
    CROSS_CLEAR_M,
    CROSS_MAX_RISE_M,
    CROSS_SIDE_M,
    DEDUPE_M,
    GAP_MAX_M,
    GAP_MIN_M,
    MIN_LEN_M,
    NARROW_M,
    PARALLEL_COS,
    PATH_MIN_CLS,
    REACH_M,
    RUN_BREAK,
    RUN_PER_RISE,
    STEP_MAX_M,
    STEP_MIN_M,
    WALK_GAP_MIN_M,
    WALK_STEP_MIN_M,
    WALK_WALL_SHARE,
    WALL_MAX_M,
    WALL_MIN_M,
    WALL_PROBE_M,
    WALL_RUN_M,
    WALL_SHARE,
    YARD_GAP_M,
    YARD_RUN_PER_RISE,
    Step,
    _dedupe,
    _dirs,
    _join,
    _orient,
    _resample,
)


def from_lines(levels: Profiles, dem: Grid | None = None) -> list[Step]:
    """Steps between lines side by side at different levels (`levels`: graded roads and tracks
    merged with footway profiles)."""
    L = levels
    if not len(L):
        return []
    line_of = np.repeat(np.arange(len(L)), L.count)
    k = np.arange(int(L.count.sum())) - L.start[line_of]
    along = np.minimum(k * STEP_M, L.length[line_of])
    pts = shapely.line_interpolate_point(L.geoms[line_of], along)
    ha = L.h
    si, lb = L.tree.query(pts, predicate="dwithin", distance=REACH_M)
    a = line_of[si]
    keep = lb != a
    si, lb, a = si[keep], lb[keep], a[keep]
    if not len(si):
        return []
    sb = shapely.line_locate_point(L.geoms[lb], pts[si])
    pb = shapely.line_interpolate_point(L.geoms[lb], sb)
    ax, az = shapely.get_x(pts[si]), shapely.get_y(pts[si])
    bx, bz = shapely.get_x(pb), shapely.get_y(pb)
    d = np.hypot(bx - ax, bz - az)
    d[d == 0] = 1e-9
    gap = d - L.half[a] - L.half[lb]
    hb = profile_height(L, lb, sb)
    dh = ha[si] - hb
    uax, uaz = _dirs(L.geoms[a], along[si], L.length[a])
    ubx, ubz = _dirs(L.geoms[lb], sb, L.length[lb])
    tx, tz = (bx - ax) / d, (bz - az) / d
    kind = getattr(L, "kind_of", None)
    walk = (kind[a] == 0) != (kind[lb] == 0) if kind is not None else np.zeros(len(a), dtype=bool)
    ok = (
        np.isfinite(dh)
        & (dh >= np.where(walk & (gap < GAP_MIN_M), WALK_STEP_MIN_M, STEP_MIN_M))
        & (gap >= np.where(walk, WALK_GAP_MIN_M, GAP_MIN_M))
        & (gap <= GAP_MAX_M)
        & (np.abs(uax * ubx + uaz * ubz) >= PARALLEL_COS)
        & (np.abs(uax * tz - uaz * tx) >= BESIDE_SIN)
    )
    si, lb, a, gap, hb, dh = si[ok], lb[ok], a[ok], gap[ok], hb[ok], dh[ok]
    ax, az, tx, tz = ax[ok], az[ok], tx[ok], tz[ok]
    # the DEM between the edges: a wall drops most of the way within WALL_RUN_M (lidar shows it), a
    # bank spreads the drop over its whole width; the step stands where the DEM drops fastest
    off0 = L.half[a]
    s_m = np.arange(int(GAP_MAX_M) + 1, dtype=float)
    px = (ax + tx * off0)[:, None] + tx[:, None] * s_m
    pz = (az + tz * off0)[:, None] + tz[:, None] * s_m
    D = sample_dem(dem, px.ravel(), pz.ravel()).reshape(px.shape) if dem is not None else px * np.nan
    D[s_m[None, :] > gap[:, None]] = np.nan
    w = int(WALL_RUN_M)
    drop = D[:, :-w] - D[:, w:]
    has = np.isfinite(drop).any(axis=1)
    best = np.zeros(len(gap), dtype=int)
    best[has] = np.nanargmax(drop[has], axis=1)
    d_run = np.where(has, np.nanmax(np.where(np.isfinite(drop), drop, -np.inf), axis=1), 0.0)
    wall = d_run >= WALL_SHARE * dh
    # a track beside a road or another track at a different level: a rail yard over a street (Husitská
    # by Vítkov, Legerova) stands on a retaining wall even where the 5 m DEM smooths it into a slope
    # (user, 2026-12-04); footways on a hillside stay on their slope
    ko = getattr(L, "kind_of", None)
    if ko is not None:
        track = ((ko[a] == 2) | (ko[lb] == 2)) & (ko[a] > 0) & (ko[lb] > 0)
        # a footway beside a street or track too: its own DEM profile sags towards a drop past it (the
        # pavement by the balustrade east of the Čechův bridgehead sat 4 m under the tram tracks, and a
        # wall under the tracks' edge rode them up and down by 2 m, user 2026-12-07)
        walks = (ko[a] == 0) | (ko[lb] == 0)
    else:
        track = walks = np.zeros(len(gap), dtype=bool)
    yard = track & (gap <= YARD_RUN_PER_RISE * dh) & (gap <= YARD_GAP_M)
    narrow = (gap <= RUN_PER_RISE * dh) & (gap <= NARROW_M)
    # two paths one above the other on a hillside (the Letná slope) are a bank, not a wall: only a
    # sheer drop in the DEM between them makes one (stubs of wall stood in the lawn, user 2026-12-04)
    wall_walks = d_run >= WALK_WALL_SHARE * dh
    touching = walk[ok] & (gap < GAP_MIN_M)  # (no room for a bank)
    keep = np.where(walks, wall_walks | touching, wall | yard | narrow) & (dh <= STEP_MAX_M)
    off = np.where(wall, off0 + best + w / 2, off0 + gap / 2)
    si, lb, a, hb, gap, off = si[keep], lb[keep], a[keep], hb[keep], gap[keep], off[keep]
    ax, az, tx, tz = ax[keep], az[keep], tx[keep], tz[keep]
    qx, qz = ax + tx * off, az + tz * off
    # a step point inside a third line's band (a track between this one and the edge) is not the wall
    q = shapely.points(qx, qz)
    qi, ql = L.tree.query(q, predicate="dwithin", distance=float(L.half.max()) + BAND_CLEAR_M)
    inside = (
        (shapely.distance(q[qi], L.geoms[ql]) - L.half[ql] < BAND_CLEAR_M) & (ql != a[qi]) & (ql != lb[qi])
    )
    if ko is not None:
        # ...but a pavement between a street and the tracks below it takes one side of the wall (the
        # embankment under Čechův most lost its wall to one and the tracks sagged 4 m, user 2026-12-04)
        inside &= (ko[ql] > 0) | ((ko[a[qi]] == 0) & (ko[lb[qi]] == 0))
    bad = np.zeros(len(q), dtype=bool)
    bad[qi[inside]] = True
    keep = ~bad
    si, lb, a, hb, ax, az, qx, qz, gap = (v[keep] for v in (si, lb, a, hb, ax, az, qx, qz, gap))
    runs: list[tuple[float, Step]] = []
    order = np.lexsort((k[si], lb, a))
    si, lb, a, hb, ax, az, qx, qz, gap = (v[order] for v in (si, lb, a, hb, ax, az, qx, qz, gap))
    ks = k[si]
    brk = np.r_[True, (a[1:] != a[:-1]) | (lb[1:] != lb[:-1]) | (ks[1:] - ks[:-1] > RUN_BREAK), True]
    edges = np.flatnonzero(brk)
    for s, e in zip(edges[:-1], edges[1:], strict=True):
        if e - s < 3:
            continue
        xz = np.column_stack([qx[s:e], qz[s:e]])
        if len(xz) >= 5:  # a running mean over five points takes out the zig-zag of the samples
            xz[2:-2] = (xz[:-4] + xz[1:-3] + xz[2:-2] + xz[3:-1] + xz[4:]) / 5
        if float(np.hypot(*np.diff(xz, axis=0).T).sum()) < MIN_LEN_M:
            continue
        up = np.column_stack([ax[s:e], az[s:e]])
        xz, top, bottom = _orient(xz, ha[si[s:e]].copy(), hb[s:e].copy(), up)
        runs.append((float(gap[s:e].mean()), Step(xz, top, bottom, "lines")))
    return _join(_dedupe([st for _, st in sorted(runs, key=lambda r: r[0])]))


def read_osm_walls(ctx: Context, bbox_5514: tuple[float, float, float, float]) -> np.ndarray:
    """OSM `barrier=retaining_wall` lines in the scene frame."""
    df = osm.read(osm.fetch(ctx), "lines", bbox_5514, "barrier = 'retaining_wall'")
    if not len(df):
        return np.zeros(0, dtype=object)
    g = to_scene(df.geometry.to_numpy())
    return g[~shapely.is_empty(g)]


def from_walls(walls: np.ndarray, dem: Grid, near: list[Step]) -> list[Step]:
    """Steps along mapped retaining walls, the DEM off each side as the levels; parts within
    DEDUPE_M of a step from `near` (the line pairs) are left to that one."""
    taken = shapely.STRtree([shapely.LineString(s.xz) for s in near]) if near else None
    out: list[Step] = []
    for g in shapely.get_parts(walls):
        if g.geom_type != "LineString" or g.length < MIN_LEN_M:
            continue
        n = max(int(np.ceil(g.length / STEP_M)), 2)
        s = np.linspace(0.0, g.length, n + 1)
        p = shapely.line_interpolate_point(g, s)
        x, z = shapely.get_x(p), shapely.get_y(p)
        ux, uz = _dirs(np.full(len(s), g, dtype=object), s, np.full(len(s), g.length))
        nx, nz = -uz, ux  # left of travel: (u x n) > 0
        hl = sample_dem(dem, x + nx * WALL_PROBE_M, z + nz * WALL_PROBE_M)
        hr = sample_dem(dem, x - nx * WALL_PROBE_M, z - nz * WALL_PROBE_M)
        rise = np.abs(hl - hr)
        ok = np.isfinite(hl) & np.isfinite(hr) & (rise >= WALL_MIN_M) & (rise <= WALL_MAX_M)
        if taken is not None:
            near_pt = np.zeros(len(p), dtype=bool)
            near_pt[taken.query(p, predicate="dwithin", distance=DEDUPE_M)[0]] = True
            ok &= ~near_pt
        brk = np.flatnonzero(np.diff(np.r_[0, ok.astype(int), 0]))
        for a, b in zip(brk[::2], brk[1::2], strict=True):
            if b - a < 3:
                continue
            xz = np.column_stack([x[a:b], z[a:b]])
            top, bottom = np.maximum(hl[a:b], hr[a:b]), np.minimum(hl[a:b], hr[a:b])
            if float(np.median(hl[a:b] - hr[a:b])) < 0:  # upper side on the right: reverse
                xz, top, bottom = xz[::-1].copy(), top[::-1].copy(), bottom[::-1].copy()
            if float(np.hypot(*np.diff(xz, axis=0).T).sum()) >= MIN_LEN_M:
                out.append(Step(xz, top, bottom, "osm"))
    return out


LINE_BESIDE_M = 4.0  # a line this close beyond a wall's face runs on its top or along its foot
LINE_OFF_M = 2.5  # ... within this of its level (more: another level of ground)


def level_on_lines(steps: list[Step], levels: Profiles) -> int:
    """Walls from the DEM take the level of the graded line or footway running along them (in place):
    a line nearer the top's level raises the top to it, one nearer the foot's lowers the foot (the DEM
    smears a wall, it never makes one higher). The DEM 5 m off the wall
    under the ramp to Hlávkův most lay 1.8 m under the ramp, and the terrace pulled its end down with it
    (user 2026-12-22). Returns the points changed."""
    n = 0
    for st in steps:
        p = shapely.points(st.xz)
        pi, li = levels.tree.query(p, predicate="dwithin", distance=float(levels.half.max()) + LINE_BESIDE_M)
        ok = shapely.distance(p[pi], levels.geoms[li]) - levels.half[li] <= LINE_BESIDE_M
        pi, li = pi[ok], li[ok]
        if not len(pi):
            continue
        # (along it: the street passing under the tracks' bridge pulled the foot of a wall beside the tracks
        # down to it, and a hole into the track bed; Bubeneč, user 2026-12-29)
        at = shapely.line_locate_point(levels.geoms[li], p[pi])
        g = np.full(len(st.xz), shapely.LineString(st.xz), dtype=object)
        wx, wz = _dirs(g, shapely.line_locate_point(g, p), shapely.length(g))
        lx, lz = _dirs(levels.geoms[li], at, levels.length[li])
        ok = np.abs(wx[pi] * lx + wz[pi] * lz) >= PARALLEL_COS
        pi, li, at = pi[ok], li[ok], at[ok]
        if not len(pi):
            continue
        h = profile_height(levels, li, at)
        up = np.abs(h - st.top[pi]) < np.abs(h - st.bottom[pi])
        for mine, level, fn in ((up, st.top, np.fmax), (~up, st.bottom, np.fmin)):
            v = np.full(len(level), np.nan)
            fn.at(v, pi[mine], h[mine])
            off = (v - level) if level is st.top else (level - v)
            on = np.isfinite(v) & (off > 0) & (off < LINE_OFF_M)
            n += int((np.abs(v[on] - level[on]) > 0.05).sum())
            level[on] = v[on]
    return n


def clear_crossings(
    steps: list[Step], lines: pd.DataFrame, max_rise: float = CROSS_MAX_RISE_M, keep: list | None = None
) -> tuple[list[Step], int]:
    """Cut steps where a ground road, path or track crosses them (a ramp between the two levels);
    `keep` (per step, a polygon or None): never cut there."""
    if not steps:
        return steps, 0
    # a step reaching across a line's drawn width, not only its centreline (pack/crossings.py)
    gr = crossings.Ground(lines)
    out, cuts = [], 0
    for k, st in enumerate(steps):
        g = shapely.LineString(st.xz)
        hit = gr.across(g)
        if len(hit):
            # a path ending at the wall top or running along it does not cross: cut, the wall stopped
            # and went on and a notch of slope split it (Letná at 667, -970, user 2026-12-07)
            core = shapely.buffer(g, CROSS_SIDE_M[0])
            left = shapely.difference(shapely.buffer(g, CROSS_SIDE_M[1], single_sided=True), core)
            right = shapely.difference(shapely.buffer(g, -CROSS_SIDE_M[1], single_sided=True), core)
            ln = gr.geoms[hit]
            hit = hit[shapely.intersects(ln, left) & shapely.intersects(ln, right)]
        if len(hit):
            # no ramp climbs a high wall where it crosses: the line goes through it (a gate, a tunnel,
            # stairs) or is mapped across it, and a cut left a hole in the main station's east wall
            # and the Letná wall (user 2026-12-07)
            cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(st.xz, axis=0).T))]
            at = shapely.line_locate_point(g, shapely.get_point(shapely.shortest_line(g, gr.geoms[hit]), 0))
            rise = np.interp(at, cum, st.top - st.bottom)
            path = (gr.kind[hit] == 0) & (gr.cls[hit] >= PATH_MIN_CLS)  # stairs climb any wall
            hit = hit[rise <= np.where(path, max(max_rise, WALL_MAX_M), max_rise)]
        if not len(hit):
            out.append(st)
            continue
        cuts += len(hit)
        hole = gr.hole(hit, CROSS_CLEAR_M)
        if keep is not None and keep[k] is not None:
            hole = shapely.difference(hole, keep[k])
        for part in shapely.get_parts(shapely.difference(g, hole)):
            if part.geom_type == "LineString":
                r = _resample(st, part)
                if r is not None:
                    out.append(r)
    return out, cuts
