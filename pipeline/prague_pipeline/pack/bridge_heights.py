"""Bridge deck heights (split out of pack/lines.py): inverse-distance interpolation between the land
ends of each connected bridge group, level slabs fitted through their ends, rail deck gaps closed.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from . import footbridges
from .lines import BRIDGE_CLEARANCE, KIND_RAIL
from .terrain_tiles import sample_dem


@dataclass
class BridgeHeights:
    """Inverse-distance interpolation between the land ends of each connected bridge group."""

    group: np.ndarray  # per line row: group id or -1
    ends: dict[int, tuple[np.ndarray, np.ndarray]] = field(default_factory=dict)  # gid -> (xz, h)
    # gid -> (a, b, c): the deck is the plane h = a + b x + c z (short wide groups: a level slab)
    planes: dict[int, tuple[float, float, float]] = field(default_factory=dict)
    # gid -> (xz, metres): where a building under the deck would poke through it (pack/bridge_lift.py)
    lifts: dict[int, tuple[np.ndarray, np.ndarray]] = field(default_factory=dict)
    # gid -> (xz, metres): the deck must be at least this much higher over a building it cannot be
    # capped below, with the full amount over the crossed span and a 2.5 % ease outside it
    clear: dict[int, tuple[np.ndarray, np.ndarray]] = field(default_factory=dict)
    # row -> (geometry, s, metres): deck correction along the line from the IPR bridge model
    # (pack/deck_surface.py), zero at the group's land ends
    fit: dict[int, tuple[object, np.ndarray, np.ndarray]] = field(default_factory=dict)
    # row -> (host row, metres): a deck inside a higher deck (Metro C in the Nusle bridge girder)
    hung: dict[int, tuple[int, float]] = field(default_factory=dict)

    # row -> (geometry, s, metres): decks that meet lie on one surface (pack/deck_level.py), last of all
    even: dict[int, tuple[object, np.ndarray, np.ndarray]] = field(default_factory=dict)
    # gid -> metres over the ground, where it is not BRIDGE_CLEARANCE: small footbridges
    clearance: dict[int, float] = field(default_factory=dict)

    def heights(self, row: int, xz: np.ndarray, dem: Grid, lift: bool = True) -> np.ndarray:
        if row in self.hung:
            host, drop = self.hung[row]
            return self.heights(host, xz, dem, lift) - drop
        gid = int(self.group[row])
        pts, hs = self.ends[gid]
        if gid in self.planes:
            a, b, c = self.planes[gid]
            h = a + b * xz[:, 0] + c * xz[:, 1]
        else:
            d = np.sqrt(((xz[:, None, :] - pts[None, :, :]) ** 2).sum(axis=2))
            d = np.maximum(d, 0.01)
            w = 1.0 / d
            h = (w * hs[None, :]).sum(axis=1) / w.sum(axis=1)
        if row in self.fit:
            geom, s, d = self.fit[row]
            h = h + np.interp(shapely.line_locate_point(geom, shapely.points(xz)), s, d)
        if gid not in self.planes:  # a slab stays one plane: clamping each deck to the ground waved it
            ground = sample_dem(dem, xz[:, 0], xz[:, 1])
            h = np.maximum(h, ground + self.clearance.get(gid, BRIDGE_CLEARANCE))
        if lift and gid in self.lifts:
            from .bridge_lift import lift_profile

            h = h + lift_profile(xz, pts, *self.lifts[gid])
        if lift and gid in self.clear:
            from .bridge_lift import clearance_profile

            h = h + clearance_profile(xz, *self.clear[gid])
        if lift and row in self.even:
            geom, s, d = self.even[row]
            h = h + np.interp(shapely.line_locate_point(geom, shapely.points(xz)), s, d)
        return h


DECK_LIFT_M = 0.25  # the renderer lifts road decks this far above their packed heights (ribbons.ts)


def deck_height(lines: pd.DataFrame, bh: BridgeHeights, dem: Grid):
    """(x, z) -> top of the nearest bridge deck (m Bpv), for things standing on bridges."""
    rows = np.flatnonzero(lines["bridge"].to_numpy() & (bh.group >= 0))
    rows = rows[~np.isin(rows, list(bh.hung))]  # things stand on the top deck
    geoms = lines["geometry"].to_numpy()[rows]
    tree = shapely.STRtree(geoms) if len(rows) else None

    def at(x: float, z: float) -> float:
        if tree is None:
            return float("nan")
        i = int(tree.nearest(shapely.Point(x, z)))
        return float(bh.heights(int(rows[i]), np.array([[x, z]]), dem)[0]) + DECK_LIFT_M

    return at


SLAB_MAX_SPAN_M = 300.0  # x + z extent of the ends: wider groups keep the end interpolation
SIDE_BY_SIDE_M = 2.0  # parallel decks closer than this (edge to edge) share one height group


def close_rail_deck_gaps(lines: pd.DataFrame) -> int:
    """Widen rail bridge decks that run beside another rail deck to just under the track spacing,
    so a railway bridge over a street reads as one slab, not strips with dark gaps (in place;
    returns how many decks were widened). Decks never overlap: the same heights would flicker."""
    rows = np.flatnonzero(lines["bridge"].to_numpy(dtype=bool) & (lines["kind"].to_numpy() == KIND_RAIL))
    if len(rows) < 2:
        return 0
    geoms = lines["geometry"].to_numpy()[rows]
    mids = [_mid_dir(g) for g in geoms]
    pts = shapely.points([m[0] for m in mids], [m[1] for m in mids])
    tree = shapely.STRtree(geoms)
    width = lines["width_m"].to_numpy(dtype=float).copy()
    n = 0
    for k, (row, p) in enumerate(zip(rows, pts, strict=True)):
        best = None
        for j in tree.query(p, predicate="dwithin", distance=MAX_TRACK_SPACING_M):
            if j == k or abs(mids[k][2] * mids[j][2] + mids[k][3] * mids[j][3]) < 0.9:
                continue
            d = float(shapely.distance(p, geoms[j]))
            if d > 0.5 and (best is None or d < best):
                best = d
        if best is not None and best - 0.1 > width[row]:
            width[row] = best - 0.1
            n += 1
    lines["width_m"] = width
    return n


MAX_TRACK_SPACING_M = 6.0


def bridge_heights(lines: pd.DataFrame, dem: Grid) -> BridgeHeights:
    rows = np.flatnonzero(lines["bridge"].to_numpy())
    group = np.full(len(lines), -1, dtype=np.int64)
    if not len(rows):
        return BridgeHeights(group)
    geoms = lines["geometry"].to_numpy()[rows]
    a = shapely.get_point(geoms, 0)
    b = shapely.get_point(geoms, -1)
    key = lambda p: (round(p.x, 1), round(p.y, 1))  # noqa: E731
    parent = list(range(len(rows)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    owner: dict[tuple[float, float], int] = {}
    degree: dict[tuple[float, float], int] = {}
    for i, (pa, pb) in enumerate(zip(a, b, strict=True)):
        for p in (pa, pb):
            k = key(p)
            degree[k] = degree.get(k, 0) + 1
            if k in owner:
                parent[find(i)] = find(owner[k])
            else:
                owner[k] = i
    # decks side by side (the tracks of a railway bridge over a street, mapped one way per track) are
    # one structure: one height group, or each deck interpolates its own ends and the bridge breaks
    # into steps (main station throat over Seifertova, user 2026-12-02)
    widths = lines["width_m"].to_numpy(dtype=float)[rows]
    pad = shapely.buffer(geoms, widths / 2 + SIDE_BY_SIDE_M)
    near_tree = shapely.STRtree(pad)
    ia, ib = near_tree.query(pad, predicate="intersects")
    dirs = np.array([_mid_dir(g)[2:] for g in geoms])
    # ...but only on one OSM layer: a footbridge in the valley under the Nusle bridge (layer 1 under 2)
    # joined its group, and its two ends on the valley floor pulled the deck down 30 m
    lay = lines["layer"].to_numpy()[rows] if "layer" in lines else np.zeros(len(rows), dtype=np.int64)
    for a_, b_ in zip(ia, ib, strict=True):
        if a_ < b_ and lay[a_] == lay[b_] and abs(float(np.dot(dirs[a_], dirs[b_]))) >= 0.9:
            parent[find(int(a_))] = find(int(b_))
    roots = np.array([find(i) for i in range(len(rows))])
    out = BridgeHeights(group)
    for gid, root in enumerate(np.unique(roots)):
        members = np.flatnonzero(roots == root)
        group[rows[members]] = gid
        keys = {key(p) for m in members for p in (a[m], b[m])}
        terminals = [k for k in keys if degree[k] == 1] or sorted(keys)
        pts = np.array(sorted(terminals), dtype=float)
        if footbridges.small(lines.iloc[rows[members]]):
            out.clearance[gid] = footbridges.FLUSH_M
        hs = sample_dem(dem, pts[:, 0], pts[:, 1]) + out.clearance.get(gid, BRIDGE_CLEARANCE)
        out.ends[gid] = (pts, hs)
        # a short group of several decks (a railway bridge over a street, one way per track) is one
        # flat slab: fit a plane through its ends, so neighbouring decks match and no deck waves
        span = float(np.ptp(pts[:, 0]) + np.ptp(pts[:, 1])) if len(pts) else 0.0
        if len(members) >= 3 and len(pts) >= 4 and span <= SLAB_MAX_SPAN_M and _on_a_plane(pts, hs):
            rail_only = bool((lines["kind"].to_numpy()[rows[members]] == KIND_RAIL).all())
            out.planes[gid] = fit_plane(geoms[members], pts, hs, dem, RAIL_SLAB_GRADE if rail_only else None)
    return out


SLAB_RESID_M = 1.5  # land ends further than this off one plane are no level slab


def _on_a_plane(pts: np.ndarray, hs: np.ndarray) -> bool:
    """Whether a group's land ends lie on one plane. Čechův most and its stair decks down to the quay
    (ends 10 m apart in height) made a 285 m 'slab' whose tilted plane, lifted over the ground, left
    both bridgeheads 2.5 m above their streets (user 2026-12-07)."""
    A = np.column_stack([np.ones(len(pts)), pts])
    coef = np.linalg.lstsq(A, hs, rcond=None)[0]
    return bool(np.abs(A @ coef - hs).max() <= SLAB_RESID_M)


RAIL_SLAB_GRADE = 0.02  # a railway slab tilts at most this much (tracks side by side are near level)


def fit_plane(
    member_geoms: np.ndarray, pts: np.ndarray, hs: np.ndarray, dem: Grid, max_grade: float | None = None
) -> tuple[float, ...]:
    """Least-squares plane through a slab group's land ends (its slope capped at `max_grade`, through
    the ends' mean), lifted to clear the ground under every deck of the group (DEM samples every 5 m)."""
    A = np.column_stack([np.ones(len(pts)), pts[:, 0], pts[:, 1]])
    coef, *_ = np.linalg.lstsq(A, hs, rcond=None)
    slope = float(np.hypot(coef[1], coef[2]))
    if max_grade is not None and slope > max_grade:
        coef[1:] *= max_grade / slope
        coef[0] = float(hs.mean() - coef[1] * pts[:, 0].mean() - coef[2] * pts[:, 1].mean())
    c = shapely.get_coordinates(shapely.segmentize(member_geoms, 5.0))
    under = sample_dem(dem, c[:, 0], c[:, 1]) + BRIDGE_CLEARANCE
    plane = coef[0] + coef[1] * c[:, 0] + coef[2] * c[:, 1]
    lift = float(np.nanmax(under - plane)) if len(c) else 0.0
    return (float(coef[0]) + max(lift, 0.0), float(coef[1]), float(coef[2]))


def _mid_dir(g) -> tuple[float, float, float, float]:
    L = g.length
    m = g.interpolate(0.5, normalized=True)
    a = g.interpolate(max(L / 2 - 2, 0))
    b = g.interpolate(min(L / 2 + 2, L))
    dx, dz = b.x - a.x, b.y - a.y
    n = float(np.hypot(dx, dz)) or 1.0
    return m.x, m.y, dx / n, dz / n
