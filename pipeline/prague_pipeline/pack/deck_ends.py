"""Where a bridge deck meets the ground: the height of its land ends and the graded lines easing into it.

A land end (lines.bridge_heights) takes the DEM at the point where the OSM bridge way ends. Often that
point lies at the foot of a quay wall or an abutment: the Výtoň railway bridge ends 10 m short of the
Smíchov embankment, where the DEM is the riverside path (189 m) and the track 10 m on is at 197 m. The
deck was pinned to 189.6 m there, so with the IPR deck fit (pack/deck_surface.py) it dropped 8 m in
its last 27 m: a hill down to the water (user 2026-12-03).

- `probe_land_ends`: a loose end (no ground line continues from it) lying on the deck beside another
  member of its group is no land end (a track piece on the Negrelli viaduct whose ends meet nothing
  pulled the deck down to the street mid-viaduct); a land end whose graded ground line (road or track)
  rises sharply just past it (more than PROBE_RISE_M within PROBE_M) takes the height at the top, and
  a slab's plane (lines.fit_plane) is fitted again through its raised ends.
- `model_land_ends`: a land end a little off IPR's 3D deck takes the deck's height when the ground line
  going on agrees with it (a DEM dip at the edge of a cutting).
- `meet_deck_ends`: graded ground lines at a deck end ease into the deck's height along the connected
  ground network at the line's grade limit (an embankment ramp, no step), the way
  grading.meet_slab_decks does for slab decks.
"""

from __future__ import annotations

import heapq

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from . import flatten, grading
from . import lines as ln
from .deck_surface import river_groups

PROBE_M = np.array([3.0, 6.0, 9.0, 12.0, 15.0])  # samples along the ground line past a land end
PROBE_RISE_M = 2.5  # a rise of more than this within 15 m is a wall or an abutment edge, not a street
SLAB_PROBE_RISE_M = 0.5  # a slab end (a bridge over a street) sits in the cutting: take the bank top
JOIN_M = 0.5
RAIL_GRADE = 0.035
ROAD_GRADE = 0.08
RAMP_MAX_M = 250.0
BESIDE_M = 8.0  # a path's land end this close to its bridge's street or track end lies on the same abutment
BESIDE_LOW_M = 1.0  # ... and is level with it, unless it is less than this lower
LOOSE_GAP_M = 4.0  # a loose end this close to another deck of its group lies on the bridge


def _drop_loose_ends(lines: pd.DataFrame, bh: ln.BridgeHeights) -> list:
    """Remove land ends no ground line continues from that lie on the deck beside another member."""
    kind = lines["kind"].to_numpy()
    geoms = lines["geometry"].to_numpy()
    bridge = lines["bridge"].to_numpy(dtype=bool)
    ground = np.flatnonzero(np.isin(kind, (ln.KIND_ROAD, ln.KIND_RAIL)) & ~bridge)
    heads = shapely.STRtree(
        np.concatenate([shapely.get_point(geoms[ground], 0), shapely.get_point(geoms[ground], -1)])
    )
    dropped = []
    for gid, (pts, hs) in list(bh.ends.items()):
        if gid in bh.planes or len(pts) < 3:
            continue
        mg = geoms[np.flatnonzero(bh.group == gid)]
        keep = np.ones(len(pts), dtype=bool)
        for j, p in enumerate(pts):
            pt = shapely.Point(p)
            if len(heads.query(pt, predicate="dwithin", distance=JOIN_M)):
                continue
            d = shapely.distance(mg, pt)
            if (d[d >= 0.2] < LOOSE_GAP_M).any():
                keep[j] = False
        if 2 <= keep.sum() < len(pts):
            bh.ends[gid] = (pts[keep], hs[keep])
            dropped += [[round(float(x)), round(float(z))] for x, z in pts[~keep]]
    return dropped


def _beyond(p: np.ndarray, members: np.ndarray) -> np.ndarray | None:
    """Points PROBE_M past a land end `p`, straight on along the deck line that ends there."""
    for g in members:
        c = shapely.get_coordinates(g)
        if len(c) < 2:
            continue
        for end, prev in ((c[0], c[1]), (c[-1], c[-2])):
            if np.hypot(*(end - p)) < JOIN_M:
                d = end - prev
                n = float(np.hypot(*d))
                if n > 1e-6:
                    return end + np.outer(PROBE_M, d / n)
    return None


