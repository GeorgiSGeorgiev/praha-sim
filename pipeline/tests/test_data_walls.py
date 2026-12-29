"""Retaining walls and the ground beside them in built 14_pack tiles (run with -m data).

The renderer cuts every terrain cell a step line crosses and closes the gap with a wall
(render/worker/terrain-steps.ts); everywhere else the ground is one smooth grid. These checks look at
the drawn ground (tests/test_data_ground.Ground: LOD 0 grid, cut at each tile's own steps, a cell two
steps cross left uncut like the renderer) for what the user found in screenshots (2026-12-07):
- walls break: along a wall the ground on its upper side meets the lower side for a stretch, and a
  green slope fills the gap between two wall pieces (the Letná wall broke every 33 m);
- tents: an uncut cell beside a wall climbs from the lower ground to the wall top in one cell, a
  spike at a wall end or between two pieces (the road below the Letná wall's east end);
- breaks: a road or path on the ground jumps more than BREAK_M within one metre.
Each lists its worst spots with scene coordinates.
"""

from __future__ import annotations

import json

import numpy as np
import pytest
import shapely
from area_scale import scaled
from helpers import area_params
from test_data_ground import _ground, _lines, on_stairs

from prague_pipeline.areas import DATA_BUILD, TILE_SIZE
from prague_pipeline.pack import steps
from prague_pipeline.pack.lines import FLAG_BRIDGE, FLAG_DRIVABLE, FLAG_HEIGHTS, FLAG_UNDERPASS

pytestmark = pytest.mark.data
params = area_params("14_pack")

STEP_CLS_PORTAL = 1  # the cut behind a tunnel headwall: no wall drawn
SIDE_M = 1.2  # side heights this far either side of the wall line
SAMPLE_M = 1.0
END_M = 2.0  # a wall's ends taper into the ground
WALL_MIN_M = 1.5  # walls planned lower than this are not checked for gaps
GAP_SHARE = 0.3  # a wall drawn lower than this share of its planned height is a gap
TENT_SLOPE = 1.2  # an uncut cell edge rising faster than this (50 degrees) ...
TENT_NEAR_M = 8.0  # ... within this distance of a wall ...
TENT_LEVEL_M = 1.0  # ... spanning from its foot to its top (this close to each) is a tent
BREAK_M = 0.8
# Ratchets (pilot 2026-12-07): wall gaps mostly where two tiers are closer than a 5 m cell or a wall is
# squeezed between a road and a track; splits mostly a road skimming a joint; path breaks mostly short
# footways joining stairs at a wall. Lower them as those get fixed.
# share of wall length (ratchet; pilot 2026-12-08: 984 of 36150 m, walls joined over 50 m gaps;
# third round 1257 of 37133 m: walls joined under bridge decks are planned there, and the ground
# under a deck does not step yet; seventh round, 2026-12-09: pilot 1350 of 37790 m, CI's cached data
# 1399 of 37836 m)
# 0.038 until 2026-12-23: tunnel walls are planned up to the street beside them since then, and where the
# ground climbs to it as a slope the lower drawn wall counts as a gap
# 0.040 until 2026-12-24: streets and tracks are settled to one even surface since then (pack/level_lines.py);
# in the 5 m grid that closed 211 m of gaps and opened 231 m elsewhere (1581 of 39466 m), whatever the
# height within which lines are joined (tried 0.8, 1.0 and 1.3 m)
ALLOWED_GAP = 0.041
ALLOWED_TENTS = 0.02  # share of the cells beside walls
ALLOWED_BREAKS = 0.00045  # share of line samples (pilot 0.00037)
ALLOWED_SPLITS = 18  # walls that stop and go on with nothing crossing between (pilot 16, CI's cached data 17)
DIR_M = 4.0  # an end's heading over this length
SPLIT_COS = 0.8  # (steps.JOIN_COS) the next piece heads on along the gap
VERTEX_CLEAR_M = 0.25  # (step_grid.CLEAR_M 0.35, less rounding) grid vertices this close to a drawn step ...
ALLOWED_NEAR_VERTICES = 31  # ... (sharp corners of short OSM walls; 2026-12-08: 28 local, CI a few more)


def _report(rows, head: str) -> str:
    rows.sort(key=lambda r: -r[0])
    return head + "\n" + "\n".join(f"  {r[0]:6.2f} at {r[1]:.0f},{r[2]:.0f}" for r in rows[:20])


def _own(key, pts: np.ndarray) -> np.ndarray:
    """Samples inside the tile's own square (each tile carries copies reaching past its edge)."""
    tx = np.floor(pts[:, 0] / TILE_SIZE)
    tz = np.floor(pts[:, 1] / TILE_SIZE)
    return (tx == key[0]) & (tz == key[1])


