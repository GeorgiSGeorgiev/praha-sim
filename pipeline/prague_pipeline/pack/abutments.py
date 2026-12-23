"""Retaining walls beside a road or track under a bridge deck: the abutments no data source maps.

DMR 5G removes a bridge and interpolates the ground under it, so where an upper street lands on the
deck the bank runs down over the lower road instead of ending at the abutment. On the 5 m grid the
ground stood 2-3 m high in the north lanes of nábřeží Kapitána Jaroše under Hlávkův most: lorries rode
up it into the deck, and people walked on a hill (user 2026-12-22). No line runs along such a wall and
the DEM shows none, so the finders of pack/steps.py miss it.

Along every graded line passing under a deck, each side is probed at each profile sample inside the
deck's pad. Where the ground as graded stands over ABUT_RISE_M above the line PROBE_M beyond its edge,
a wall stands CLEAR_M off the edge: foot = the line's level, top = that ground. Whatever else passes
under the same deck beside it (a pavement, a second carriageway, a ramp) moves the wall out past it.

`LowBands`: the lines under decks keep the ground inside their width, whatever the pads where the deck
lands, the terraces and the grading of the lines above made of it.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..terrain import Grid
from .grading import STEP_M, Profiles, profile_height, sample_dem

ABUT_RISE_M = 1.5  # ground this far over the line beside it, under a deck: an abutment, not a verge
PROBE_M = (4.0, 7.0, 10.0)  # looked at this far beyond the line's edge
CLEAR_M = 1.0  # the wall stands this far off the edge
PAD_M = 6.0  # beyond the deck's own edge: the DEM smears the abutment this far (wing walls)
UNDER_M = 3.0  # the deck passes at least this far over the line (else it joins it)
TOP_BELOW_DECK_M = 0.8  # the wall ends under the slab
BESIDE_M = 14  # lines this far beyond the edge, passing under the same deck, share the opening ...
BESIDE_GAP_M = 6  # ... with at most this much between them (more: a pier or a bank of their own)
MAX_ROAD_CLASS = 9
RUN_BREAK = 3
MIN_LEN_M = 8.0
DEDUPE_M = 8.0
DEDUPE_ACROSS_M, ALONG_COS = 2.0, 0.7
LOW_EDGE_M = 0.8  # a line under a deck keeps the ground this far beyond its edge (inside the wall)
REACH_M, REACH_COS = 14.0, 0.6  # an end this near another wall's, heading for it, runs on to it


def _band_level(L: Profiles, x: np.ndarray, z: np.ndarray, skip: int) -> np.ndarray:
    """Level of the line (not `skip`) whose width holds each point, the lowest of several (NaN: none)."""
    out = np.full(len(x), np.nan)
    q = shapely.points(x, z)
    qi, li = L.tree.query(q, predicate="dwithin", distance=float(L.half.max()))
    ok = li != skip
    qi, li = qi[ok], li[ok]
    ok = shapely.distance(q[qi], L.geoms[li]) <= L.half[li]
    qi, li = qi[ok], li[ok]
    np.fmin.at(out, qi, profile_height(L, li, shapely.line_locate_point(L.geoms[li], q[qi])))
    return out


def _walled(taken: shapely.STRtree, at: np.ndarray, u: np.ndarray) -> np.ndarray:
    """Points within DEDUPE_M of a wall found already that runs their way (`u`: unit directions), or
    within DEDUPE_ACROSS_M of any: the wing wall square to an abutment is another wall."""
    q = shapely.points(at)
    qi, wi = taken.query(q, predicate="dwithin", distance=DEDUPE_M)
    if not len(qi):
        return qi
    g = taken.geometries[wi]
    s = shapely.line_locate_point(g, q[qi])
    a, b = shapely.line_interpolate_point(g, np.maximum(s - 1, 0)), shapely.line_interpolate_point(g, s + 1)
    dx, dz = shapely.get_x(b) - shapely.get_x(a), shapely.get_y(b) - shapely.get_y(a)
    cos = np.abs(dx * u[qi, 0] + dz * u[qi, 1]) / np.maximum(np.hypot(dx, dz), 1e-9)
    return qi[(cos > ALONG_COS) | (shapely.distance(g, q[qi]) < DEDUPE_ACROSS_M)]


def _decks(lines, bh) -> np.ndarray:
    from . import lines as ln

    rows = np.flatnonzero(
        lines["bridge"].to_numpy(dtype=bool)
        & (bh.group >= 0)
        & np.isin(lines["kind"].to_numpy(), (ln.KIND_ROAD, ln.KIND_RAIL))
    )
    return rows[~np.isin(rows, list(bh.hung))]


class LowBands:
    """The stretches of graded lines and footways that pass under a deck, as levels for the ground."""

    def __init__(self, P: Profiles, paths: Profiles | None, lines, bh, dem: Grid):
        from .step_core import _merge

        self.L = L = _merge(P, paths)
        self.roads = len(P)  # lines before this index are streets and tracks, footways after
        geoms = lines["geometry"].to_numpy()
        decks = _decks(lines, bh)
        width = lines["width_m"].to_numpy(dtype=float)[decks]
        pads = shapely.buffer(geoms[decks], width / 2, cap_style="flat")
        pieces, line = [], []
        li, di = shapely.STRtree(geoms[decks]).query(L.geoms, predicate="crosses")
        for i, d in zip(li.tolist(), di.tolist(), strict=True):
            for part in shapely.get_parts(shapely.intersection(L.geoms[i], pads[d])):
                if part.geom_type != "LineString" or part.length < 0.5:
                    continue
                mid = part.interpolate(0.5, normalized=True)
                deck = float(bh.heights(int(decks[d]), np.array([[mid.x, mid.y]]), dem)[0])
                s = float(shapely.line_locate_point(L.geoms[i], mid))
                here = float(profile_height(L, np.array([i]), np.array([s]))[0])
                if np.isfinite(deck) and np.isfinite(here) and deck - here >= UNDER_M:
                    pieces.append(part)
                    line.append(i)
        self.line = np.asarray(line, dtype=np.int64)
        self.tree = shapely.STRtree(pieces) if pieces else None

    def keep(self, h: np.ndarray, x: np.ndarray, z: np.ndarray, down: bool = False) -> int:
        """Ground vertices inside a low line's width take its level (in place; `down`: only those
        above it); returns how many."""
        if self.tree is None or not len(h):
            return 0
        L = self.L
        q = shapely.points(x, z)
        vi, pi = self.tree.query(q, predicate="dwithin", distance=float(L.half[self.line].max()) + LOW_EDGE_M)
        li = self.line[pi]
        d = shapely.distance(q[vi], self.tree.geometries[pi]) - L.half[li]
        ok = d <= LOW_EDGE_M
        vi, li, d = vi[ok], li[ok], d[ok]
        o = np.lexsort((d, li >= self.roads, vi))  # a street before the pavement on its edge
        first = np.r_[True, vi[o][1:] != vi[o][:-1]] if len(o) else np.zeros(0, dtype=bool)
        vi, li = vi[o][first], li[o][first]
        v = profile_height(L, li, shapely.line_locate_point(L.geoms[li], q[vi]))
        if down:
            v = np.minimum(v, h[vi])
        n = int((np.abs(h[vi] - v) > 0.05).sum())
        h[vi] = v
        return n


def find(P: Profiles, paths: Profiles | None, dem: Grid, lines, bh, near: list) -> list:
    """Steps (pack/steps.Step) along graded lines `P` under decks, past the footways `paths` beside
    them; `near`: steps found already."""
    from .step_core import Step, _dedupe, _join, _merge, _orient

    if P is None or not len(P) or P.row is None:
        return []
    geoms = lines["geometry"].to_numpy()
    cls = lines["cls"].to_numpy()
    decks = _decks(lines, bh)
    if not len(decks):
        return []
    width = lines["width_m"].to_numpy(dtype=float)
    pads = shapely.buffer(geoms[decks], width[decks] / 2 + PAD_M, cap_style="flat")
    tree = shapely.STRtree(pads)
    rail = P.rail if P.rail is not None else np.zeros(len(P), dtype=bool)
    own = rail | (cls[P.row] <= MAX_ROAD_CLASS)
    crossing = np.unique(shapely.STRtree(geoms[decks]).query(P.geoms, predicate="crosses")[0])
    taken = shapely.STRtree([shapely.LineString(s.xz) for s in near]) if near else None
    L = _merge(P, paths)  # the graded lines first: the same indices
    out = []
    for i in crossing[own[crossing]].tolist():
        g, half = P.geoms[i], float(P.half[i])
        n = int(P.count[i])
        s = np.minimum(np.arange(n) * STEP_M, P.length[i])
        lvl = P.h[P.start[i] : P.start[i] + n]
        p = shapely.line_interpolate_point(g, s)
        xz = np.column_stack([shapely.get_x(p), shapely.get_y(p)])
        deck = np.full(n, np.inf)
        pi, di = tree.query(p, predicate="within")
        for k in np.unique(di):
            m = pi[di == k]
            deck[m] = np.minimum(deck[m], bh.heights(int(decks[k]), xz[m], dem))
        under = np.isfinite(deck) & (deck - lvl >= UNDER_M)
        if under.sum() < 2:
            continue
        a = shapely.line_interpolate_point(g, np.maximum(s - 1.0, 0.0))
        b = shapely.line_interpolate_point(g, np.minimum(s + 1.0, P.length[i]))
        u = np.column_stack([shapely.get_x(b) - shapely.get_x(a), shapely.get_y(b) - shapely.get_y(a)])
        u /= np.maximum(np.hypot(u[:, 0], u[:, 1]), 1e-9)[:, None]
        for side in (1.0, -1.0):
            o = np.column_stack([-u[:, 1], u[:, 0]]) * side
            # past the last line under the same deck beside this one
            edge = np.full(n, half)
            for r in range(1, BESIDE_M + 1):
                q = xz + o * (half + r - 0.5)
                low = _band_level(L, q[:, 0], q[:, 1], i) <= deck - UNDER_M
                edge = np.where(low & (half + r - edge <= BESIDE_GAP_M), half + r, edge)
            top = np.full(n, -np.inf)
            for r in PROBE_M:
                q = xz + o * (edge + r)[:, None]
                v = _band_level(L, q[:, 0], q[:, 1], i)
                top = np.fmax(top, np.where(np.isfinite(v), v, sample_dem(dem, q[:, 0], q[:, 1])))
            wall = under & (top - lvl >= ABUT_RISE_M)
            at = xz + o * (edge + CLEAR_M)[:, None]
            if taken is not None:
                wall[_walled(taken, at, u)] = False
            idx = np.flatnonzero(wall)
            if len(idx) < 2:
                continue
            cuts = np.flatnonzero(np.diff(idx) > RUN_BREAK) + 1
            for run in np.split(idx, cuts):
                run = np.arange(run[0], run[-1] + 1)
                w = at[run]
                if len(run) < 3 or float(np.hypot(*np.diff(w, axis=0).T).sum()) < MIN_LEN_M:
                    continue
                t = np.minimum(np.maximum(top[run], lvl[run] + ABUT_RISE_M), deck[run] - TOP_BELOW_DECK_M)
                w, t, f = _orient(w, t, lvl[run].copy(), w + o[run] * 3.0)
                out.append(Step(w.copy(), t.copy(), f.copy(), "abutment"))
    return _dedupe(_join(out))


def reach_walls(steps: list, walls: list) -> int:
    """An abutment heading for the end of a wall found otherwise runs on to it (in place): between the
    two the ground sloped down through the gap. Returns the ends joined."""
    if not walls:
        return 0
    heads = {True: np.array([w.xz[0] for w in walls]), False: np.array([w.xz[-1] for w in walls])}
    n = 0
    for st in steps:
        for at_end in (True, False):
            e, prev = (st.xz[-1], st.xz[-2]) if at_end else (st.xz[0], st.xz[1])
            gap = heads[at_end] - e
            d = np.hypot(gap[:, 0], gap[:, 1])
            on = (gap @ (e - prev)) / np.maximum(d * np.hypot(*(e - prev)), 1e-9)
            d = np.where(on > REACH_COS, d, np.inf)
            k = int(np.argmin(d))
            if not 0.5 < d[k] < REACH_M:
                continue
            w = walls[k]
            j, i = (0, len(st.xz)) if at_end else (-1, 0)
            st.xz = np.insert(st.xz, i, w.xz[j], axis=0)
            st.top = np.insert(st.top, i, w.top[j])
            st.bottom = np.insert(st.bottom, i, w.bottom[j])
            n += 1
    return n
