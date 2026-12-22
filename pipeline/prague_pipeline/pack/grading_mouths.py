"""Tunnel mouths in the graded profiles: dips, approaches and shared mouths (pack/grading.py)."""

from __future__ import annotations

import numpy as np
import shapely
from shapely.ops import substring

from ..terrain import Grid
from .grading_base import STEP_M, sample_dem

RAIL_GRADE_MAX = 0.035  # a track never climbs faster than this towards a tunnel mouth
ROAD_GRADE_MAX = 0.08
APPROACH_M = 60.0
RAIL_LEVEL_M = 16.0  # a track runs level this far before its tunnel mouth (user, 2026-12-04) ...
RAIL_EASE_M = 16.0  # ... and eases back to its approach grade over this distance
PORTAL_APRON_M = 6.0  # graded ground past a tunnel mouth (at least one terrain cell)


def _track_from_deck(i, at_end, geoms, length, is_rail, ends, deck_ends) -> bool:
    """True if a bridge deck end lies on the track within RAIL_DIP_DECK_M of the mouth at line i's
    end (`at_end`) or start, following joined tracks (the Vyšehrad mouth's track reached its deck
    through a second short line)."""
    n = len(geoms)
    todo = [(i, at_end, RAIL_DIP_DECK_M)]
    seen = {i}
    while todo:
        j, from_end, budget = todo.pop()
        g, d = geoms[j], min(budget, float(length[j]))
        near = substring(g, g.length - d, g.length) if from_end else substring(g, 0, d)
        if len(deck_ends.query(near, predicate="dwithin", distance=1.5)):
            return True
        if budget <= length[j]:
            continue
        far = shapely.get_point(g, 0 if from_end else -1)
        for k in ends.query(far, predicate="dwithin", distance=0.5):
            m = int(k % n)
            if m not in seen and is_rail[m]:
                seen.add(m)
                todo.append((m, k >= n, budget - float(length[j])))  # entered at its end: walk from it
    return False


CARRY_M = 160.0  # an approach is followed this far over the road pieces that go on from it
CARRY_COS = 0.75  # a piece goes on when it leaves within about 40 degrees of the way the last one ran


def carry_approaches(geoms, start, count, length, h, ps, pe, is_rail, grade: float) -> int:
    """From a road tunnel's mouth the road climbs at most at `grade` until it meets the ground, also
    over the pieces of road after the first (in place; returns the pieces changed). The limit ended with
    the first line: 14 m from the Blanka mouth at Letná the next piece rode 7 m up a ridge in the DEM and
    down again behind it (user 2026-12-22: "bumpy, too low")."""
    ends = shapely.STRtree(np.concatenate([shapely.get_point(geoms, 0), shapely.get_point(geoms, -1)]))
    n = len(geoms)
    changed = 0
    for i in np.flatnonzero((ps | pe) & ~is_rail):
        for from_end in (False, True):
            if not (pe[i] if from_end else ps[i]):
                continue
            level = float(h[start[i] + (count[i] - 1 if from_end else 0)])
            todo = [(int(i), from_end, 0.0)]
            seen = {int(i)}
            while todo:
                j, rev, s0 = todo.pop()
                seg = h[start[j] : start[j] + count[j]]
                v = seg[::-1] if rev else seg
                lim = level + grade * (s0 + np.minimum(np.arange(len(v)) * STEP_M, length[j]))
                over = v > lim + 0.01
                if over.any():
                    np.minimum(v, lim, out=v)
                    changed += 1
                s1 = s0 + float(length[j])
                if (not over[-1] and s0 > 0) or s1 > CARRY_M:
                    continue
                g = geoms[j]
                far = shapely.get_point(g, 0 if rev else -1)
                out = _heading(g, not rev)
                for q in ends.query(far, predicate="dwithin", distance=0.5):
                    m, at_end = int(q % n), bool(q >= n)
                    if m in seen or is_rail[m] or ps[m] or pe[m]:
                        continue
                    # (a side street too where this one is still held down: they meet at one height)
                    if not over[-1] and float(np.dot(out, -_heading(geoms[m], at_end))) < CARRY_COS:
                        continue
                    seen.add(m)
                    todo.append((m, at_end, s1))
    return changed


def _heading(g, at_end: bool) -> np.ndarray:
    """Unit direction out of line g at its end (or start)."""
    L = float(g.length)
    a, b = (max(L - 5.0, 0.0), L) if at_end else (min(5.0, L), 0.0)
    p, q = g.interpolate(a), g.interpolate(b)
    d = np.array([q.x - p.x, q.y - p.y])
    return d / (float(np.hypot(*d)) or 1.0)


SHARED_MOUTH_M = 8.0  # a road mouth this close to a track's mouth shares its tunnel (trams in the road)