def _graded(lines: pd.DataFrame) -> np.ndarray:
    kind = lines["kind"].to_numpy()
    cls = lines["cls"].to_numpy()
    return ~lines["bridge"].to_numpy(dtype=bool) & (
        ((kind == ln.KIND_ROAD) & (cls <= grading.GRADE_MAX_ROAD_CLASS)) | (kind == ln.KIND_RAIL)
    )


def _paths_beside(bh: ln.BridgeHeights, graded_heads: shapely.STRtree) -> list:
    """A path's end beside the roadway's end of the same bridge takes its height (in place): the footway of
    the Krejcárek bridge began on the slope below the abutment, 4 m under the roadway 6 m beside it."""
    raised = []
    for gid, (pts, hs) in bh.ends.items():
        if gid in bh.planes or len(pts) < 2:
            continue
        graded = np.zeros(len(pts), dtype=bool)
        graded[graded_heads.query(shapely.points(pts), predicate="dwithin", distance=JOIN_M)[0]] = True
        for j in np.flatnonzero(~graded) if graded.any() else ():
            d = np.where(graded, np.hypot(*(pts - pts[j]).T), np.inf)
            k = int(np.argmin(d))
            if d[k] <= BESIDE_M and hs[k] - hs[j] > BESIDE_LOW_M:
                raised.append([round(float(v), 1) for v in (*pts[j], hs[k] - hs[j])])
                hs[j] = hs[k]
    return raised


def probe_land_ends(
    lines: pd.DataFrame, bh: ln.BridgeHeights, dem: Grid, water: np.ndarray | None = None
) -> dict:
    """Raise land ends at the foot of a wall to the top of it (in place, before the deck fit). On a
    river bridge (one crossing `water`) an end no graded line goes on from is probed straight on."""
    counts: dict = {"land_ends_raised": 0, "land_ends_raised_x_z_m": [], "land_ends_probed_straight_on": 0}
    loose = _drop_loose_ends(lines, bh) if bh.ends else []
    counts["loose_ends_dropped"] = len(loose)
    counts["loose_ends_x_z"] = loose[:20]
    rows = np.flatnonzero(_graded(lines))
    if not len(rows) or not bh.ends:
        return counts
    all_geoms = lines["geometry"].to_numpy()
    geoms = all_geoms[rows]
    heads = np.concatenate([shapely.get_point(geoms, 0), shapely.get_point(geoms, -1)])
    from_end = np.concatenate([np.zeros(len(rows), dtype=bool), np.ones(len(rows), dtype=bool)])
    tree = shapely.STRtree(heads)
    refit: set[int] = set()
    rivers = river_groups(lines, bh, water)
    for gid, (pts, hs) in bh.ends.items():
        if not len(pts):
            continue
        members = None
        for j, p in enumerate(pts):
            hit = tree.query(shapely.Point(p), predicate="dwithin", distance=JOIN_M)
            here = float(grading.sample_dem(dem, p[:1], p[1:])[0])
            top = here
            if not len(hit):
                if gid not in rivers:
                    continue
                # no graded street or track goes on from it (a footbridge, a passage through a bridge
                # tower): probe straight on past the deck's end instead. Charles Bridge ended on the
                # embankment road under its first arch (188 m), Křižovnické náměstí beyond the Old Town
                # Bridge Tower is at 193 m, and the deck fell 9 m in its last 26 m (user 2026-12-04)
                if members is None:
                    members = all_geoms[bh.group == gid]
                q = _beyond(p, members)
                if q is None:
                    continue
                v = grading.sample_dem(dem, q[:, 0], q[:, 1])
                if np.isfinite(v).any():
                    top = max(top, float(np.nanmax(v)))
                    counts["land_ends_probed_straight_on"] += 1
            for k in hit.tolist():
                g = geoms[k % len(rows)]
                s = np.minimum(PROBE_M, g.length)
                if from_end[k]:
                    s = g.length - s
                q = shapely.line_interpolate_point(g, s)
                v = grading.sample_dem(dem, shapely.get_x(q), shapely.get_y(q))
                if np.isfinite(v).any():
                    top = max(top, float(np.nanmax(v)))
            rise = SLAB_PROBE_RISE_M if gid in bh.planes else PROBE_RISE_M
            if np.isfinite(here) and top - here > rise and top + ln.BRIDGE_CLEARANCE > hs[j]:
                up = round(float(top + ln.BRIDGE_CLEARANCE - hs[j]), 1)
                counts["land_ends_raised_x_z_m"].append([round(float(p[0])), round(float(p[1])), up])
                hs[j] = top + ln.BRIDGE_CLEARANCE
                counts["land_ends_raised"] += 1
                if gid in bh.planes:
                    refit.add(gid)
    counts["path_ends_raised_x_z_m"] = _paths_beside(bh, tree)
    # a slab's plane goes through its ends: the station throat over Seifertova tilted 10 % across the
    # tracks (ends at 203.5 m in the street cutting, the tracks at 210 m), and every track ribbon, level
    # across its width, stood a step above its neighbour (user 2026-12-03)
    kind = lines["kind"].to_numpy()
    for gid in refit:
        pts, hs = bh.ends[gid]
        mem = bh.group == gid
        grade = ln.RAIL_SLAB_GRADE if (kind[mem] == ln.KIND_RAIL).all() else None
        bh.planes[gid] = ln.fit_plane(all_geoms[mem], pts, hs, dem, grade)
    counts["slab_planes_refit"] = len(refit)
    counts["land_ends_raised_x_z_m"] = counts["land_ends_raised_x_z_m"][:20]
    return counts


