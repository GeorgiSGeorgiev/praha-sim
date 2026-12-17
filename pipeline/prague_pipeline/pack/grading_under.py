"""Roads over an underpass tube: raised and kept on their own level (pack/grading.py)."""

from __future__ import annotations

import numpy as np
import shapely

from .grading_base import FLAT_CELLS, FLAT_MAX_M, STEP_M, Profiles, profile_height
from .grading_decks import APRON_BLEND_CELLS, APRON_EXTRA_M

# Roads at an underpass (a tube under the streets, pack/portals.py Portal.under; the tram underpass at
# Těšnov, user 2026-12-08: "the road on the upper level is still very humpy ... should lay on the level
# above the top of the tunnel section and should be flat"). The street behind the north tram mouth was
# graded 2.7 m under the tube's crown, so the terrace behind the headwall (at its top) and the street's
# own level alternated under the carriageway and the cars rode bumps of up to 2.7 m.
UNDER_RAISE_GRADE = 0.06  # a road raised over a tube eases back to its own profile at this grade
UNDER_NEAR_M = 40.0  # roads this close to an underpass mouth lie on their own profile (last pass)
UNDER_MARGIN_TOP_M = 0.3  # over the tube a road's margin claims up to the headwall top plus this


def _under(P: Profiles) -> list:
    return [p for p in (P.portals or []) if p.under and np.isfinite(p.track)]


def raise_roads_over_underpasses(P: Profiles | None) -> dict:
    """Road profiles (not tracks, not the portal's own approach) crossing the tube right behind an
    underpass headwall (out to the backfill) lie at least on the tube's crown plus its deck there,
    easing back at UNDER_RAISE_GRADE (in place on P.h). Only raised: rails and the mouths keep their
    levels."""
    from .portals import BACKFILL_BLEND_M, BACKFILL_M, DECK_M, WALL_SIDE_M

    out = {"roads": 0, "raised_max_m": 0.0, "x_z_m": []}
    if P is None or not len(P):
        return out
    rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
    for p in _under(P):
        rx, rz = -p.dz, p.dx
        w = p.half + WALL_SIDE_M
        a1 = BACKFILL_M + BACKFILL_BLEND_M
        tube = shapely.Polygon(
            [
                (p.x + p.dx * a + rx * s * w, p.z + p.dz * a + rz * s * w)
                for a, s in ((0, -1), (0, 1), (a1, 1), (a1, -1))
            ]
        )
        mouth = shapely.Point(p.x, p.z)
        need = p.crown + DECK_M
        for i in P.tree.query(tube, predicate="intersects"):
            i = int(i)
            g = P.geoms[i]
            if (
                rail[i]
                or min(mouth.distance(shapely.get_point(g, 0)), mouth.distance(shapely.get_point(g, -1)))
                <= p.half + 1.0
            ):
                continue  # a track, or a line entering this mouth (a service road ending at it)
            part = shapely.intersection(g, shapely.buffer(tube, float(P.half[i])))
            if part.is_empty:
                continue
            ends = shapely.line_locate_point(g, shapely.points(shapely.get_coordinates(part)))
            a, b = float(ends.min()), float(ends.max())
            seg = P.h[P.start[i] : P.start[i] + P.count[i]]
            s = np.minimum(np.arange(len(seg)) * STEP_M, P.length[i])
            off = np.maximum(np.maximum(a - s, s - b), 0.0)
            lift = need - UNDER_RAISE_GRADE * off - seg
            if lift.max() <= 0.02:
                continue
            np.maximum(seg, need - UNDER_RAISE_GRADE * off, out=seg)
            out["roads"] += 1
            out["raised_max_m"] = max(out["raised_max_m"], round(float(lift.max()), 2))
            if len(out["x_z_m"]) < 20:
                m = g.interpolate((a + b) / 2)
                out["x_z_m"].append([round(m.x), round(m.y), round(float(lift.max()), 1)])
    return out


