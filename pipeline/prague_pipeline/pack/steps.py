"""Terrain steps: retaining walls between ground at two levels (user reports 2026-12-04).

The terrain is one height grid (10 m cells at LOD 0), so a retaining wall between a street and the
tracks below or above it (Husitská under the main station's yard, Legerova over the Vinohrady tunnel
cutting, the quay walls above the Náplavka) became a slope 10-20 m wide, zig-zagging along the cell
diagonals. A step is a polyline along such a wall. The renderer cuts the terrain cells along it, so
each side keeps its own height, and closes the gap with a vertical wall (web
render/worker/terrain-steps.ts). Steps come from:

- pairs of lines side by side at different levels: a graded road or track (pack/grading.py) or a
  footway (its own DEM profile) at least STEP_MIN_M above another one, running along each other,
  where the DEM between their edges drops most of the way within WALL_RUN_M (a wall; the step stands
  at that drop) or, where the edges are under NARROW_M apart, closer than RUN_PER_RISE x the height
  difference (the step lies mid-way between them); of steps found by several pairs the nearest
  pair's is kept;
- OSM `barrier=retaining_wall` lines, with the DEM WALL_PROBE_M off each side as the two levels,
  where no line pair already put a step within DEDUPE_M.

Pieces of one wall are joined, top and bottom are smoothed along it (a level or steadily climbing
terrace), and a step is cut where a road, path or track crosses it (a ramp between the levels). Near
a step the terrain is terraced (`Terrace`): each side level with the top or the foot for one cell,
eased back to the ground over the next ones.
Polylines run with the upper side on the left: (b - a) x (p - a) > 0 in (x, z).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
import shapely

from .. import osm
from ..areas import TILE_SIZE
from ..context import Context
from ..terrain import Grid
from . import crossings, edge_walls, step_grid
from .frame import to_scene
from .grading import STEP_M, Profiles, profile_height, sample_dem
from .terrain_tiles import LOD_CELL

KIND_STEP = 6
STEP_MIN_M = 2.0  # lower levels side by side are a kerb or a bank, not a wall
RUN_PER_RISE = 1.2  # less room between the edges than this x the height difference: a wall anyway
GAP_MAX_M = 30.0  # farther apart, with the DEM showing a wall between them (WALL_SHARE)
WALL_RUN_M = 5.0  # a wall drops at least WALL_SHARE of the height difference within this run
WALL_SHARE = 0.55  # (a 1:1.5 bank drops 0.4 of it over 5 m; DEM cells are 5 m)
DUP_M = 6.0
JOIN_M = 14.0  # pieces of one wall whose ends are this close, heading on, are joined (no fractions)
JOIN_COS = 0.8
CORNER_COS = 0.6  # a gap under JOIN_M may turn this far off both pieces (a wall's corner)
GAP_BRIDGE_M = 50.0  # ... or this far apart where the DEM shows the wall across the gap (Letná: 47 m)
GAP_WALL_SHARE = 0.5  # (the DEM WALL_PROBE_M either side differs by this share of the wall's height)
# ... or this far apart where a bridge deck passes over the gap: the quay wall goes on under the bridge
# (the DTM has no wall under a deck). Cut there, the Náplavka wall left a 50 m bowl at the Palackého most
# bridgehead and the wall's ends rose beside the deck (user 2026-12-08)
GAP_UNDER_DECK_M = 80.0
UNDER_DECK_MIN_M = 3.0  # the gap's chord runs at least this far under a deck
OVERLAP_M = 6.0  # ... or overlapping by up to this much
LEVEL_N = 9  # top and bottom: a running mean over this many points (36 m), a steady incline
# the gap rule alone only where the DEM cannot show the wall (edges this close): zig-zag paths on the
# Petřín slope, 37 m apart in height 20 m apart, became one green cliff (user check 2026-12-04)
NARROW_M = 6.0
STEP_MAX_M = 25.0  # deeper is a hillside or a valley side, not one wall (estimate)
SIDE_BY_HEIGHT = 0.3  # a vertex this close to one level (share of the step) is on that side
GRID_CELL_M = LOD_CELL[0]  # step lines kept off this grid's vertices (pack/step_grid.py)
GRADER_M = 30.0  # the side rule looks this far for the line that graded a vertex
OWN_BAND_M = 0.5  # a vertex this close past a track's half width keeps the track's level
ROAD_BAND_M = -0.5  # a road or path owns only vertices this far inside its half width (path on a wall top)
END_TAPER_MIN_M = 5.0  # the terrace tapers out over the last cell (at least this) at a step's end
FREE_END_M = 3.0  # ... an end with no other step this close (a corner or a joint does not; a crossing's
# gap is at least 2 x CROSS_CLEAR_M plus the path's width)
# ... nor an end where a line crosses the step's continuation within this (a crossing cut: the wall stands
# full height to the passage; tapered, the ends and the uncut cells between them made a green V in the
# Letná wall where stairs cross it, user 2026-12-08)
TWIN_JOIN_M = 20.0  # twin portals' headwall ends this close are joined by a drawn wall
TWIN_OVERLAP_M = 6.0  # ... and the joining wall runs this far along each (over one terrain cell)
CUT_END_M = 8.0  # (2 x CROSS_CLEAR_M plus a path)
WALK_WALL_SHARE = 0.85  # between two footways the DEM must drop this share within WALL_RUN_M
YARD_RUN_PER_RISE, YARD_GAP_M = 2.0, 20.0  # a track beside a road: a wall where the bank is this steep
GAP_MIN_M = 1.0  # edges closer than this overlap (parallel tracks, a road and its sidewalk)
REACH_M = 25.0
PARALLEL_COS = 0.8  # the two lines run along each other (about 37° at most)
BESIDE_SIN = 0.7  # the other line lies beside this one, not ahead of it
BAND_CLEAR_M = 0.45  # a step point this close to a third line's edge is inside it: dropped
MIN_LEN_M = 8.0
RUN_BREAK = 4  # a run of samples breaks after this many missing ones (16 m: one weak DEM sample is no gap)
WALL_PROBE_M = 5.0
WALL_MIN_M = 1.5
# more than this across a mapped wall is the hillside it stands on (the DEM probes reach past the
# wall): a 37 m slab stood in the Strahov gardens. Prague retaining walls are lower (estimate).
WALL_MAX_M = 12.0
DEDUPE_M = 8.0
CROSS_CLEAR_M = 2.0  # a crossing line clears the step this far beyond its edge
# a step higher than this where a road or track crosses it is not cut (estimate: 50 m of a 12 % ramp);
# footways and stairs (class >= PATH_MIN_CLS) cut steps up to WALL_MAX_M (left whole, a path's band
# flattened the wall under it: more holes, 2026-12-08); the ends at the cut keep their full height
CROSS_MAX_RISE_M = 6.0
ACROSS_OWN_M = 0.5  # ... and a road across a wall from its centre, only this far inside its band
PAST_END_M = 0.5  # a vertex this far past a line's end is not in its band (Terrace)
PATH_MIN_CLS = 10
CROSS_SIDE_M = (0.75, 15.0)  # ... and only a line reaching past this onto both sides crosses the step
# each side of a wall is a level platform (the wall raises one side and holds the other low, user
# 2026-12-04): level with the wall's top or foot for two cells, eased back to the ground by four
TERRACE_CELLS, TERRACE_MAX_M = 4.0, 40.0
TERRACE_FLAT_CELLS = 2.0
LEDGE_CELLS = 1.5  # vertices this close (in cells) take the wall's top or foot exactly: a cut cell's corners
# in metres at least what they were with 10 m LOD 0 cells (2026-12-07): a terrace narrower than the
# slope beside a step left the wall standing as a slab on the hillside
TERRACE_MIN_M, TERRACE_FLAT_MIN_M = 40.0, 20.0
STEP_LODS = (0, 1)
SIMPLIFY_M = 1.0  # step lines are simplified this much before tiling


@dataclass
class Step:
    xz: np.ndarray  # (k, 2) scene metres, upper side on the left
    top: np.ndarray  # (k,) m Bpv
    bottom: np.ndarray
    source: str  # "lines" or "osm"


def _merge(a: Profiles, b: Profiles | None) -> Profiles:
    """Graded lines then footways; `kind_of` per line: 0 footway, 1 road, 2 track."""
    kind_a = np.where(a.rail, 2, 1) if a.rail is not None else np.ones(len(a), dtype=int)
    if b is None or not len(b):
        a.kind_of = kind_a
        return a
    geoms = np.concatenate([a.geoms, b.geoms])
    m = Profiles(
        geoms,
        np.concatenate([a.half, b.half]),
        np.concatenate([a.start, b.start + len(a.h)]),
        np.concatenate([a.count, b.count]),
        np.concatenate([a.length, b.length]),
        np.concatenate([a.h, b.h]),
        shapely.STRtree(geoms),
    )
    m.kind_of = np.r_[kind_a, np.zeros(len(b), dtype=int)]
    return m


def _dirs(geoms: np.ndarray, along: np.ndarray, length: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    p1 = shapely.line_interpolate_point(geoms, np.minimum(along + 1.0, length))
    p0 = shapely.line_interpolate_point(geoms, np.maximum(along - 1.0, 0.0))
    dx, dz = shapely.get_x(p1) - shapely.get_x(p0), shapely.get_y(p1) - shapely.get_y(p0)
    n = np.hypot(dx, dz)
    n[n == 0] = 1.0
    return dx / n, dz / n


def _orient(xz: np.ndarray, top: np.ndarray, bottom: np.ndarray, up: np.ndarray) -> tuple:
    """Reverse the run when its upper side (points `up`) lies on the right."""
    d = np.diff(xz, axis=0)
    rel = up[:-1] - xz[:-1]
    if float((d[:, 0] * rel[:, 1] - d[:, 1] * rel[:, 0]).sum()) < 0:
        return xz[::-1].copy(), top[::-1].copy(), bottom[::-1].copy()
    return xz, top, bottom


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
    ok = (
        np.isfinite(dh)
        & (dh >= STEP_MIN_M)
        & (gap >= GAP_MIN_M)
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
    keep = np.where(walks, wall_walks, wall | yard | narrow) & (dh <= STEP_MAX_M)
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


def _dedupe(steps: list[Step]) -> list[Step]:
    """Drop the points of a step within DUP_M of a step taken before it (the nearest pair first):
    the farther tracks of a yard found the same wall as the track at its edge."""
    out: list[Step] = []
    taken: list[shapely.LineString] = []
    for st in steps:
        if taken:
            near = shapely.dwithin(shapely.multilinestrings(taken), shapely.points(st.xz), DUP_M)
        else:
            near = np.zeros(len(st.xz), dtype=bool)
        brk = np.flatnonzero(np.diff(np.r_[0, (~near).astype(int), 0]))
        for a, b in zip(brk[::2], brk[1::2], strict=True):
            if b - a < 3:
                continue
            part = Step(st.xz[a:b], st.top[a:b], st.bottom[a:b], st.source)
            if float(np.hypot(*np.diff(part.xz, axis=0).T).sum()) >= MIN_LEN_M:
                out.append(part)
                taken.append(shapely.LineString(part.xz))
    return out


def _level(st: Step) -> Step:
    """Top and bottom as a running mean along the wall: the ground above it is level or climbs
    steadily, not with every bump of the profile samples."""
    n = min(LEVEL_N, len(st.xz) // 2 * 2 - 1)
    if n < 3:
        return st
    k = np.ones(n) / n
    pad = n // 2
    top = np.convolve(np.pad(st.top, pad, mode="edge"), k, mode="valid")
    bottom = np.convolve(np.pad(st.bottom, pad, mode="edge"), k, mode="valid")
    return Step(st.xz, top, np.minimum(bottom, top - 0.5), st.source)


def _dem_wall(a: np.ndarray, b: np.ndarray, height: float, dem: Grid) -> bool:
    """The DEM shows a step of about `height` all along the gap from a to b (upper side on the left)."""
    g = b - a
    L = float(np.hypot(*g))
    if L < 1e-6:
        return True
    u = g / L
    left = np.array([-u[1], u[0]])
    t = np.linspace(0.0, 1.0, max(3, int(L / 2.0) + 1))[1:-1]
    p = a + g * t[:, None]
    # the upper side twice as far too: a wall curving away from the straight gap (the Letná wall bends
    # 5-9 m back from the chord between its pieces, user 2026-12-08)
    hi = np.fmax(
        sample_dem(dem, p[:, 0] + left[0] * WALL_PROBE_M, p[:, 1] + left[1] * WALL_PROBE_M),
        sample_dem(dem, p[:, 0] + left[0] * 2 * WALL_PROBE_M, p[:, 1] + left[1] * 2 * WALL_PROBE_M),
    )
    lo = sample_dem(dem, p[:, 0] - left[0] * WALL_PROBE_M, p[:, 1] - left[1] * WALL_PROBE_M)
    d = hi - lo
    return bool(np.isfinite(d).all() and (d >= GAP_WALL_SHARE * height).all())


def _join(steps: list[Step], dem: Grid | None = None, decks=None) -> list[Step]:
    """Join pieces of one wall: the end of one within JOIN_M of the start of another, both heading
    on along the gap (the upper side stays on the left). A run broke wherever the DEM or a third line
    hid the wall for a few samples, and the wall stood in fractions (user 2026-12-04). With `dem`,
    pieces up to GAP_BRIDGE_M apart are joined where the DEM shows the wall all along the gap: holes
    stayed in the Letná and the main station's walls where the finders lost them (user 2026-12-07)."""
    reach = GAP_BRIDGE_M if dem is not None else JOIN_M
    if decks is not None:  # `decks`: the bridge decks' pads (one geometry)
        reach = max(reach, GAP_UNDER_DECK_M)
    steps = list(steps)
    joined = True
    while joined and len(steps) > 1:
        joined = False
        starts = shapely.points([s.xz[0] for s in steps])
        tree = shapely.STRtree(starts)
        for i, a in enumerate(steps):
            if a is None:
                continue
            end = a.xz[-1]
            da = a.xz[-1] - a.xz[-2]
            for j in tree.query(shapely.Point(end), predicate="dwithin", distance=reach):
                b = steps[j]
                if j == i or b is None:
                    continue
                db = b.xz[1] - b.xz[0]
                gap = b.xz[0] - end
                cos = float(da @ db) / (float(np.hypot(*da) * np.hypot(*db)) or 1.0)
                g = float(np.hypot(*gap))
                # b may start a little behind a's end (an OSM wall overlapping the line pair's): its
                # points behind the end are dropped (the wall at 1530, -89 stood at a third of its height)
                ahead = (b.xz - end) @ da > 0.5 * float(np.hypot(*da))
                back = g <= OVERLAP_M and float(da @ gap) < 0 and ahead.sum() >= 2
                # across a short gap the wall may turn a corner: the main station's terrace wall kept
                # an 11 m hole where its pieces met at 39 degrees (user 2026-12-17)
                ca = float(da @ gap) / (float(np.hypot(*da)) * g or 1.0)
                cb = float(db @ gap) / (float(np.hypot(*db)) * g or 1.0)
                corner = g <= JOIN_M and ca >= CORNER_COS and cb >= CORNER_COS
                if cos < JOIN_COS or (not back and g > 0.5 and ca < JOIN_COS and not corner):
                    continue
                under = (
                    decks is not None
                    and shapely.length(shapely.intersection(shapely.LineString([end, b.xz[0]]), decks))
                    >= UNDER_DECK_MIN_M
                )
                if g > GAP_BRIDGE_M and not under:
                    continue
                if (
                    g > JOIN_M
                    and not under
                    and not (
                        dem is not None
                        and _dem_wall(
                            end, b.xz[0], min(a.top[-1] - a.bottom[-1], b.top[0] - b.bottom[0]), dem
                        )
                    )
                ):
                    continue
                keep = ahead if back else np.ones(len(b.xz), dtype=bool)
                steps[i] = Step(
                    np.vstack([a.xz, b.xz[keep]]),
                    np.r_[a.top, b.top[keep]],
                    np.r_[a.bottom, b.bottom[keep]],
                    a.source,
                )
                steps[j] = None
                joined = True
                break
        steps = [s for s in steps if s is not None]
    return steps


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


