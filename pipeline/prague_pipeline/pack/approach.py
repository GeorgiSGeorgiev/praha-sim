"""Retaining walls along a tunnel approach (terrain steps, pack/steps.py).

A track or road dipping into a tunnel runs in a cutting below the ground beside it. Without walls the
terrain sloped from the street down to the track over a 5 m cell: the streets beside the Těšnov tram
underpass dipped 3-5 m at the mouths and the trams rode on folds of the slope (user 2026-12-08). Each
side of the approach gets a wall at the opening's edge from behind the headwall out to where the track
comes up within APPROACH_MIN_DROP_M of the ground beside it; the cutting between the walls is the
track's own level and the streets keep theirs (portals.trenches stays inside the walls).
"""

from __future__ import annotations

import numpy as np
import shapely
from shapely.ops import substring

from ..terrain import Grid
from .approach_joins import beside_level
from .grading import STEP_M, Profiles, sample_dem
from .portals import same_opening

APPROACH_MAX_M = 90.0  # walls run at most this far out from the mouth
APPROACH_MIN_DROP_M = 0.5  # ... and end where the track is less than this below the ground beside
WALL_IN_M = 0.3  # the wall stands this far outside the opening's edge
GROUND_PROBE_M = 3.0  # the ground beside: sampled this far outside the wall
BEHIND_M = 6.0  # the wall starts this far behind the headwall (no uncut end cell at the joint)
MOUTH_LINE_M = 3.0  # the approach line ends this close to the mouth
SHARED_MAX_M = 6.0  # a line entering the same mouth widens the cutting by at most this past the opening
CENTRE_MIN_M = 0.3  # a line this far off the portal's centre: walls and floor follow the centre
NEIGHBOUR_M = 25.0  # no wall on the side of another mouth this close (twin tubes share a cutting)


def _line_at(p, P: Profiles) -> tuple[int, bool] | None:
    """The graded line of the portal's own kind ending at its mouth, and whether it starts there."""
    pt = shapely.Point(p.x, p.z)
    i = P.tree.query(pt, predicate="dwithin", distance=MOUTH_LINE_M)
    rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
    i = i[rail[i] == (p.kind == 1)]
    best = None
    for j in i:
        g = P.geoms[j]
        for at_start, e in ((True, 0), (False, -1)):
            d = pt.distance(shapely.get_point(g, e))
            if d <= MOUTH_LINE_M and (best is None or d < best[0]):
                best = (d, int(j), at_start)
    return None if best is None else best[1:]