def roads_on_their_level(
    P: Profiles | None,
    h: np.ndarray,
    x: np.ndarray,
    z: np.ndarray,
    cell: float,
    claimed: np.ndarray | None = None,
) -> int:
    """Near an underpass mouth, every vertex whose nearest graded line (by its edge) is a road and that
    lies on the road or its flat margin (not on a deck end's apron; over the tube its margin only up
    to the headwall top) takes the road's profile height (in place; the last ground pass before the
    trenches, so a terrace or a wall's level beside it never bumps the carriageway). Tracks keep
    theirs. Returns how many changed."""
    from .portals import BACKFILL_BLEND_M, BACKFILL_M

    if P is None or not len(P) or not len(h):
        return 0
    under = _under(P)
    if not under:
        return 0
    near = np.zeros(len(h), dtype=bool)
    for p in under:
        near |= np.hypot(x - p.x, z - p.z) < UNDER_NEAR_M
    # a deck end's apron keeps the deck's height (Letná: deck ends 1.2 m off their street)
    for ax, az, _ah, ahalf in P.aprons or []:
        near &= np.hypot(x - ax, z - az) >= ahalf + APRON_EXTRA_M + APRON_BLEND_CELLS * cell
    idx = np.flatnonzero(near)
    if not len(idx):
        return 0
    flat = min(FLAT_CELLS * cell, FLAT_MAX_M)
    pts = shapely.points(x[idx], z[idx])
    vi, li = P.tree.query(pts, predicate="dwithin", distance=float(P.half.max()) + flat)
    if not len(vi):
        return 0
    e = shapely.distance(pts[vi], P.geoms[li]) - P.half[li]
    order = np.lexsort((e, vi))
    first = np.r_[True, vi[order][1:] != vi[order][:-1]]
    v, line, edge = vi[order][first], li[order][first], e[order][first]
    rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
    # over the tube behind a headwall a road's margin claims only up to the headwall top: a road
    # alongside at the higher street lifted the backfill 2.25 m (Těšnov north mouth), while the street
    # crossing the south mouth needs its margin (a 2.2 m step at the approach wall's run behind it)
    xs, zs = x[idx[v]], z[idx[v]]
    cap = np.full(len(v), np.inf)
    for p in under:
        a = (xs - p.x) * p.dx + (zs - p.z) * p.dz
        sd = (xs - p.x) * -p.dz + (zs - p.z) * p.dx
        over = (a >= 0) & (a <= BACKFILL_M + BACKFILL_BLEND_M) & (np.abs(sd) <= p.half)
        cap[over] = np.minimum(cap[over], p.top + UNDER_MARGIN_TOP_M)
    # a mouth's own approach (a line ending at it) lies in the cutting: its margin reached over the
    # approach walls and pulled their tops down to the road (wall gaps by the road tunnels, 2026-12-09)
    own = np.zeros(len(P.geoms), dtype=bool)
    for p in under:
        mouth = shapely.Point(p.x, p.z)
        for li in P.tree.query(mouth, predicate="dwithin", distance=p.half + 1.0):
            g = P.geoms[int(li)]
            if (
                min(mouth.distance(shapely.get_point(g, 0)), mouth.distance(shapely.get_point(g, -1)))
                <= p.half + 1.0
            ):
                own[int(li)] = True
    ok = (edge <= flat) & ~rail[line] & ~own[line]
    v, line, cap, edge = v[ok], line[ok], cap[ok], edge[ok]
    if not len(v):
        return 0
    target = profile_height(P, line, shapely.line_locate_point(P.geoms[line], pts[v]))
    keep = (edge <= 0.0) | (target <= cap)
    v, target = v[keep], target[keep]
    fin = np.isfinite(target)
    k = idx[v[fin]]
    changed = int((np.abs(h[k] - target[fin]) > 0.01).sum())
    h[k] = target[fin]
    if claimed is not None:
        claimed[k] = True  # (portals.trenches leaves them beside an opening)
    return changed
