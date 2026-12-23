"""Gaps between bridge decks whose outlines were drawn apart (pack/deck_outline.py), paved at deck level:
water or ground showing there is a hole in the bridge (user 2026-12-08)."""

from __future__ import annotations

import numpy as np
import shapely

from .frame import QSCALE

CLOSE_M = 1.5  # decks this close (gap up to 3 m) are one deck (lines.PARAPET_GAP_M)
SAME_LEVEL_M = 1.5  # ... when their heights there differ less than this; else one passes over the other
PAVE_MIN_M2 = 1.0  # bare ground inside an outline smaller than this is not paved ...
PAVE_THIN_M = 0.3  # ... nor thinner on average (the outline's simplification leaves slivers)
SIMPLIFY_M = 0.12
# ... and the last look for gaps reaches a little further: one just at the limit was paved on one machine
# and left on another (8 m2 at the Čechův most bridgehead)
REACH_M = CLOSE_M + 0.15
ROUNDS_MAX = 24
GRID_M = 0.005  # shapes are rounded to this before they are joined


def solid_parts(bare) -> list:
    """The parts of `bare` worth paving: no crumbs, and no slivers. A gap with a long hair-thin strip
    hanging on it (two outlines a few millimetres apart) is thin on average: the strip is cut off."""
    out = []
    for part in shapely.get_parts(bare):
        if part.geom_type != "Polygon" or part.area < PAVE_MIN_M2:
            continue
        if 2 * part.area / part.length >= PAVE_THIN_M:
            out.append(part)
            continue
        r = PAVE_THIN_M / 2
        wide = shapely.buffer(shapely.buffer(part, -r, join_style="mitre"), r, join_style="mitre")
        for q in shapely.get_parts(shapely.intersection(wide, part)):
            if q.geom_type == "Polygon" and q.area >= PAVE_MIN_M2 and 2 * q.area / q.length >= PAVE_THIN_M:
                out.append(q)
    return out


def paving(bare) -> list[np.ndarray]:
    """Rings paving `bare` (holes in it split into triangles), without crumbs and slivers."""
    out = []
    for part in solid_parts(bare):
        pieces = (
            [part]
            if not len(part.interiors)
            else shapely.get_parts(shapely.constrained_delaunay_triangles(part))
        )
        # laid on the tiles' own grid here, where the shape stays valid: rounded point by point when it
        # was packed, every seventh ring folded over itself at a narrow tip and was drawn with a hole
        for q in shapely.get_parts(shapely.set_precision(shapely.simplify(pieces, SIMPLIFY_M), 1 / QSCALE)):
            if q.geom_type == "Polygon" and not q.is_empty:
                out.extend(np.asarray(t.exterior.coords)[:-1, :2] for t in _without_holes(q))
    return out


def _without_holes(q) -> list:
    if not len(q.interiors):
        return [q]
    return list(shapely.get_parts(shapely.constrained_delaunay_triangles(q)))


def _ring_h(ring: np.ndarray, h: np.ndarray):
    """Height of a paved ring at points near it: its corners' heights, weighted by nearness."""

    def at(xz: np.ndarray) -> np.ndarray:
        w = 1.0 / (np.hypot(xz[:, None, 0] - ring[None, :, 0], xz[:, None, 1] - ring[None, :, 1]) + 0.05) ** 2
        return (w * h[None, :]).sum(axis=1) / w.sum(axis=1)

    return at


def level_gaps(pads: np.ndarray, pad_h: list, out, slabs: list) -> list[tuple[object, object]]:
    """Gaps up to 2 x CLOSE_M left between decks of different outlines or beside a railway slab (they part
    in height further on, but lie at one level here): (gap, its height at points). What passes over or
    under two level decks does not matter: the largest set at one level closes the gap. The gaps left
    open are listed in `out.gaps_left`."""
    rings = [(c, h) for c, h in [*out.fills, *slabs] if len(c) >= 3]
    solid = np.array([*pads, *(shapely.make_valid(shapely.Polygon(c)) for c, _ in rings)], dtype=object)
    height = [*pad_h, *(_ring_h(c, h) for c, h in rings)]
    solid = shapely.set_precision(solid, GRID_M)
    deck = shapely.union_all(solid)
    tree, gaps, left = shapely.STRtree(solid), [], []
    # GEOS drops a piece of a mitred buffer now and then, so each shape of corner is tried. A paved gap
    # can bring the next one within reach: this goes on until none of them finds anything
    idle = 0
    for turn in range(ROUNDS_MAX):
        join = ("mitre", "round", "bevel")[turn % 3]
        closed = shapely.buffer(shapely.buffer(deck, REACH_M, join_style=join), -REACH_M, join_style=join)
        left, found = [], []
        for part in solid_parts(shapely.difference(closed, deck)):
            c = shapely.point_on_surface(part)
            p = np.array([[c.x, c.y]])
            near = np.sort(tree.query(c, predicate="dwithin", distance=2 * REACH_M + 0.5))
            h = np.array([float(height[k](p)[0]) for k in near])
            level = max((near[(h >= x) & (h < x + SAME_LEVEL_M)] for x in h), key=len, default=near)
            if len(level) < 2:
                left.append((round(part.area, 1), round(c.x), round(c.y), [round(float(x), 1) for x in h]))
                continue
            found.append(part)
            gaps.append((part, height[level[int(np.argmin(shapely.distance(solid[level], c)))]]))
        rings = [shapely.make_valid(shapely.Polygon(c)) for f in found for c in paving(f)]
        deck = shapely.union_all([deck, *shapely.set_precision(rings, GRID_M)]) if rings else deck
        idle = 0 if rings else idle + 1
        if idle == 3:
            break
    out.gaps_left.extend(left)
    return gaps
