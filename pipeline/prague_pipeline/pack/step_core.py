"""Terrain steps, the basics: the Step record, constants and joining pieces of one wall (pack/steps.py)."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import shapely

from ..terrain import Grid
from .grading import Profiles, sample_dem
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
GAP_CLEAR_M = 1.0  # a ground line this near a gap left by a crossing keeps it open
GAP_WALL_SHARE = 0.5  # (the DEM WALL_PROBE_M either side differs by this share of the wall's height)
# ... or this far apart where a bridge deck passes over the gap: the quay wall goes on under the bridge
# (the DTM has no wall under a deck). Cut there, the Náplavka wall left a 50 m bowl at the Palackého most
# bridgehead and the wall's ends rose beside the deck (user 2026-12-08)
GAP_UNDER_DECK_M = 80.0
GAP_POINT_M = 4.0  # a wall joined across such a gap gets a point this often
UNDER_DECK_MIN_M = 3.0  # the gap's chord runs at least this far under a deck
# joined walls stand on one ground, as steep as a street may be
FOOT_JUMP_M, FOOT_GRADE, FOOT_MOST_M = 1.5, 0.08, 2.5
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
# ... but a pavement this near the edge of another street, this much over or under it, has
# a wall beside it: the yard above fell over the pavement in steps (-1455, -2238, user 2026-12-29)
WALK_GAP_MIN_M, WALK_STEP_MIN_M = 0.3, 0.8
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
    done: bool = False  # already simplified (path_corners.py): not again
    # points where it stepped back from what drives past (clear_room.py), perhaps into the edge of the
    # street on its other side: the ground there goes by the wall, not by that street
    back: np.ndarray | None = None
    under: list = field(
        default_factory=list
    )  # where a road lies over its top (clear_room.py): no parapet there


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


def _gap_fill(a: Step, b: Step, dem: Grid) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Points of the wall across a long gap from a to b: its top on the ground behind it. Straight from end
    to end, a wall joined under Hlávkův most stood 3 m below the abutment, and the ground behind it with it:
    a trench across the tracks at (1141, -1163), 2026-12-24."""
    p0, g = a.xz[-1], b.xz[0] - a.xz[-1]
    length = float(np.hypot(*g))
    t = np.linspace(0.0, 1.0, max(2, int(length / GAP_POINT_M)) + 1)[1:-1]
    left = np.array([-g[1], g[0]]) / length * WALL_PROBE_M
    p = p0 + g * t[:, None]
    top = a.top[-1] + (b.top[0] - a.top[-1]) * t
    behind = sample_dem(dem, p[:, 0] + left[0], p[:, 1] + left[1])
    return p, np.fmax(top, behind), a.bottom[-1] + (b.bottom[0] - a.bottom[-1]) * t


def _join(steps: list[Step], dem: Grid | None = None, decks=None, block=None) -> list[Step]:
    """Join pieces of one wall: the end of one within JOIN_M of the start of another, both heading
    on along the gap (the upper side stays on the left). A run broke wherever the DEM or a third line
    hid the wall for a few samples, and the wall stood in fractions (user 2026-12-04). With `dem`,
    pieces up to GAP_BRIDGE_M apart are joined where the DEM shows the wall all along the gap: holes
    stayed in the Letná and the main station's walls where the finders lost them (user 2026-12-07).
    `block` (an STRtree of ground lines): the second pass, after the crossings are cut. Only gaps no line
    runs through are closed, and only where the DEM shows the wall: a path that merely bends at the
    wall's edge left a 13 m hole in the Petřín terrace (-1639, 1272; 2026-12-23)."""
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
                turn = corner and block is not None  # after the cuts the DEM must show the wall anyway
                if (cos < JOIN_COS and not turn) or (not back and g > 0.5 and ca < JOIN_COS and not corner):
                    continue
                under = (
                    decks is not None
                    and shapely.length(shapely.intersection(shapely.LineString([end, b.xz[0]]), decks))
                    >= UNDER_DECK_MIN_M
                )
                if g > GAP_BRIDGE_M and not under:
                    continue
                # walls whose feet lie at two levels are two walls: one by the tracks and one by the street
                # under their bridge became one, its foot running down through the track bed (Bubeneč,
                # user 2026-12-29)
                # (down a slope its top goes with its foot: one wall, by the Strahov gardens)
                drop, top_drop = a.bottom[-1] - b.bottom[0], a.top[-1] - b.top[0]
                most = min(FOOT_JUMP_M + FOOT_GRADE * g, FOOT_MOST_M)
                if abs(drop) > most and abs(drop - top_drop) > FOOT_JUMP_M:
                    continue
                if block is not None and (
                    g < 0.5
                    or len(
                        block.query(
                            shapely.LineString([end, b.xz[0]]).buffer(GAP_CLEAR_M), predicate="intersects"
                        )
                    )
                ):
                    continue
                if (
                    (g > JOIN_M or block is not None)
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
                fill = (np.empty((0, 2)), np.empty(0), np.empty(0))
                if under and g > JOIN_M and dem is not None:
                    fill = _gap_fill(a, b, dem)
                steps[i] = Step(
                    np.vstack([a.xz, fill[0], b.xz[keep]]),
                    np.r_[a.top, fill[1], b.top[keep]],
                    np.r_[a.bottom, fill[2], b.bottom[keep]],
                    a.source,
                    a.done or b.done,
                )
                steps[j] = None
                joined = True
                break
        steps = [s for s in steps if s is not None]
    return steps


FOOT_TOL_M = 0.2  # a simplified approach wall keeps its foot to this ...
TOP_TOL_M = 0.6  # ... and its top to this (finer, and the coping follows every tooth of the DEM)


def simplify(st: Step, tol: float) -> Step | None:
    """The wall's line simplified to `tol`. An approach wall keeps its heights: a point more wherever foot
    or top would be more than FOOT_TOL_M or TOP_TOL_M off between the line's points. By the line alone,
    the straight wall beside the ramp into the Čechův most tunnel lost every point but its ends, so its
    foot rose evenly from the road to the street over 37 m and the ground bulged 2.6 m over the lane
    (M6b miss)."""
    r = _resample(st, shapely.LineString(st.xz).simplify(tol))
    if r is None or st.source != "approach":
        return r
    line, own = shapely.LineString(r.xz), shapely.LineString(st.xz)
    cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(st.xz, axis=0).T))]
    corner = np.r_[0.0, np.cumsum(np.hypot(*np.diff(r.xz, axis=0).T))]
    s = np.unique(np.r_[shapely.line_locate_point(line, shapely.points(st.xz)), corner])
    at = shapely.line_locate_point(own, shapely.line_interpolate_point(line, s))
    top, foot = np.interp(at, cum, st.top), np.interp(at, cum, st.bottom)
    keep = np.isin(s, corner)
    while True:
        k = np.flatnonzero(keep)
        off = np.maximum(
            np.abs(np.interp(s, s[k], foot[k]) - foot) / FOOT_TOL_M,
            np.abs(np.interp(s, s[k], top[k]) - top) / TOP_TOL_M,
        )
        worst = [a + int(np.argmax(off[a : b + 1])) for a, b in zip(k[:-1], k[1:], strict=True)]
        worst = [j for j in worst if off[j] > 1.0]
        if not worst:
            break
        keep[worst] = True
    k = np.flatnonzero(keep)
    k = k[np.r_[True, np.diff(s[k]) > 0.1]]  # a point within a decimetre of the last is the same one
    xz = shapely.get_coordinates(shapely.line_interpolate_point(line, s[k]))
    return Step(xz, np.maximum(top[k], foot[k]), foot[k], st.source)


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