MODEL_END_RISE_M = 3.0  # IPR's deck this far over a land end's height: the deck goes on, no land end
MODEL_END_MATCH_M = 2.5  # ...at the height the group's other ends give it there (not a deck above it)


LAND_END_TOL_M = 0.4  # IPR's deck within this of a land end: nothing to correct
LAND_END_GROUND_M = 0.8  # the ground line past the end is this near IPR's deck somewhere in PROBE_M


def model_land_ends(
    lines: pd.DataFrame, bh: ln.BridgeHeights, dem: Grid, surf, water: np.ndarray | None = None
) -> dict:
    """Land ends off IPR's 3D deck by less than a wall take its height, when the ground line going on
    agrees (in place, before the deck fit). At the edge of a cutting the DEM dips under the deck's last
    metre: the ramp onto Hlávkův most ended 1.3 m under the deck and 2.4 m over the drawn ground, a
    break in the road (user 2026-12-22)."""
    from .deck_surface import deck_at

    counts: dict = {"land_ends_on_model": 0, "land_ends_on_model_x_z_m": []}
    rows = np.flatnonzero(_graded(lines))
    if not len(surf) or not len(rows):
        return counts
    geoms = lines["geometry"].to_numpy()[rows]
    heads = np.concatenate([shapely.get_point(geoms, 0), shapely.get_point(geoms, -1)])
    tree = shapely.STRtree(heads)
    rivers = river_groups(lines, bh, water)
    moved = []
    for gid, (pts, hs) in bh.ends.items():
        if gid in bh.planes or not len(pts):
            continue
        ipr = deck_at(surf, pts, hs, water, dem, gid in rivers)
        off = np.abs(ipr - hs)
        for j in np.flatnonzero(np.isfinite(ipr) & (off > LAND_END_TOL_M) & (off < MODEL_END_RISE_M)):
            agrees = False
            for k in tree.query(shapely.Point(pts[j]), predicate="dwithin", distance=JOIN_M).tolist():
                g = geoms[k % len(rows)]
                s = PROBE_M[PROBE_M <= g.length]
                q = shapely.line_interpolate_point(g, g.length - s if k >= len(rows) else s)
                v = grading.sample_dem(dem, shapely.get_x(q), shapely.get_y(q)) + ln.BRIDGE_CLEARANCE
                agrees |= bool((np.abs(v - ipr[j]) < LAND_END_GROUND_M).any())
            if agrees:
                moved.append(
                    [round(float(pts[j, 0])), round(float(pts[j, 1])), round(float(ipr[j] - hs[j]), 1)]
                )
                hs[j] = ipr[j]
    counts["land_ends_on_model"] = len(moved)
    counts["land_ends_on_model_x_z_m"] = sorted(moved, key=lambda r: -abs(r[2]))[:30]
    return counts


