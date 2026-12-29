"""Terraced terrain beside terrain steps (pack/steps.py)."""

from __future__ import annotations

import numpy as np
import shapely

from .grading import STEP_M
from .step_core import (
    ACROSS_OWN_M,
    CUT_END_M,
    END_TAPER_MIN_M,
    FREE_END_M,
    GRADER_M,
    LEDGE_CELLS,
    OWN_BAND_M,
    PAST_END_M,
    ROAD_BAND_M,
    SIDE_BY_HEIGHT,
    TERRACE_CELLS,
    TERRACE_FLAT_CELLS,
    TERRACE_FLAT_MIN_M,
    TERRACE_MAX_M,
    TERRACE_MIN_M,
    Step,
    _dirs,
)

NO_STEP_M = 0.1  # an approach wall starts with no height at the headwall
BACK_M = 6.0  # ground this near where a wall stepped back (Step.back): a cell of the grid and a little
# a vertex in a line's band or beside it (between two tracks), this near its level, stays there
OWN_LEVEL_M, BED_M = 0.4, 3.75
HOLD_FULL_WGT = 0.25  # from this share of the terrace on, no side crosses the wall's other level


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
            full = top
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
                if st.back is not None and len(st.back):
                    here = shapely.distance(pts[v], shapely.multipoints(st.back)) <= BACK_M
                    own &= ~(here & (line_upper != upper))
                lh = self._level(li, t_on)
                own_upper = np.where(np.isnan(lh), upper ^ flip, np.abs(lh - full) < np.abs(lh - bottom))
                # elsewhere the height decides only when the grading line shares the vertex's side (a
                # curled step end); with the line across the wall or none near, the geometry decides
                # and only when the vertex's height is that line's level (the line graded it): a path
                # 15 m off did not, the 2 m DEM smeared a quay's top past the wall line (-950, 2599)
                graded_by = np.isnan(lh) | (np.abs(h[v] - lh) < SIDE_BY_HEIGHT * dh)
                flip = np.where(own, own_upper != upper, found & flip & (line_upper == upper) & graded_by)
            by_line = upper  # (the side as drawn, whichever level it is given)
            upper = np.where(flip, ~upper, upper)
            # each side level with the wall's top or foot, then eased back to the ground
            flat = min(max(TERRACE_FLAT_CELLS * cell, TERRACE_FLAT_MIN_M), TERRACE_MAX_M / 2)
            t = np.clip((d_of[v] - flat) / max(reach - flat, 1e-6), 0.0, 1.0)
            wgt = 1.0 - t * t * (3.0 - 2.0 * t)
            # (the taper holds the wall back, not the ground: where the upper side is high by itself up to
            # the wall's end, it stays. A street behind the end of the main station's wall fell 14 m into
            # a slot, 1117, 685; found from the user's report of 2026-12-23)
            target = np.where(upper, np.maximum(top, np.minimum(h[v], full)), bottom)
            new = h[v] * (1.0 - wgt) + target * wgt
            # never across the wall: the upper side stays above the foot, the lower below the top
            # (fading out with the terrace: held in full to the edge of its reach, a point 30 m from the
            # tram tunnel's approach wall fell 10 m, a pit in the station's tracks, 1177, 212; 2026-12-23)
            held = np.where(upper, np.maximum(new, bottom + 0.5 * (top - bottom)), np.minimum(new, top))
            new = new + (held - new) * np.minimum(wgt / HOLD_FULL_WGT, 1.0)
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
            # (no wall here: only the ground right at its line, a cutting's edge, follows it)
            new = np.where((full - bottom < NO_STEP_M) & (d_of[v] > LEDGE_CELLS * cell), h[v], new)
            # the ground under a street, a track or a path is that line's: the wall's foot, smoothed along it
            # from the yard down to the street under the bridge, drew humps and dips of 1-2 m into the tracks
            # beside it (Bubeneč, user 2026-12-29)
            if self.lines is not None:
                bed = found & ~past & (dist <= self.half[li] + BED_M)
                graded = bed & (line_upper == by_line) & (np.abs(h[v] - lh) < OWN_LEVEL_M)
                new = np.where(graded, h[v], new)
            changed += int((np.abs(new - h[v]) > 0.01).sum())
            h[v] = new
        return changed


def terrace_of(step_list: list[Step], profiles) -> Terrace:
    """The terrace of these steps, with the graded lines and footpaths that own ground beside them."""
    paths = profiles.paths
    return Terrace(
        step_list,
        np.concatenate([profiles.geoms, paths.geoms]),
        np.concatenate([profiles.half, paths.half]),
        np.concatenate([profiles.rail, np.zeros(len(paths), dtype=bool)]),
        (
            np.concatenate([profiles.start, paths.start + len(profiles.h)]),
            np.concatenate([profiles.count, paths.count]),
            np.concatenate([profiles.h, paths.h]),
            STEP_M,
        ),
    )
