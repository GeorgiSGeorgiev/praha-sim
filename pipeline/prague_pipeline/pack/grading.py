"""Terrain grading under roads and rails, so the ground and the road agree.

Ground roads are draped on the terrain triangles of their tile. A 10 m terrain grid cannot hold a
road at the foot of a slope (the Letná embankment): one cell spans the road and the hill, so the
draped road tilts and rides bumps. Here every ground road and track gets a **smoothed longitudinal
profile** (DEM sampled along the centreline and across the carriageway, then a running median and
mean), and the terrain vertices under and beside it take that profile height:

- within `half width + FLAT_CELLS × cell` (capped at FLAT_MAX_M) of the centreline: the profile height;
- over the next `BLEND_CELLS × cell` (capped at BLEND_MAX_M): a smooth blend back to the DEM.

Each vertex follows its nearest line, so roads at different levels (a quay road under a street on
the retaining wall) keep their own heights. Bridges (own deck heights) and tunnels (not drawn) are
not graded. OSM `embankment` and `cutting` ways need no special case: the graded terrain raises or
cuts the ground to the smoothed road profile either way.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from . import flatten
from .grading_base import (
    ACROSS,
    BLEND_CELLS,
    BLEND_MAX_M,
    BLEND_MIN_M,
    FLAT_CELLS,
    FLAT_MAX_M,
    FLATTEN_MAX_ROAD_CLASS,
    GRADE_MAX_ROAD_CLASS,
    KIND_RAIL,
    KIND_ROAD,
    MEAN_N,
    MEDIAN_N,
    MOUTH_NEAR_M,
    MOUTH_TOL_M,
    PATH_BLEND_CELLS,
    PATH_BLEND_MAX_M,
    PATH_FLAT_CELLS,
    PATH_FLAT_MAX_M,
    STEP_M,
    Profiles,
    profile_height,
    sample_dem,
    sample_dem_on,
)
from .grading_decks import (  # noqa: F401  (the public names stay importable from here)
    APRON_BLEND_CELLS,
    APRON_EXTRA_M,
    APRON_FOOT_M,
    APRON_WALL_M,
    CONTINUE_COS,
    DECK_BLEND_MAX_M,
    DECK_BLEND_MIN_M,
    DECK_GRADE_MAX,
    DECK_JOIN_M,
    _end_key,
    _wall_side,
    add_apron,
    continues_deck,
    deck_aprons,
    meet_slab_decks,
)
from .grading_mouths import (  # noqa: F401
    APPROACH_M,
    DIP_MAX_M,
    HEADROOM_BEHIND_M,
    HEADROOM_COVER_M,
    PORTAL_APRON_M,
    RAIL_DIP_DECK_M,
    RAIL_EASE_M,
    RAIL_GRADE_MAX,
    RAIL_LEVEL_M,
    ROAD_GRADE_MAX,
    SHARED_MOUTH_M,
    _approach,
    _dip,
    _headroom,
    _shared_mouths,
    _track_from_deck,
    carry_approaches,
)
from .grading_under import (  # noqa: F401
    UNDER_MARGIN_TOP_M,
    UNDER_NEAR_M,
    UNDER_RAISE_GRADE,
    _under,
    raise_roads_over_underpasses,
    roads_on_their_level,
)


def _running(v: np.ndarray, n: int, fn) -> np.ndarray:
    """Centred running statistic with the window shrunk at the ends."""
    if len(v) < 3 or n < 2:
        return v.copy()
    k = n // 2
    out = np.empty_like(v)
    for i in range(len(v)):
        out[i] = fn(v[max(0, i - k) : i + k + 1])
    return out


RAIL_MEDIAN_N, RAIL_MEAN_N = 11, 15  # tracks: 44 m median, then 60 m mean (trains cannot ride bumps)


# footways: a 28 m median, then a 36 m mean: a promenade across a slope runs evenly instead of riding
# every wiggle of its OSM trace up and down the bank (Letná, user 2026-12-04)
PATH_MEDIAN_N, PATH_MEAN_N = 7, 9


def _smooth(v: np.ndarray, rail: bool = False, path: bool = False) -> np.ndarray:
    if path:
        return _running(_running(v, PATH_MEDIAN_N, np.median), PATH_MEAN_N, np.mean)
    if rail:
        return _running(_running(v, RAIL_MEDIAN_N, np.median), RAIL_MEAN_N, np.mean)
    return _running(_running(v, MEDIAN_N, np.median), MEAN_N, np.mean)


PATH_CLASSES = (10, 11, 12, 13)  # pedestrian, footway, cycleway, path: levels for terrain steps only


def profiles(lines: pd.DataFrame, dem: Grid, paths: bool = False) -> Profiles:
    """Profiles for ground roads (class <= GRADE_MAX_ROAD_CLASS) and all ground rail lines; with
    `paths`, for ground footways and paths instead (not graded: pack/steps.py uses them as levels).

    `lines` is the prepared table of pack/lines.py (scene geometry, kind, cls, bridge, width_m).
    """
    kind = lines["kind"].to_numpy()
    cls = lines["cls"].to_numpy()
    if paths:
        sel = ~lines["bridge"].to_numpy(dtype=bool) & (kind == KIND_ROAD) & np.isin(cls, PATH_CLASSES)
    else:
        sel = ~lines["bridge"].to_numpy(dtype=bool) & (
            ((kind == KIND_ROAD) & (cls <= GRADE_MAX_ROAD_CLASS)) | (kind == KIND_RAIL)
        )
    geoms = lines["geometry"].to_numpy()[sel]
    width = lines["width_m"].to_numpy(dtype=float)[sel]
    ok = ~shapely.is_empty(geoms) & (shapely.length(geoms) > 0.5)
    geoms, width = geoms[ok], width[ok]
    length = shapely.length(geoms)
    count = (np.ceil(length / STEP_M).astype(np.int64) + 1).clip(2)
    start = np.r_[0, np.cumsum(count)[:-1]]
    line_of = np.repeat(np.arange(len(geoms)), count)
    k = np.arange(count.sum()) - start[line_of]
    dist = np.minimum(k * STEP_M, length[line_of])
    pts = shapely.line_interpolate_point(geoms[line_of], dist)
    px, pz = shapely.get_x(pts), shapely.get_y(pts)
    # direction at each sample (from a point just ahead or behind) for the lateral offsets
    ahead = shapely.line_interpolate_point(geoms[line_of], np.minimum(dist + 1.0, length[line_of]))
    behind = shapely.line_interpolate_point(geoms[line_of], np.maximum(dist - 1.0, 0.0))
    dx = shapely.get_x(ahead) - shapely.get_x(behind)
    dz = shapely.get_y(ahead) - shapely.get_y(behind)
    dl = np.hypot(dx, dz)
    dl[dl == 0] = 1.0
    nx, nz = -dz / dl, dx / dl
    w = width[line_of]
    samples = np.stack([sample_dem_on(dem, px + a * w * nx, pz + a * w * nz) for a in ACROSS])
    raw = np.nanmedian(samples, axis=0)
    h = np.empty_like(raw)
    is_rail = (kind[sel] == KIND_RAIL)[ok]
    flat_ok = ~is_rail & (cls[sel][ok] <= FLATTEN_MAX_ROAD_CLASS)
    tol = np.full(len(geoms), flatten.TOL_M)
    mouth_loose = 0
    if not paths and "portal_start" in lines and "portal_end" in lines:
        # Wilsonova dipped 2.5 m into the Těšnov tram cutting beside the tube's mouth and the cover
        # over the tube stood through it, with the cars (user 2026-12-17)
        lg = lines["geometry"].to_numpy()
        mouths = np.concatenate(
            [
                shapely.get_point(lg[lines["portal_start"].to_numpy(dtype=bool)], 0),
                shapely.get_point(lg[lines["portal_end"].to_numpy(dtype=bool)], -1),
            ]
        )
        own = (lines["portal_start"].to_numpy(dtype=bool) | lines["portal_end"].to_numpy(dtype=bool))[sel][ok]
        if len(mouths):
            near, _ = shapely.STRtree(mouths).query(geoms, predicate="dwithin", distance=MOUTH_NEAR_M)
            close = np.zeros(len(geoms), dtype=bool)
            close[np.unique(near)] = True
            tol[close & ~own] = MOUTH_TOL_M
            mouth_loose = int((close & ~own & flat_ok).sum())
    humps = 0
    for i in range(len(geoms)):
        s, n = start[i], count[i]
        h[s : s + n] = _smooth(raw[s : s + n], bool(is_rail[i]), paths)
        if not paths and flat_ok[i]:  # streets and tracks run on an even grade (pack/flatten.py)
            humps += flatten.flatten(h[s : s + n], STEP_M, float(tol[i]))
    portal = None
    dips = carried = 0
    if paths:
        P = Profiles(geoms, width / 2, start, count, length, h, shapely.STRtree(geoms))
        P.rail = is_rail
        P.row = np.flatnonzero(sel)[ok]
        return P
    if "portal_start" in lines and "portal_end" in lines:
        ps = lines["portal_start"].to_numpy(dtype=bool)[sel][ok]
        pe = lines["portal_end"].to_numpy(dtype=bool)[sel][ok]
        portal = np.column_stack([ps, pe])
        grade_max = np.where(lines["kind"].to_numpy()[sel][ok] == KIND_RAIL, RAIL_GRADE_MAX, ROAD_GRADE_MAX)
        # deck ends: a track by a bridge keeps the deck's level (no dip at the Vyšehrad and Vítkov rail
        # mouths beside their bridges: the decks ended metres above the dipped tracks, 2026-12-08)
        brg = lines["bridge"].to_numpy(dtype=bool) & np.isin(kind, (KIND_ROAD, KIND_RAIL))
        bg = lines["geometry"].to_numpy()[brg]
        deck_ends = shapely.STRtree(np.concatenate([shapely.get_point(bg, 0), shapely.get_point(bg, -1)]))
        ends = shapely.STRtree(np.concatenate([shapely.get_point(geoms, 0), shapely.get_point(geoms, -1)]))
        for i in np.flatnonzero(ps | pe):
            seg = h[start[i] : start[i] + count[i]]
            for at_end in (False, True):
                if (pe[i] if at_end else ps[i]) and len(seg) >= 2:
                    # tracks dip only as far as the least clearance needs (an underpass under a street:
                    # the Těšnov trams entered at 186 m under a junction at 188.5, user 2026-12-08);
                    # dipped to the full 7 m opening they put humps into the rails by the metro mouths
                    cap = _headroom(geoms[i], at_end, dem, bool(is_rail[i]))
                    if is_rail[i] and _track_from_deck(i, at_end, geoms, length, is_rail, ends, deck_ends):
                        cap = float("inf")  # (a deck beside the mouth, not on its track, still dips)
                    if np.isfinite(cap):
                        dips += _dip(seg, at_end, cap, float(grade_max[i]))
                    _approach(seg, at_end, float(grade_max[i]), flat=bool(grade_max[i] == RAIL_GRADE_MAX))
        dips += _shared_mouths(geoms, start, count, h, ps, pe, is_rail, grade_max)
        carried = carry_approaches(geoms, start, count, length, h, ps, pe, is_rail, ROAD_GRADE_MAX)
    P = Profiles(geoms, width / 2, start, count, length, h, shapely.STRtree(geoms), portal)
    P.rail = is_rail
    P.row = np.flatnonzero(sel)[ok]
    P.portals = _portals(lines, P, dem)
    P.humps = humps
    P.mouth_loose = mouth_loose
    P.flat_tol = np.where(flat_ok, tol, np.nan)  # per line: its flatten band, NaN where not flattened
    P.mouth_dips = dips
    P.mouths_carried = carried
    return P


def _portals(lines: pd.DataFrame, P: Profiles, dem: Grid) -> list:
    """Portals (pack/portals.py) with the graded track height at each mouth and the terrace level
    behind each headwall."""
    from .portals import find_portals, terrace_level

    out = find_portals(lines)
    from .portals import mark_cover

    # every road and track counts, bridges too (yard tracks over a tram underpass are mapped as bridges)
    surface = lines["kind"].isin([KIND_ROAD, KIND_RAIL]).to_numpy()
    mark_cover(out, lines["geometry"].to_numpy()[surface])
    rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
    for p in out:
        pt = shapely.Point(p.x, p.z)
        # the nearest line of the portal's own kind: a service road ending at the Těšnov tram mouths,
        # 0.1 m from the centre, gave the trams' portal its undipped street level (user 2026-12-08)
        i = P.tree.query(pt, predicate="dwithin", distance=20.0)
        i = i[rail[i] == (p.kind == KIND_RAIL)]
        if len(i):
            i = i[np.argsort(shapely.distance(P.geoms[i], pt), kind="stable")]
            line = np.array([int(i[0])])
            p.track = float(
                profile_height(P, line, np.array([shapely.line_locate_point(P.geoms[line[0]], pt)]))[0]
            )
            p.level = terrace_level(p, lambda x, z: sample_dem(dem, x, z))
    return out


def grade(P: Profiles | None, h: np.ndarray, x: np.ndarray, z: np.ndarray, cell: float) -> int:
    """Grade terrain heights `h` (in place) at scene points (x, z) of a grid with this cell size,
    then shape the ground around tunnel portals (pack/portals.py).

    Returns the number of vertices changed.
    """
    if P is None or not len(P) or not len(h):
        return 0
    v, target, wgt, edge = _grade_lines(P, h, x, z, cell, apply=False)
    if P.paths is not None and len(P.paths):
        # a footway takes the vertices nearer its edge than any road's, outside the roads' flat margins
        # (a pavement beside a street stays on the street; a path on the bank above the embankment road
        # is no longer pulled down by the road's blend, user 2026-12-04)
        pv, pt, pw, pe = _grade_lines(
            P.paths,
            h,
            x,
            z,
            cell,
            PATH_FLAT_CELLS,
            PATH_FLAT_MAX_M,
            PATH_BLEND_CELLS,
            PATH_BLEND_MAX_M,
            apply=False,
        )
        road_e = np.full(len(h), np.inf)
        road_w = np.zeros(len(h))
        road_e[v], road_w[v] = edge, wgt
        mine = (pe < road_e[pv]) & (road_w[pv] < 1.0)
        pv, pt, pw = pv[mine], pt[mine], pw[mine]
        taken = np.zeros(len(h), dtype=bool)
        taken[pv] = True
        keep = ~taken[v]
        v, target, wgt = v[keep], target[keep], wgt[keep]
        h[pv] = h[pv] * (1 - pw) + pt * pw
    h[v] = h[v] * (1 - wgt) + target * wgt
    n = len(v) + (len(pv) if P.paths is not None and len(P.paths) else 0)
    if P.portals:
        from .portals import BANK_LINE_GAP_M, shape_terrain

        def on_line(px: np.ndarray, pz: np.ndarray) -> np.ndarray:
            (src, line), dist = P.tree.query_nearest(
                shapely.points(px, pz), max_distance=20.0, return_distance=True, all_matches=False
            )
            out = np.zeros(len(px), dtype=bool)
            out[src] = dist - P.half[line] < BANK_LINE_GAP_M
            return out

        def over(px: np.ndarray, pz: np.ndarray) -> np.ndarray:
            q = shapely.points(px, pz)
            pi, li = P.tree.query(q, predicate="dwithin", distance=float(P.half.max()) + BANK_LINE_GAP_M)
            near = shapely.distance(q[pi], P.geoms[li]) - P.half[li] < BANK_LINE_GAP_M
            pi, li = pi[near], li[near]
            lv = profile_height(P, li, shapely.line_locate_point(P.geoms[li], q[pi]))
            out = np.full(len(px), np.nan)
            np.fmax.at(out, pi, lv)
            return out

        n += shape_terrain(P.portals, h, x, z, cell, on_line, over)
    return n


def _grade_lines(
    P: Profiles,
    h: np.ndarray,
    x: np.ndarray,
    z: np.ndarray,
    cell: float,
    flat_cells: float = FLAT_CELLS,
    flat_max: float = FLAT_MAX_M,
    blend_cells: float = BLEND_CELLS,
    blend_max: float = BLEND_MAX_M,
    skip: np.ndarray | None = None,
    apply: bool = True,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Vertices within reach of the profiles with their target height, weight and distance beyond the
    nearest line's edge; with `apply`, `h` is graded towards them in place."""
    none = (np.empty(0, dtype=np.int64), np.empty(0), np.empty(0), np.empty(0))
    flat = min(flat_cells * cell, flat_max)
    # the side slope of a road bed keeps its width in metres since LOD 0 went from 10 to 5 m cells
    # (2026-12-07): narrower blends made short steep ramps beside every road
    blend = min(max(blend_cells * cell, BLEND_MIN_M), blend_max)
    reach = float(P.half.max()) + flat + blend
    pts = shapely.points(x, z)
    # each vertex follows the line whose edge is nearest (not its centreline): a wide road beside a
    # narrow track keeps its whole carriageway, and the switch between them lies mid-way between their
    # edges, where pack/steps.py puts a terrain step when they are at different levels
    vi, li = P.tree.query(pts, predicate="dwithin", distance=reach)
    if skip is not None and len(vi):
        keep = ~skip[vi]
        vi, li = vi[keep], li[keep]
    if not len(vi):
        return none
    e = shapely.distance(pts[vi], P.geoms[li]) - P.half[li]
    order = np.lexsort((e, vi))
    first = np.r_[True, vi[order][1:] != vi[order][:-1]]
    v, line = vi[order][first], li[order][first]
    edge = e[order][first]  # distance beyond the carriageway edge (negative on the road)
    near = edge <= flat + blend
    v, line, edge = v[near], line[near], edge[near]
    if not len(v):
        return none
    along = shapely.line_locate_point(P.geoms[line], pts[v])
    if P.portal is not None:
        # past a tunnel mouth the ground is the hill over the tunnel: keep it, so the portal stands in
        # its cutting instead of a notch graded into the hillside
        past = np.zeros(len(v), dtype=bool)
        for k, at_end in ((0, False), (1, True)):
            m = P.portal[line, k] & ((along >= P.length[line] - 0.05) if at_end else (along <= 0.05))
            if not m.any():
                continue
            g = P.geoms[line[m]]
            e = shapely.get_point(g, -1 if at_end else 0)
            f = shapely.line_interpolate_point(
                g, np.maximum(P.length[line[m]] - 1.0, 0) if at_end else np.minimum(1.0, P.length[line[m]])
            )
            dx, dz = shapely.get_x(e) - shapely.get_x(f), shapely.get_y(e) - shapely.get_y(f)
            vx, vz = shapely.get_x(pts[v[m]]) - shapely.get_x(e), shapely.get_y(pts[v[m]]) - shapely.get_y(e)
            # the cutting runs one cell past the mouth, so the hill rises behind the portal's headwall
            past[np.flatnonzero(m)[(vx * dx + vz * dz) > max(cell, PORTAL_APRON_M)]] = True
        v, line, edge, along = v[~past], line[~past], edge[~past], along[~past]
        if not len(v):
            return none
    target = profile_height(P, line, along)
    t = ((edge - flat) / blend).clip(0, 1)
    wgt = 1 - t * t * (3 - 2 * t)  # 1 on the road and the flat margin, smoothstep to 0
    ok = np.isfinite(target)
    v, target, wgt, edge = v[ok], target[ok], wgt[ok], edge[ok]
    if apply:
        h[v] = h[v] * (1 - wgt) + target * wgt
    return v, target, wgt, edge