def lift_model_ends(
    lines: pd.DataFrame, bh: ln.BridgeHeights, dem: Grid, surf, water: np.ndarray | None = None
) -> dict:
    """Land ends under IPR's 3D deck take the deck's height (in place, before the deck fit). A way of the
    Holešovice railway bridge ends mid-river and pulled the deck 13 m down to the water twice; a path of
    Hlávkův most ending on another one over the embankment road made a 5 m V, and the ramp from Těšnov
    up to Wilsonova ended on the street under it and fell 4 m into its junction (user 2026-12-17)."""
    from .deck_surface import deck_at

    counts: dict = {"model_ends_lifted": 0, "model_ends_x_z_m": []}
    if not len(surf):
        return counts
    rivers = river_groups(lines, bh, water)

    def idw(pts: np.ndarray, hs: np.ndarray, j: int, use: np.ndarray) -> float:
        d = np.maximum(np.hypot(*(pts[use] - pts[j]).T), 0.01)
        return float((hs[use] / d).sum() / (1.0 / d).sum())

    for gid, (pts, hs) in bh.ends.items():
        if gid in bh.planes or len(pts) < 2:
            continue
        river = gid in rivers
        idx = np.arange(len(pts))
        # suspects first, then each judged against the ends that are not: two ends mid-river 60 m
        # apart each held the other's estimate down
        model = np.full(len(pts), np.nan)
        for j in idx:
            est = idw(pts, hs, j, idx != j)
            model[j] = deck_at(surf, pts[j : j + 1], np.array([est]), water, dem, river)[0]
        suspect = np.isfinite(model) & (model - hs > MODEL_END_RISE_M)
        if not suspect.any() or suspect.all():
            continue
        lifted = hs.copy()
        for j in np.flatnonzero(suspect):
            est = idw(pts, hs, j, ~suspect)
            ipr = float(deck_at(surf, pts[j : j + 1], np.array([est]), water, dem, river)[0])
            if np.isfinite(ipr) and ipr - hs[j] > MODEL_END_RISE_M and abs(ipr - est) < MODEL_END_MATCH_M:
                counts["model_ends_x_z_m"].append(
                    [round(float(pts[j, 0])), round(float(pts[j, 1])), round(ipr - float(hs[j]), 1)]
                )
                lifted[j] = ipr
                counts["model_ends_lifted"] += 1
        hs[:] = lifted
    counts["model_ends_x_z_m"] = counts["model_ends_x_z_m"][:30]
    return counts