def _along(g: shapely.LineString, step: float, trim: float, trim_end: float | None = None):
    """Points every `step` along `g` (start trimmed by `trim`, end by `trim_end`, default the same)
    with the unit direction at each."""
    trim_end = trim if trim_end is None else trim_end
    if g.length <= trim + trim_end + step:
        return np.zeros((0, 2)), np.zeros((0, 2))
    s = np.arange(trim, g.length - trim_end, step)
    p = shapely.get_coordinates(shapely.line_interpolate_point(g, s))
    q = shapely.get_coordinates(shapely.line_interpolate_point(g, np.minimum(s + 0.5, g.length)))
    r = shapely.get_coordinates(shapely.line_interpolate_point(g, np.maximum(s - 0.5, 0.0)))
    d = q - r
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
    return p, d


def _planned(area: str):
    """The walls 14_pack planned (steps.json: scene x, z, top, bottom per vertex), portal cuts left out."""
    f = DATA_BUILD / area / "14_pack" / "steps.json"
    if not f.exists():
        pytest.skip(f"{area}: no steps.json (built before 2026-12-07)")
    for st in json.loads(f.read_text(encoding="utf-8")):
        a = np.asarray(st["xzt"], dtype=float)
        if (
            st["source"] not in ("portal", "portal_run") and len(a) >= 2
        ):  # (a run past the headwall: drawn where it steps)
            yield a