def _resample(step: Step, part: shapely.LineString) -> Step | None:
    xz = np.asarray(part.coords)[:, :2]
    if len(xz) < 2 or part.length < MIN_LEN_M:
        return None
    line = shapely.LineString(step.xz)
    cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(step.xz, axis=0).T))]
    s = shapely.line_locate_point(line, shapely.points(xz))
    if s[-1] < s[0]:  # keep the original direction (upper side left)
        xz, s = xz[::-1].copy(), s[::-1].copy()
    return Step(xz, np.interp(s, cum, step.top), np.interp(s, cum, step.bottom), step.source)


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


def find(
    graded: Profiles | None,
    paths: Profiles | None,
    walls: np.ndarray,
    dem: Grid,
    lines: pd.DataFrame,
    portals: list | None = None,
) -> tuple[list[Step], dict]:
    """All steps (line pairs, then mapped retaining walls), cut at crossings, and one behind each
    tunnel portal's headwall."""
    base = graded if graded is not None and len(graded) else paths
    derived = []
    if base is not None:
        merged = _merge(base, paths if base is graded else None)
        if base is paths:
            merged.kind_of = np.zeros(len(merged), dtype=int)  # footways only
        derived = from_lines(merged, dem)
    mapped = from_walls(walls, dem, derived) if len(walls) else []
    # walls under a hill rising straight from a road's edge, with no line on top and none mapped
    # (nábřeží Edvarda Beneše under the Letná slope, user 2026-12-07; pack/edge_walls.py)
    edged = []
    if graded is not None and len(graded) and graded.row is not None:
        cls = lines["cls"].to_numpy()[graded.row]
        edged = edge_walls.find(graded, dem, derived + mapped, paths, cls)
    # a mapped wall and the line pair that found the rest of it are one wall: the dedupe left a gap
    # between them, each end tapered and a green notch split the Letná wall (user 2026-12-07)
    bridge = lines["bridge"].to_numpy(dtype=bool) & lines["kind"].isin([0, 1]).to_numpy()
    decks = shapely.union_all(
        shapely.buffer(
            lines["geometry"].to_numpy()[bridge], lines["width_m"].to_numpy(dtype=float)[bridge] / 2
        )
    )
    steps, cuts = clear_crossings(
        [_level(s) for s in _join(derived + _join(mapped + edged, decks=decks), dem, decks)], lines
    )
    # a road or path over a tunnel mouth crosses the cut behind its headwall: cut there too, or the road
    # dropped 7 m at the headwall line (primary road over the tram portal at 1153, -528; user 2026-12-07)
    # no wall stands in a tunnel portal's own ground (its cutting, banks and cover): the edge walls
    # found along the approach to the Letná tunnel stood in pieces across its banks (user 2026-12-07)
    if portals:
        from . import approach
        from .portals import zone

        # walls along each tunnel approach own its cutting (pack/approach.py)
        walls_in, corridors = approach.find(portals, graded, dem)
        zones = shapely.union_all([zone(p) for p in portals if np.isfinite(p.track)] + corridors)
        kept = []
        for st in steps:
            for part in shapely.get_parts(shapely.difference(shapely.LineString(st.xz), zones)):
                if part.geom_type == "LineString":
                    r = _resample(st, part)
                    if r is not None:
                        kept.append(r)
        steps = kept + [Step(xz, t, b, "approach") for xz, t, b in walls_in]
    from .lines import KIND_ROAD

    roads = lines[lines["kind"] == KIND_ROAD]
    # a road crossing a headwall line (the magistrála over the main station's tunnel mouths) cut a
    # hole as wide as the road and took the whole headwall step: the ground sloped through the
    # openings (user 2026-12-08). The opening's own span is never cut.
    heads = from_portals(portals or [])
    at_portals, portal_cuts = clear_crossings(heads, roads, np.inf, [getattr(h, "keep", None) for h in heads])
    # headwalls first: the renderer keeps the first step line through a cell (terrain-steps.ts record),
    # and where an approach wall crossed the headwall line the wall won, the cell behind the opening's
    # corner stayed one side and the ground sloped up across the Vyšehrad opening (user 2026-12-08)
    steps = at_portals + steps
    moved = 0
    for k, st in enumerate(steps):
        # small wiggles (OSM walls traced vertex by vertex) would cross terrain cells back and forth;
        # simplified here, not when tiling: that undid the grid clearance below and a line passed a
        # vertex on its wrong side, a green notch in the Letná wall at 470, -921 (2026-12-07)
        r = _resample(st, shapely.LineString(st.xz).simplify(SIMPLIFY_M))
        if r is not None:
            steps[k] = st = Step(r.xz, r.top, r.bottom, st.source)
    for st in steps:  # off the terrain grid's vertices (pack/step_grid.py)
        st.xz, st.top, st.bottom, m = step_grid.clear_all(st.xz, st.top, st.bottom, GRID_CELL_M)
        moved += m
    if portals:  # each portal shapes its ground by the side of its headwall's final step line
        from .portals import headwall

        backs = [shapely.LineString(st.xz) for st in steps if st.source == "portal"]
        tree = shapely.STRtree(backs) if backs else None
        for p in portals:
            if tree is not None and np.isfinite(p.track):
                p.back = [backs[i] for i in tree.query(headwall(p), predicate="dwithin", distance=1.5)]
        # ... and its cutting's floor by the side of each approach wall's final line (portals._floor)
        walls = [st for st in steps if st.source == "approach"]
        ends = np.array([[st.xz[0], st.xz[-1]] for st in walls]).reshape(-1, 2) if walls else np.zeros((0, 2))
        for p in portals:
            found = []
            for sx, sz in getattr(p, "wall_starts", ()):
                dd = np.hypot(ends[:, 0] - sx, ends[:, 1] - sz) if len(ends) else np.zeros(0)
                k = int(np.argmin(dd)) if len(dd) else -1
                found.append(
                    shapely.LineString(walls[k // 2].xz) if k >= 0 and dd[k] < WALL_FOUND_M else None
                )
            p.wall_lines = tuple(found)
    counts = {
        "from_lines": len(derived),
        "from_osm_walls": len(mapped),
        "from_line_edges": len(edged),
        "osm_retaining_walls": len(walls),
        "crossings_cut": cuts,
        "portal_headwalls": sum(st.source == "portal" for st in at_portals),
        "portal_runs": sum(st.source == "portal_run" for st in at_portals),
        "portal_cuts_crossed": portal_cuts,
        "moved_off_grid_vertices": moved,
        "kept": len(steps),
        "length_m": round(sum(float(np.hypot(*np.diff(s.xz, axis=0).T).sum()) for s in steps)),
        "x_z_height_largest": [
            [
                round(float(s.xz[:, 0].mean())),
                round(float(s.xz[:, 1].mean())),
                round(float((s.top - s.bottom).max()), 1),
            ]
            for s in sorted(steps, key=lambda s: -float((s.top - s.bottom).max()))[:12]
        ],
    }
    return steps, counts


def free_ends(geoms: np.ndarray, dist: float = FREE_END_M) -> np.ndarray:
    """(n, 2) flags: the start / end of each line has no other line within `dist`."""
    free = np.ones((len(geoms), 2), dtype=bool)
    if len(geoms) < 2:
        return free
    ends = np.concatenate([shapely.get_point(geoms, 0), shapely.get_point(geoms, -1)])
    ei, gi = shapely.STRtree(geoms).query(ends, predicate="dwithin", distance=dist)
    other = gi != ei % len(geoms)
    free[ei[other] % len(geoms), ei[other] // len(geoms)] = False
    return free


def _crossed_ends(geoms: np.ndarray, line_tree: shapely.STRtree) -> np.ndarray:
    """(n, 2) flags: a line crosses the continuation of each step past its start / end."""
    out = np.zeros((len(geoms), 2), dtype=bool)
    for e, (a, b) in enumerate(((0, 1), (-1, -2))):
        p, q = shapely.get_point(geoms, a), shapely.get_point(geoms, b)
        dx, dz = shapely.get_x(p) - shapely.get_x(q), shapely.get_y(p) - shapely.get_y(q)
        n = np.maximum(np.hypot(dx, dz), 1e-9)
        ext = shapely.linestrings(
            np.stack(
                [
                    np.column_stack([shapely.get_x(p), shapely.get_y(p)]),
                    np.column_stack(
                        [shapely.get_x(p) + dx / n * CUT_END_M, shapely.get_y(p) + dz / n * CUT_END_M]
                    ),
                ],
                axis=1,
            )
        )
        gi, _ = line_tree.query(ext, predicate="crosses")
        out[gi, e] = True
    return out


def as_json(steps: list[Step]) -> list[dict]:
    """Steps as plain data (scene x, z, top, bottom to 0.1 m; source)."""
    return [
        {
            "source": st.source,
            "xzt": np.round(np.column_stack([st.xz, st.top, st.bottom]), 1).tolist(),
        }
        for st in steps
    ]


HEADWALL_PAST_M = 6.0  # a headwall step runs on past each side of its opening (more than a 5 m cell)
# past a side without an approach wall that run is a real step (the hill behind, track level in front),
# but the headwall step draws no wall: a slot into the hill beside the Letná headwall showed the tube
# behind it (user 2026-12-08). A drawn wall ("portal_run") covers it, from RUN_OVERLAP_M inside the
# headwall's end (over one terrain cell: its own first cell stays uncut, the headwall step cuts that)
RUN_OVERLAP_M = 6.0
WALL_FOUND_M = 1.5  # an approach wall's final first point lies this close to the planned one


def from_portals(portals: list) -> list[Step]:
    """A step along the back of each portal's headwall: the hill over the tube (pack/portals.py) starts
    right behind the wall and the cutting in front stays at track level, so the black opening sits in
    the hill and no terrain cell slopes between them (user, 2026-12-04). The renderer draws no wall
    for these (the headwall is the wall); flagged by source "portal" and line class 1."""
    from .portals import WALL_SIDE_M, WALL_T_M, _twins

    out, of, runs = [], {}, []
    twins = _twins(portals)
    toward = {}  # sides facing a twin: the median joins there, no run past the wall (1.0 left, -1.0 right)
    for p, q in twins:
        for a, b in ((p, q), (q, p)):
            lat = (b.x - a.x) * a.dz - (b.z - a.z) * a.dx
            toward.setdefault(id(a), set()).add(1.0 if lat > 0 else -1.0)
    for p in portals:
        if not np.isfinite(p.track):
            continue
        rx, rz = -p.dz, p.dx
        w = p.half + WALL_SIDE_M
        cx, cz = p.x + p.dx * WALL_T_M, p.z + p.dz * WALL_T_M
        u = np.linspace(w, -w, max(2, int(np.ceil(2 * w / 2.0)) + 1))  # right to left: the hill on the left
        bottom = np.full(len(u), p.track)
        # past a side with an approach wall the line runs on HEADWALL_PAST_M at the wall top (no step):
        # the renderer leaves a step's end cell uncut, and the cell where it ended held the approach
        # wall too, so the ground sloped up across the Vyšehrad opening's corner (user 2026-12-08)
        # A side without a wall runs on as the face itself (track level in front): its end cell held the
        # opening's corner and sloped across the Vyšehrad opening's river side. Not towards a twin.
        walled = getattr(p, "wall_sides", ())
        past = {
            sd: (p.top if sd in walled else p.track) for sd in (1.0, -1.0) if sd not in toward.get(id(p), ())
        }
        if -1.0 in past:  # right
            u, bottom = np.r_[w + HEADWALL_PAST_M, u], np.r_[past[-1.0], bottom]
        if 1.0 in past:  # left
            u, bottom = np.r_[u, -w - HEADWALL_PAST_M], np.r_[bottom, past[1.0]]
        xz = np.column_stack([cx + rx * u, cz + rz * u])
        of[id(p)] = len(out)
        out.append(Step(xz, np.full(len(u), p.top), bottom, "portal"))
        # clear_crossings never cuts the opening's span, nor the run past a walled side (at the wall
        # top: no step for a road over it). A road cut that run 0.9 m past the Těšnov tram opening,
        # whose corner cell was the step's uncut end cell: a 2.6 m wedge inside it (user 2026-12-08)
        ext = {
            sd: (w - p.half + HEADWALL_PAST_M if sd in past and sd in walled else 0.0) for sd in (1.0, -1.0)
        }
        right, left = p.half + ext[-1.0], -(p.half + ext[1.0])
        span = shapely.LineString([(cx + rx * right, cz + rz * right), (cx + rx * left, cz + rz * left)])
        out[-1].keep = shapely.buffer(span, 1.0)
        for sd in past:
            if sd in walled:
                continue
            # right to left like the headwall step (the hill on the left)
            a, b = (
                (w + HEADWALL_PAST_M, w - min(RUN_OVERLAP_M, w))
                if sd == -1.0
                else (-w + min(RUN_OVERLAP_M, w), -w - HEADWALL_PAST_M)
            )
            ru = np.linspace(a, b, max(2, int(np.ceil(abs(a - b) / 2.0)) + 1))
            run = Step(
                np.column_stack([cx + rx * ru, cz + rz * ru]),
                np.full(len(ru), p.top),
                np.full(len(ru), p.track),
                "portal_run",
            )
            run.keep = out[-1].keep
            runs.append(run)
    # twin mouths: a drawn wall closes the headwall line between them. The terrain there sloped from the
    # terrace behind to the cutting in front, a green spike between the Blanka openings at Sparta
    # (user 2026-12-08)
    for p, q in twins:
        a, b = out[of[id(p)]], out[of[id(q)]]
        if np.hypot(*(a.xz[-1] - b.xz[0])) > np.hypot(*(b.xz[-1] - a.xz[0])):
            a, b = b, a  # a ends where b starts (both run right to left)
        if np.hypot(*(a.xz[-1] - b.xz[0])) > TWIN_JOIN_M:
            continue
        # running TWIN_OVERLAP_M on along both headwalls: the renderer leaves a step's first and last
        # terrain cell uncut, so the cells at the joints sloped from the terrace to the cutting (the
        # spikes stayed with a median of its own, 2026-12-08); along the headwalls the first chord wins
        ka = np.flatnonzero(np.hypot(*(a.xz - a.xz[-1]).T) <= TWIN_OVERLAP_M)
        kb = np.flatnonzero(np.hypot(*(b.xz - b.xz[0]).T) <= TWIN_OVERLAP_M)
        out.append(
            Step(
                np.vstack([a.xz[ka], b.xz[kb]]),
                np.r_[a.top[ka], b.top[kb]],
                np.r_[a.bottom[ka], b.bottom[kb]],
                "portal_median",
            )
        )
    # the drawn runs first: the renderer keeps the first step line through a cell, and the cell at the
    # headwall's end is the run's (behind the headwall, its wall stays hidden)
    return runs + out


class Terrace:
    """Steps indexed for terracing terrain grids."""

    def __init__(
        self,
        steps: list[Step],
        lines: np.ndarray | None = None,
        half: np.ndarray | None = None,
        rail: np.ndarray | None = None,
        levels: tuple | None = None,
    ):
        """`lines`, `half`, `rail`: the graded line geometries, half widths and track flags
        (grading.Profiles), for the side rule; `levels`: (start, count, h, step) of their graded
        profiles."""
        self.levels = levels
        self.lines = np.asarray(lines, dtype=object) if lines is not None and len(lines) else None
        n = 0 if self.lines is None else len(self.lines)
        self.half = np.asarray(half, dtype=float) if half is not None else np.zeros(n)
        self.rail = np.asarray(rail, dtype=bool) if rail is not None else np.ones(n, dtype=bool)
        self.line_tree = shapely.STRtree(self.lines) if self.lines is not None else None
        # pack/portals.py shapes those levels (behind a headwall and between twin mouths: the median
        # wall's side by height lowered the backfill behind it into a valley, Sparta 2026-12-08)
        steps = [s for s in steps if s.source not in ("portal", "portal_median", "portal_run")]
        self.steps = steps
        self.geoms = np.array([shapely.LineString(s.xz) for s in steps], dtype=object)
        self.cum = [np.r_[0.0, np.cumsum(np.hypot(*np.diff(s.xz, axis=0).T))] for s in steps]
        self.tree = shapely.STRtree(self.geoms) if len(steps) else None
        self.free = free_ends(self.geoms)
        if self.line_tree is not None and len(steps):
            self.free &= ~_crossed_ends(self.geoms, self.line_tree)

    def _grader(self, q: np.ndarray):
        """Per point: the grading line (the nearest within GRADER_M by distance from its edge: a narrow
        park path nearer by centre line did not lower the vertex, the carriageway below did), its
        index (-1: none), the distance to its centre line and the line itself."""
        li = np.full(len(q), -1)
        dist = np.full(len(q), np.inf)
        near = np.full(len(q), shapely.LineString([(0, 0), (1, 0)]), dtype=object)
        qi, cand = self.line_tree.query(q, predicate="dwithin", distance=GRADER_M)
        if len(qi):
            d = shapely.distance(q[qi], self.lines[cand])
            o = np.lexsort((d - self.half[cand], qi))
            first = np.r_[True, qi[o][1:] != qi[o][:-1]]
            qi, cand, d = qi[o][first], cand[o][first], d[o][first]
            li[qi], dist[qi], near[qi] = cand, d, self.lines[cand]
        return li, dist, near

    def _level(self, li: np.ndarray, along: np.ndarray) -> np.ndarray:
        """Graded profile height of line li at `along` metres (NaN without profiles or line)."""
        out = np.full(len(li), np.nan)
        if self.levels is None:
            return out
        start, count, hs, step = self.levels
        ok = li >= 0
        k = np.clip(np.rint(along[ok] / step).astype(np.int64), 0, count[li[ok]] - 1)
        out[ok] = hs[start[li[ok]] + k]
        return out

    def apply(self, h: np.ndarray, x: np.ndarray, z: np.ndarray, cell: float) -> int:
        """Vertices within reach of a step (beside it, not past its ends) take its top (upper side)
        or bottom (lower side) for one cell, then ease back to their own height (in place; returns
        how many changed)."""
        if self.tree is None or not len(h):
            return 0
        reach = min(max(TERRACE_CELLS * cell, TERRACE_MIN_M), TERRACE_MAX_M)
        pts = shapely.points(x, z)
        vi, si = self.tree.query(pts, predicate="dwithin", distance=reach)
        if not len(vi):
            return 0
        d = shapely.distance(pts[vi], self.geoms[si])
        order = np.lexsort((d, vi))
        first = np.r_[True, vi[order][1:] != vi[order][:-1]]
        vi, si = vi[order][first], si[order][first]
        d_of = np.zeros(len(h))
        d_of[vi] = d[order][first]
        changed = 0
        for s in np.unique(si):
            v = vi[si == s]
            g, cum, st = self.geoms[s], self.cum[s], self.steps[s]
            along = shapely.line_locate_point(g, pts[v])
            inner = (along > 0.05) & (along < g.length - 0.05)
            v, along = v[inner], along[inner]
            if not len(v):
                continue
            ux, uz = _dirs(np.full(len(v), g, dtype=object), along, np.full(len(v), g.length))
            p = shapely.line_interpolate_point(g, along)
            rx, rz = x[v] - shapely.get_x(p), z[v] - shapely.get_y(p)
            upper = ux * rz - uz * rx > 0
            top, bottom = np.interp(along, cum, st.top), np.interp(along, cum, st.bottom)
            # the terrace tapers out over the last cell at each end: the cell past a wall's end is not
            # cut, and a full-height terrace beside the end made it a tent from the foot to the top
            # (a spike in the road at the Letná wall's east end, user 2026-12-07)
            # (only a free end: at a corner or where another piece goes on, it notched the wall)
            fs, fe = self.free[s]
            off_end = np.minimum(along if fs else np.inf, (g.length - along) if fe else np.inf)
            end = np.clip(off_end / max(cell, END_TAPER_MIN_M), 0.0, 1.0)
            # only the top comes down: the foot stays level with the road in front. Tapered to the
            # middle, the ledge lifted the foot into a triangle of hillside before each wall end
            # (under Letná and Vyšehrad, user 2026-12-08)
            top = bottom + (top - bottom) * end
            # a vertex already graded to one level keeps that side: at the curled end of a short step
            # the side by direction flipped, and tracks at the foot were lifted 9 m onto the top (by
            # Štefánikův most) or dropped 4 m (under Čechův most, user 2026-12-04)
            # Not when the line that graded it runs on the other side of the wall: a road's blend
            # reaches past the wall along its foot and the park side came out at the road level, so
            # the wall under Letná vanished (nábřeží Kapitána Jaroše, user 2026-12-07).
            dh = top - bottom
            flip = (upper & (h[v] < bottom + SIDE_BY_HEIGHT * dh)) | (
                ~upper & (h[v] > top - SIDE_BY_HEIGHT * dh)
            )
            own = np.zeros(len(v), dtype=bool)
            lh = np.full(len(v), np.nan)
            if self.lines is not None:
                li, dist, near = self._grader(pts[v])
                found = li >= 0
                lp = shapely.line_interpolate_point(near, shapely.line_locate_point(near, pts[v]))
                lx, lz = shapely.get_x(lp) - shapely.get_x(p), shapely.get_y(lp) - shapely.get_y(p)
                line_upper = ux * lz - uz * lx > 0
                # inside a line's own band the vertex is that line's ground: it takes the wall level
                # nearest the line's own height. A road below the Letná wall's east end was lifted to the
                # wall top where a path bench above had graded it (user 2026-12-07). Tracks own a wider
                # band (a wall mapped at the tram's edge); a road's band is its width: a wall mapped a
                # metre into the carriageway broke into pieces wherever it crossed a grid row.
                band = self.half[li] + np.where(self.rail[li], OWN_BAND_M, ROAD_BAND_M)
                # (not past the line's end: a tram line starting on the quay wall's top owned the
                # abutment's DEM cell below it, a mound on Náplavka under Palackého most, 2026-12-08)
                t_on = shapely.line_locate_point(near, pts[v])
                past = ((t_on <= 0.01) | (t_on >= shapely.length(near) - 0.01)) & (dist > PAST_END_M)
                # across the wall from a road's centre only well inside its band: a street 3 m below
                # the Letná wall owned a vertex 0.4 m past it on the upper side, and the cut cells there
                # sloped into a V (user 2026-12-08)
                # (a track keeps its band: a wall mapped at a track's edge stands at the band's edge)
                across = (line_upper != upper) & ~self.rail[li]
                own = found & ~past & (dist <= np.where(across, band - ACROSS_OWN_M, band))
                lh = self._level(li, t_on)
                own_upper = np.where(np.isnan(lh), upper ^ flip, np.abs(lh - top) < np.abs(lh - bottom))
                # elsewhere the height decides only when the grading line shares the vertex's side (a
                # curled step end); with the line across the wall or none near, the geometry decides
                # and only when the vertex's height is that line's level (the line graded it): a path
                # 15 m off did not, the 2 m DEM smeared a quay's top past the wall line (-950, 2599)
                graded_by = np.isnan(lh) | (np.abs(h[v] - lh) < SIDE_BY_HEIGHT * dh)
                flip = np.where(own, own_upper != upper, found & flip & (line_upper == upper) & graded_by)
            upper = np.where(flip, ~upper, upper)
            # each side level with the wall's top or foot, then eased back to the ground
            flat = min(max(TERRACE_FLAT_CELLS * cell, TERRACE_FLAT_MIN_M), TERRACE_MAX_M / 2)
            t = np.clip((d_of[v] - flat) / max(reach - flat, 1e-6), 0.0, 1.0)
            wgt = 1.0 - t * t * (3.0 - 2.0 * t)
            target = np.where(upper, top, bottom)
            new = h[v] * (1.0 - wgt) + target * wgt
            # never across the wall: the upper side stays above the foot, the lower below the top
            new = np.where(upper, np.maximum(new, bottom + 0.5 * (top - bottom)), np.minimum(new, top))
            new = np.where(wgt >= 1.0, target, new)
            # the terrace only takes out the slope the DEM smears across the wall: the upper side is
            # never lowered, the lower side never raised. Below the Castle's south wall the foot's level
            # was spread over the falling slope and buried the Thunovská houses (user 2026-12-07).
            new = np.where(upper, np.maximum(new, h[v]), np.minimum(new, h[v]))
            # ...except right at the wall: the corners of the cells it cuts are its coping and its foot.
            # Left at the hillside's own heights, the top of the station's east wall, the Letná and the
            # Vítkov walls ran in teeth between the corners and the slope behind stood in pyramids
            # (user 2026-12-07). A line owning the vertex at another level keeps it (a road on the bank).
            ledge = (d_of[v] <= LEDGE_CELLS * cell) & ~(own & (np.abs(lh - target) > SIDE_BY_HEIGHT * dh))
            new = np.where(ledge, target, new)
            changed += int((np.abs(new - h[v]) > 0.01).sum())
            h[v] = new
        return changed


def add_to_tiles(tiles: dict, steps: list[Step], lod: int, cell: float) -> int:
    """Each step, clipped to every tile it reaches (with a two-cell margin, so the bordered terrain
    grid sees it), as a kind 6 line; LOD 0 and 1 only."""
    from .lines import TileLine

    if lod not in STEP_LODS:
        return 0
    n = 0
    m = 2 * cell
    for st in steps:
        g = shapely.LineString(st.xz)  # simplified in find(), before the grid clearance
        x0, z0, x1, z1 = g.bounds
        for tx in range(int(np.floor((x0 - m) / TILE_SIZE)), int(np.floor((x1 + m) / TILE_SIZE)) + 1):
            for tz in range(int(np.floor((z0 - m) / TILE_SIZE)), int(np.floor((z1 + m) / TILE_SIZE)) + 1):
                box = shapely.box(
                    tx * TILE_SIZE - m, tz * TILE_SIZE - m, (tx + 1) * TILE_SIZE + m, (tz + 1) * TILE_SIZE + m
                )
                cls = 1 if st.source == "portal" else 0  # 1: no wall drawn (a portal's headwall)
                for part in shapely.get_parts(shapely.intersection(g, box)):
                    if part.geom_type == "LineString" and part.length > 0.5:
                        tiles.setdefault((tx, tz), []).append(
                            TileLine(KIND_STEP, cls, 0, 0.0, np.asarray(part.coords)[:, :2], None)
                        )
                        n += 1
    return n