def _shared_mouths(geoms, start, count, h, ps, pe, is_rail, grade_max) -> int:
    """Road mouths no higher than the tracks entering the same tunnel (in place): the Vyšehrad road
    line, 20 m long, rose 1.6 m onto the rock at its mouth while the trams in the same tunnel stayed
    level with the embankment, and the two portals stood at different levels (user 2026-12-08)."""
    mouths = [
        (int(i), e)
        for i in np.flatnonzero(ps | pe)
        for e in (False, True)
        if (pe[i] if e else ps[i]) and count[i] >= 2
    ]

    def at(i: int, e: bool) -> tuple[shapely.Point, int]:
        return shapely.get_point(geoms[i], -1 if e else 0), int(start[i] + (count[i] - 1 if e else 0))

    rail = [at(i, e) for i, e in mouths if is_rail[i]]
    if not rail:
        return 0
    tree = shapely.STRtree([p for p, _ in rail])
    level = np.array([h[k] for _, k in rail])
    n = 0
    for i, e in mouths:
        if is_rail[i]:
            continue
        j = tree.query(at(i, e)[0], predicate="dwithin", distance=SHARED_MOUTH_M)
        if len(j):
            n += _dip(h[start[i] : start[i] + count[i]], e, float(level[j].min()), float(grade_max[i]))
    return n


HEADROOM_BEHIND_M = (6.0, 24.0)  # the ground over the tube this far past the mouth ...
HEADROOM_COVER_M = 0.5  # ... stands at least the opening's height and this above the mouth's level
RAIL_DIP_DECK_M = 40.0  # no track dips at a mouth its line reaches from a deck end within this
DIP_MAX_M = 5.0  # a mouth is lowered at most this much (more: a tunnel tag starting in an open trough)


def _headroom(g, at_end: bool, dem: Grid, rail: bool) -> float:
    """Highest level of a tunnel mouth at the end of line `g` (m): the opening fits under the ground
    over the tube behind it. On flat ground the profile drapes on the surface, so the Těšnov tunnel's
    mouth stood at street level and its headwall and backfill rose 5 m over the junction it runs
    under (user 2026-12-07). Hillside tunnels have high ground behind: no limit."""
    from .portals import DECK_M, HEIGHT, KIND_RAIL, KIND_ROAD, MIN_OPEN

    L = float(shapely.length(g))
    if L < 2.0:
        return float("inf")
    a, b = (L, L - 1.0) if at_end else (0.0, 1.0)
    p0, p1 = shapely.line_interpolate_point(g, a), shapely.line_interpolate_point(g, b)
    dx, dz = shapely.get_x(p0) - shapely.get_x(p1), shapely.get_y(p0) - shapely.get_y(p1)
    dl = float(np.hypot(dx, dz)) or 1.0
    s = np.arange(HEADROOM_BEHIND_M[0], HEADROOM_BEHIND_M[1] + 0.1, 2.0)
    over = sample_dem(dem, shapely.get_x(p0) + dx / dl * s, shapely.get_y(p0) + dz / dl * s)
    if not np.isfinite(over).any():
        return float("inf")
    clear = MIN_OPEN[KIND_RAIL] + DECK_M if rail else HEIGHT[KIND_ROAD] + HEADROOM_COVER_M
    return float(np.nanmin(over)) - clear


def _dip(seg: np.ndarray, at_end: bool, cap: float, grade: float) -> bool:
    """The profile no higher than `cap` at the mouth, falling to it at most at `grade` (in place);
    True if it was lowered."""
    v = seg[::-1] if at_end else seg  # v[0] is the mouth
    cap = max(cap, float(v[0]) - DIP_MAX_M)
    if v[0] <= cap:
        return False
    lim = cap + grade * STEP_M * np.arange(len(v))
    np.minimum(v, lim, out=v)
    return True


def _approach(seg: np.ndarray, at_end: bool, grade: float, flat: bool = False) -> None:
    """Approach to a tunnel mouth (in place): the DEM there is the hill over the tunnel, so the profile
    rose up the slope; from APPROACH_M before the mouth it may only climb at the line's grade limit,
    so the track runs on at its approach grade into a cutting."""
    v = seg[::-1] if at_end else seg  # v[0] is the mouth
    n = len(v)
    k = min(n - 1, int(APPROACH_M / STEP_M))
    ref = v[k]
    for j in range(k - 1, -1, -1):
        v[j] = min(v[j], ref + grade * (k - j) * STEP_M)
    if flat:  # tracks: level into the portal, so the rails inside the tube run flat
        a, b = int(RAIL_LEVEL_M / STEP_M), int((RAIL_LEVEL_M + RAIL_EASE_M) / STEP_M)
        for j in range(1, min(n, b)):
            t = 0.0 if j <= a else (j - a) / (b - a)
            v[j] = v[0] + (v[j] - v[0]) * t