@params
def test_walls_do_not_break_into_pieces(area):
    """Along each planned wall, the drawn ground on its two sides stands at least GAP_SHARE of the
    planned height apart, wherever the plan asks for at least WALL_MIN_M (free ends taper; an end at
    a corner or joint does not, and a notch there, two tapers meeting, is a gap)."""
    g = _ground(area)
    gaps, total = [], 0.0
    planned = list(_planned(area))
    free = steps.free_ends(np.array([shapely.LineString(a[:, :2]) for a in planned], dtype=object))
    for a, (fs, fe) in zip(planned, free, strict=True):
        line = shapely.LineString(a[:, :2])
        trim = END_M + g.cell
        p, d = _along(line, SAMPLE_M, trim if fs else 0.0, trim if fe else 0.0)
        if not len(p):
            continue
        cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(a[:, :2], axis=0).T))]
        s = shapely.line_locate_point(line, shapely.points(p))
        want = np.interp(s, cum, a[:, 2]) - np.interp(s, cum, a[:, 3])
        nrm = np.column_stack([-d[:, 1], d[:, 0]])  # the upper side is on the left
        hu = g.at(*(p + nrm * SIDE_M).T)
        hl = g.at(*(p - nrm * SIDE_M).T)
        ok = np.isfinite(hu) & np.isfinite(hl) & (want >= WALL_MIN_M)
        total += ok.sum() * SAMPLE_M
        gap = ok & (hu - hl < GAP_SHARE * want)
        if not gap.any():
            continue
        idx = np.flatnonzero(gap)
        for r in np.split(idx, np.flatnonzero(np.diff(idx) > 1) + 1):
            m = p[r[len(r) // 2]]
            gaps.append((len(r) * SAMPLE_M, m[0], m[1]))
    if not total:
        pytest.skip(f"no walls in {area}")
    length = sum(r[0] for r in gaps)
    assert length <= ALLOWED_GAP * total, _report(
        gaps, f"{len(gaps)} gaps, {length:.0f} m of {total:.0f} m of wall drawn under {GAP_SHARE} of plan"
    )


@params
def test_walls_do_not_stop_and_go_on(area):
    """A wall piece ending where another heads on within steps.JOIN_M, both tall, with no ground
    road, path or track crossing the gap between them: one wall drawn as two, a notch of green slope
    between (the Letná wall at 483, -922, user 2026-12-07)."""
    g = _ground(area)
    planned = [a for a in _planned(area) if len(a) >= 2]
    crossing = []
    for key, s in g.sections.items():
        for kind, cls, flags, pts in _lines(s, key):
            if kind not in (0, 1) or len(pts) < 2:
                continue
            if not flags & (FLAG_BRIDGE | FLAG_UNDERPASS) or (kind == 0 and on_stairs(g, cls, pts)):
                crossing.append(shapely.LineString(pts))
    across = shapely.STRtree(np.asarray(crossing, dtype=object))
    starts = np.array([a[0, :2] for a in planned])
    tree = shapely.STRtree(shapely.points(starts))
    splits = []
    geoms = [shapely.LineString(a[:, :2]) for a in planned]

    def heading(k: int, at_end: bool) -> np.ndarray:
        """Direction over the last (first) DIR_M of line k: the grid clearance bends single segments."""
        g = geoms[k]
        s = (max(g.length - DIR_M, 0.0), g.length) if at_end else (0.0, min(DIR_M, g.length))
        p = shapely.get_coordinates(shapely.line_interpolate_point(g, list(s)))
        return p[1] - p[0]

    free = steps.free_ends(np.array(geoms, dtype=object))  # only two free ends: one already joined goes on
    for i, a in enumerate(planned):
        end, da = a[-1, :2], heading(i, True)
        if a[-1, 2] - a[-1, 3] < WALL_MIN_M or not free[i, 1]:
            continue
        for j in tree.query(shapely.Point(end), predicate="dwithin", distance=steps.JOIN_M):
            b = planned[j]
            if j == i or b[0, 2] - b[0, 3] < WALL_MIN_M or not free[j, 0]:
                continue
            db, gap = heading(j, False), b[0, :2] - end
            gl = float(np.hypot(*gap))
            if gl < 1.0:  # a corner or joint: neither end is free, nothing tapers
                continue
            if float(da @ db) < SPLIT_COS * float(np.hypot(*da) * np.hypot(*db)):
                continue
            if gl > 0.5 and float(da @ gap) < SPLIT_COS * float(np.hypot(*da)) * gl:
                continue
            seg = shapely.LineString([end, b[0, :2]]).buffer(1.0)
            if len(across.query(seg, predicate="intersects")):
                continue
            m = (end + b[0, :2]) / 2
            splits.append((gl, m[0], m[1]))
    if not planned:
        pytest.skip(f"no walls in {area}")
    assert len(splits) <= ALLOWED_SPLITS, _report(
        splits, f"{len(splits)} walls stop and go on within {steps.JOIN_M} m with nothing crossing (gap m)"
    )


@params
def test_drawn_steps_keep_off_grid_vertices(area):
    """Every drawn step line (each tile's own copy, as the renderer cuts it) keeps VERTEX_CLEAR_M from
    the LOD 0 grid vertices: a line passing a vertex on its wrong side leaves the cells there uncut and
    the ground slopes from the foot to the top (simplifying after the clearance did that: a green notch
    in the Letná wall at 470, -921, 2026-12-07)."""
    g = _ground(area)
    close, n = [], 0
    for _key, lines in g.steps.items():
        for ln in lines or []:
            x0, z0, x1, z1 = ln.bounds
            gx, gz = np.meshgrid(
                np.arange(np.floor(x0 / g.cell), np.ceil(x1 / g.cell) + 1) * g.cell,
                np.arange(np.floor(z0 / g.cell), np.ceil(z1 / g.cell) + 1) * g.cell,
            )
            v = shapely.points(gx.ravel(), gz.ravel())
            n += 1
            hit = shapely.dwithin(v, ln, VERTEX_CLEAR_M)
            # a line's clipped end at the tile margin may stop on a vertex: only inner vertices count
            inner = shapely.distance(v, shapely.get_point(ln, 0)) > 1.0
            inner &= shapely.distance(v, shapely.get_point(ln, -1)) > 1.0
            for p in v[hit & inner]:
                close.append((float(shapely.distance(p, ln)), p.x, p.y))
    if not n:
        pytest.skip(f"no walls in {area}")
    assert len(close) <= scaled(ALLOWED_NEAR_VERTICES, area), _report(
        close, f"{len(close)} grid vertices within {VERTEX_CLEAR_M} m of a drawn step"
    )


def _cell_edges(h: np.ndarray, cell: float):
    """Slopes of the edges of every cell of a bordered grid h (rows z, cols x): right, down, both
    diagonals, as (n-1, n-1) arrays."""
    a, b, c, d = h[:-1, :-1], h[:-1, 1:], h[1:, :-1], h[1:, 1:]
    diag = cell * np.sqrt(2.0)
    return np.stack(
        [
            np.abs(b - a) / cell,
            np.abs(c - a) / cell,
            np.abs(d - b) / cell,
            np.abs(d - c) / cell,
            np.abs(d - a) / diag,
            np.abs(c - b) / diag,
        ]
    ).max(axis=0)


@params
def test_no_tents_beside_walls(area):
    g = _ground(area)
    tents, near_n = [], 0
    for key, (hflat, n) in g.grids.items():
        lines = g.steps.get(key) or []
        if not lines:
            continue
        h = hflat.reshape(n + 2, n + 2)
        slope = _cell_edges(h, g.cell)
        i, j = np.meshgrid(np.arange(n + 1), np.arange(n + 1))
        x0 = key[0] * TILE_SIZE + (i - 1) * g.cell
        z0 = key[1] * TILE_SIZE + (j - 1) * g.cell
        inside = (i >= 1) & (j >= 1) & (i <= n - 1) & (j <= n - 1)
        cells = shapely.box(x0[inside], z0[inside], x0[inside] + g.cell, z0[inside] + g.cell)
        walls = shapely.union_all(np.asarray(lines, dtype=object))
        cut = shapely.intersects(cells, walls)  # crossed or touched: the renderer's wall is there
        near = shapely.dwithin(cells, walls, TENT_NEAR_M) & ~cut
        near_n += int(near.sum())
        s = slope[inside]
        cand = np.flatnonzero(near & (s > TENT_SLOPE))
        if not len(cand):
            continue
        # the wall's two levels next to the cell: the drawn ground either side of its nearest point
        geoms = np.asarray(lines, dtype=object)
        cen = shapely.centroid(cells[cand])
        (ci, li) = shapely.STRtree(geoms).query_nearest(cen, all_matches=False)
        wl = geoms[li[np.argsort(ci)]]
        at = shapely.line_locate_point(wl, cen)
        a = shapely.get_coordinates(shapely.line_interpolate_point(wl, np.maximum(at - 0.5, 0)))
        b = shapely.get_coordinates(shapely.line_interpolate_point(wl, at + 0.5))
        m = (a + b) / 2
        d = b - a
        nrm = np.column_stack([-d[:, 1], d[:, 0]]) / np.maximum(np.hypot(*d.T), 1e-9)[:, None]
        top = g.at(*(m + nrm * SIDE_M).T)
        foot = g.at(*(m - nrm * SIDE_M).T)
        corners = np.stack(
            [h[:-1, :-1][inside], h[:-1, 1:][inside], h[1:, :-1][inside], h[1:, 1:][inside]], axis=1
        )[cand]
        lo_c, hi_c = corners.min(axis=1), corners.max(axis=1)
        tall = (top - foot) >= WALL_MIN_M
        # a tent runs from the wall's foot to its top in one cell (a hill behind the top does not)
        tent = tall & (np.abs(lo_c - foot) < TENT_LEVEL_M) & (np.abs(hi_c - top) < TENT_LEVEL_M)
        for k in np.flatnonzero(tent):
            tents.append((float(s[cand[k]]), cen[k].x, cen[k].y))
    if not near_n:
        pytest.skip(f"no walls in {area}")
    assert len(tents) <= ALLOWED_TENTS * near_n, _report(
        tents, f"{len(tents)} of {near_n} cells beside walls climb steeper than {TENT_SLOPE} (slope)"
    )


@params
def test_ground_roads_and_paths_do_not_break(area):
    g = _ground(area)
    off = FLAG_BRIDGE | FLAG_HEIGHTS | FLAG_UNDERPASS
    breaks, n = [], 0
    for key, s in g.sections.items():
        for kind, cls, flags, pts in _lines(s, key):
            if kind != 0 or cls == 14 or flags & off or len(pts) < 2:  # steps climb by design
                continue
            p, _ = _along(shapely.LineString(pts), SAMPLE_M, 0.0)
            if len(p) < 2:
                continue
            own = _own(key, p)
            h = g.at(p[:, 0], p[:, 1])
            jump = np.abs(np.diff(h))
            ok = own[1:] & np.isfinite(jump)
            n += int(ok.sum())
            for k in np.flatnonzero(ok & (jump > BREAK_M)):
                breaks.append((float(jump[k]), *p[k + 1]))
    assert n > 0
    from test_data_finish import _tile_lines  # (that module imports this one)

    # where a short ramp carries the path over the jump (pack/path_level.py) the ground under it is not seen
    ramps = [
        shapely.LineString(xz)
        for _k, kind, _c, flags, _w, xz, h in _tile_lines(g, (0,))
        if h is not None and flags & FLAG_BRIDGE and not flags & FLAG_DRIVABLE and len(xz) >= 2
    ]
    if ramps and breaks:
        at = shapely.points([b[1:] for b in breaks])
        over = set(shapely.STRtree(ramps).query(at, predicate="dwithin", distance=1.0)[0].tolist())
        breaks = [b for k, b in enumerate(breaks) if k not in over]
    assert len(breaks) <= ALLOWED_BREAKS * n, _report(
        breaks, f"{len(breaks)} of {n} 1 m steps along ground roads and paths jump over {BREAK_M} m"
    )