def meet_deck_ends(P: grading.Profiles | None, lines: pd.DataFrame, bh: ln.BridgeHeights, dem: Grid) -> dict:
    """Graded lines touching a (non-slab) deck end ease into its height (in place on P.h)."""
    counts = {"deck_ends_met": 0, "deck_end_gap_max_m": 0.0}
    if P is None or not len(P):
        return counts
    rows = np.flatnonzero(lines["bridge"].to_numpy(dtype=bool) & (bh.group >= 0))
    rows = rows[~np.isin(bh.group[rows], list(bh.planes)) & ~np.isin(rows, list(bh.hung))]
    if "deck_drop" in lines:
        rows = rows[~lines["deck_drop"].to_numpy(dtype=bool)[rows]]
    if not len(rows):
        return counts
    geoms = lines["geometry"].to_numpy()
    ends = np.concatenate([shapely.get_point(geoms[rows], 0), shapely.get_point(geoms[rows], -1)])
    end_rows = np.concatenate([rows, rows])
    tree = shapely.STRtree(ends)
    rail = P.rail if P.rail is not None else np.zeros(len(P), dtype=bool)
    keys = [
        (grading._end_key(shapely.get_point(g, 0)), grading._end_key(shapely.get_point(g, -1)))
        for g in P.geoms
    ]
    at_node: dict[tuple[tuple[float, float], bool], list[int]] = {}
    for i, (ka, kb) in enumerate(keys):
        at_node.setdefault((ka, bool(rail[i])), []).append(i)
        at_node.setdefault((kb, bool(rail[i])), []).append(i)
    sources = []
    gaps: list[tuple] = []
    for i, g in enumerate(P.geoms):
        for at_end in (False, True):
            p = shapely.get_point(g, -1 if at_end else 0)
            hit = tree.query_nearest(p, max_distance=grading.DECK_JOIN_M)
            if not len(hit):
                continue
            row = int(end_rows[int(hit[0])])
            if not grading.continues_deck(P, i, at_end, lines, row):
                continue
            target = float(bh.heights(row, np.array([[p.x, p.y]]), dem)[0])
            seg = P.h[P.start[i] : P.start[i] + P.count[i]]
            v0 = float(seg[-1] if at_end else seg[0])
            if np.isfinite(target) and np.isfinite(v0):
                grading.add_apron(P, p.x, p.y, target, float(P.half[i]))
            if np.isfinite(target) and np.isfinite(v0) and abs(target - v0) > 0.05:
                sources.append((i, int(at_end), target, target - v0))
                gaps.append((round(abs(target - v0), 1), round(p.x), round(p.y), row, round(target, 1)))
    # each line takes the largest rise and the largest drop any deck end asks of it, fading from the gap
    # at the deck end to nothing over the ramp. Not an absolute envelope (deck height minus the grade
    # times the distance): on a line steeper than the grade it lifted everything below the deck, the
    # Petřín funicular by 40 m (user 2026-12-07)
    up: dict[int, np.ndarray] = {}
    down: dict[int, np.ndarray] = {}
    for i0, e0, target, delta in sources:
        grade = RAIL_GRADE if rail[i0] else ROAD_GRADE
        ramp = min(abs(delta) / grade, RAMP_MAX_M)
        sign = 1.0 if delta > 0 else -1.0
        done: set[tuple[int, int]] = set()
        heap = [(0.0, i0, e0)]
        while heap:
            d, i, e = heapq.heappop(heap)
            if d >= ramp or (i, e) in done:
                continue
            done.add((i, e))
            n, length = int(P.count[i]), float(P.length[i])
            s = np.minimum(np.arange(n) * grading.STEP_M, length)
            dist = d + (length - s if e else s)
            off = delta * np.clip(1.0 - dist / ramp, 0.0, 1.0)
            # ...but never past the line at the grade from the deck end: a track already at the deck's
            # level took the whole 5.4 m gap of a piece dipping at the abutment beside it, and rose
            # 5 m over the track bed at Smíchov (user 2026-12-17)
            h = P.h[P.start[i] : P.start[i] + n]
            if sign > 0:
                off = np.minimum(off, np.maximum(target - grade * dist - h, 0.0))
            else:
                off = np.maximum(off, np.minimum(target + grade * dist - h, 0.0))
            if sign > 0:
                up[i] = np.maximum(up.get(i, np.zeros(n)), off)
            else:
                down[i] = np.minimum(down.get(i, np.zeros(n)), off)
            far = d + length
            other = keys[i][0 if e else 1]
            if far < ramp:
                for j in at_node.get((other, bool(rail[i])), []):
                    if j != i:
                        heapq.heappush(heap, (far, j, 0 if keys[j][0] == other else 1))
        counts["deck_ends_met"] += 1
        counts["deck_end_gap_max_m"] = max(counts["deck_end_gap_max_m"], round(abs(delta), 2))
    # the largest gaps a ramp closes: [m, x, z, deck line row, deck height]
    counts["deck_end_gaps_m_x_z_row_h"] = [list(g) for g in sorted(gaps, reverse=True)[:15]]
    tol = getattr(P, "flat_tol", None)
    counts["deck_end_lines_evened"] = 0
    for i in set(up) | set(down):
        seg = P.h[P.start[i] : P.start[i] + int(P.count[i])]
        seg += up.get(i, 0.0) + down.get(i, 0.0)
        # a street eased into a deck end runs on an even grade again: the ramp's fade left a 2 m dip
        # behind the junction with the Těšnov ramp (user 2026-12-17)
        if tol is not None and np.isfinite(tol[i]):
            counts["deck_end_lines_evened"] += flatten.flatten(seg, grading.STEP_M, float(tol[i]))
    return counts
