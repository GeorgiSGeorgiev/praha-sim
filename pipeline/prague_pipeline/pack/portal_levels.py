"""Underpass portals keep up with the streets over them after the deck ends are met.

A portal's terrace level (the ground behind its headwall, pack/portals.py) is read from the DEM when the
profiles are graded. A street over the tube that a deck end raises later (pack/deck_ends.py) then stood
over a terrace at the old level: the ramp up to Wilsonova landed on IPR's deck level 5.7 m over the DEM
right over the south Těšnov tram mouth, the ground there stayed at the DEM's level and the lane draped
into a 5 m V (user 2026-12-17)."""

from __future__ import annotations

import numpy as np
import shapely

from .grading import STEP_M, Profiles, _under

STREET_LIFT_MIN_M = 0.5  # a street this much over the terrace lifts it


def follow_streets(P: Profiles | None) -> dict:
    """Raise each underpass portal's terrace level (in place on P.portals) to the highest graded road
    crossing its tube right behind the headwall (TERRACE_FROM_M .. BACKFILL_M). Never lowered."""
    from .portals import BACKFILL_M, TERRACE_FROM_M, WALL_SIDE_M

    out = {"portals": 0, "raised_max_m": 0.0, "x_z_m": []}
    if P is None or not len(P):
        return out
    rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
    for p in _under(P):
        rx, rz = -p.dz, p.dx
        w = p.half + WALL_SIDE_M
        tube = shapely.Polygon(
            [
                (p.x + p.dx * a + rx * s * w, p.z + p.dz * a + rz * s * w)
                for a, s in ((TERRACE_FROM_M, -1), (TERRACE_FROM_M, 1), (BACKFILL_M, 1), (BACKFILL_M, -1))
            ]
        )
        mouth = shapely.Point(p.x, p.z)
        top = -np.inf
        for i in P.tree.query(tube, predicate="intersects"):
            i = int(i)
            g = P.geoms[i]
            if rail[i] or min(
                mouth.distance(shapely.get_point(g, 0)), mouth.distance(shapely.get_point(g, -1))
            ) <= (p.half + 1.0):
                continue  # a track, or a line entering this mouth
            part = shapely.intersection(g, tube)
            if part.is_empty:
                continue
            ends = shapely.line_locate_point(g, shapely.points(shapely.get_coordinates(part)))
            seg = P.h[P.start[i] : P.start[i] + P.count[i]]
            s = np.minimum(np.arange(len(seg)) * STEP_M, P.length[i])
            on = (s >= ends.min() - STEP_M) & (s <= ends.max() + STEP_M)
            if on.any():
                top = max(top, float(seg[on].max()))
        if np.isfinite(top) and top > p.level + STREET_LIFT_MIN_M:
            d = top - p.level
            p.level = top
            out["portals"] += 1
            out["raised_max_m"] = max(out["raised_max_m"], round(d, 2))
            out["x_z_m"].append([round(p.x), round(p.z), round(d, 1)])
    return out