def find(portals: list, P: Profiles | None, dem: Grid):
    """(steps, corridors): approach walls (as (xz, top, bottom) arrays, upper side on the left) and the
    ground each approach owns (no other wall stands in it). Marks each walled portal `walled`."""
    out, corridors = [], []
    if P is None or not portals:
        return out, corridors
    ok = [p for p in portals if np.isfinite(p.track)]
    for p in ok:
        hit = _line_at(p, P)
        if hit is None:
            continue
        i, at_start = hit
        g = P.geoms[i]
        L = g.length
        n = int(P.count[i])
        hs = P.h[P.start[i] : P.start[i] + n]
        s = np.arange(0.0, min(L, APPROACH_MAX_M) + 1e-6, STEP_M)
        if len(s) < 3:
            continue
        k = np.clip(np.rint((s if at_start else L - s) / STEP_M).astype(np.int64), 0, n - 1)
        hp = hs[k]
        pos = s if at_start else L - s
        q = shapely.line_interpolate_point(g, pos)
        q2 = shapely.line_interpolate_point(g, np.clip(pos + (0.5 if at_start else -0.5), 0, L))
        q1 = shapely.line_interpolate_point(g, np.clip(pos - (0.5 if at_start else -0.5), 0, L))
        tx, tz = shapely.get_x(q2) - shapely.get_x(q1), shapely.get_y(q2) - shapely.get_y(q1)
        tl = np.hypot(tx, tz)
        tl[tl == 0] = 1.0
        tx, tz = tx / tl, tz / tl  # outward along the approach
        nx, nz = -tz, tx  # its left
        qx, qz = shapely.get_x(q), shapely.get_y(q)
        # the line's offset from the portal's centre at the mouth (> 0: on its left looking out): a
        # portal over several tracks is centred between them, and walls laid out from one track stood
        # inside the opening on one side, ground sloping across it (main station, Těšnov, user 2026-12-08)
        lat0 = float((qx[0] - p.x) * p.dz - (qz[0] - p.z) * p.dx)
        rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
        mouth = shapely.Point(p.x, p.z)
        others = [
            j
            for j in P.tree.query(mouth, predicate="dwithin", distance=p.half + 1.0)
            if j != i
            and rail[j] == rail[i]
            and min(shapely.distance(shapely.get_point(P.geoms[j], e), mouth) for e in (0, -1))
            <= p.half + 1.0
        ]
        # ... only where several graded lines of its kind enter it: a single track in an opening widened
        # by a stub stood 1.8 m off centre, its wall 3 m from it, and the Těšnov trams humped 1.3 m
        if not others:
            lat0 = 0.0
        centre = g
        if abs(lat0) > CENTRE_MIN_M:
            centre = shapely.offset_curve(g, -lat0 if at_start else lat0)
            if centre.is_empty or centre.geom_type != "LineString":
                centre = g
        Lc = centre.length
        # other lines entering the same mouth (a service road beside the Těšnov trams ran on the wall
        # line, half in the cutting: a 3.4 m jump along it, user 2026-12-08): the wall stands past them
        mouth = shapely.Point(p.x, p.z)
        shared = []
        for j in P.tree.query(mouth, predicate="dwithin", distance=p.half + 1.0):
            if j == i:
                continue
            gj = P.geoms[j]
            for e in (0, -1):
                end = shapely.get_point(gj, e)
                if end.distance(mouth) <= p.half + 1.0:
                    shared.append((end.x - p.x, end.y - p.z, float(P.half[j])))
        sides = 0
        p.wall_sides = ()
        p.wall_offs = ()
        p.wall_starts = ()
        p.wall_lines = ()
        p.wall_off = p.half + WALL_IN_M
        offs = []
        for sgn in (1.0, -1.0):
            # twin tubes: no wall between the mouths (their median is cut at track level)
            side_x, side_z = p.dz * sgn, -p.dx * sgn  # this side's normal at the mouth
            off = p.half + WALL_IN_M
            for ex, ez, hj in shared:
                lat = ex * side_x + ez * side_z
                if lat > 0:
                    off = max(off, lat + hj + WALL_IN_M)
            off = min(off, p.half + SHARED_MAX_M)
            if any(
                0 < np.hypot(o.x - p.x, o.z - p.z) < NEIGHBOUR_M
                and (o.x - p.x) * side_x + (o.z - p.z) * side_z > 0
                for o in ok
                if o is not p and not same_opening(p, o)
            ):
                continue
            wx, wz = qx + nx * (sgn * off - lat0), qz + nz * (sgn * off - lat0)
            top = sample_dem(
                dem, qx + sgn * nx * (off + GROUND_PROBE_M), qz + sgn * nz * (off + GROUND_PROBE_M)
            )
            # the street or path beside it, where the DEM shows only the cutting's slope
            args = (wx, wz, sgn * nx, sgn * nz, hp)
            top = np.fmax(top, np.fmax(beside_level(P, *args, skip=i), beside_level(P.paths, *args)))
            drop = top - hp
            run = np.flatnonzero(~(drop >= APPROACH_MIN_DROP_M))
            end = int(run[run > 0][0]) if (run > 0).any() else len(s)
            if end < 2:
                continue
            bx = p.x + p.dx * np.array([BEHIND_M, 0.9]) + side_x * off
            bz = p.z + p.dz * np.array([BEHIND_M, 0.9]) + side_z * off
            xz = np.vstack([np.column_stack([bx, bz]), np.column_stack([wx[:end], wz[:end]])])
            tp = np.r_[p.top, p.top, np.maximum(top[:end], hp[:end])]
            bt = np.r_[p.top, p.top, hp[:end]]
            if sgn < 0:  # walking inward: the ground beside (upper side) on the left
                xz, tp, bt = xz[::-1], tp[::-1], bt[::-1]
            out.append((xz, tp, bt))
            sides += 1
            offs.append(off)
            p.wall_sides += (sgn,)
            p.wall_offs += (off,)
            p.wall_starts += ((float(bx[0]), float(bz[0])),)
            reach = float(s[end - 1])
            part = substring(centre, 0, reach) if at_start else substring(centre, Lc - reach, Lc)
            corridors.append(shapely.buffer(part, off + 1.0, cap_style="flat"))
            if p.floor is None or p.floor[3] < reach:  # the cutting's floor: the track's profile
                cs = min(float(s[-1]), Lc)
                whole = (
                    substring(centre, 0, cs) if at_start else shapely.reverse(substring(centre, Lc - cs, Lc))
                )
                p.floor = (whole, s, hp, reach, max(float(P.half[i]), p.half) + 0.2)
        # a narrow trench only between two walls (twin tubes wall their outer sides only: their trench
        # stays a cell wide, the Sparta mouths drawn 0.6 m off with one)
        p.walled = sides == 2
        if offs:
            p.wall_off = min(offs)
    return out, corridors
