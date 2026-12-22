"""Underground flags that agree with the ground, and heights that meet it (user report 2026-12-09).

Vehicles are drawn only in the x-ray view while their polyline vertices carry V_UNDER, and drape onto
the drawn terrain where a vertex has no height. Three faults followed from flags taken from OSM alone:

- **Broken tunnels.** A train in the railway tunnel behind Muzeum came up onto the ground every few
  hundred metres, wherever the GTFS shape strayed beyond the snapping tolerance of the mapped tube.
  An open stretch between two underground runs is joined when the line drawn between the runs' ends
  stays at least COVER_M under the ground all the way (a real cutting has the ground at track level).
- **False tunnels.** A tram on the street by Malostranská ran "underground" over a road tunnel. A
  vertex keeps V_UNDER only with COVER_M of ground over it; trams match only rail tunnels.
- **Ramps.** A segment between a deck (or tunnel) height and a draped vertex drapes, so a car on the
  end of a bridge dropped under the deck for a moment. The draped neighbour of a height now gets the
  ground's height, so the segment runs from the deck down to the ground.
"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np

from . import sim_heights as sh
from .deck_ends import ROAD_GRADE

BURY_M, BURY_GRADE, BURY_FROM_M = 5.5, 0.09, 12.0  # road tunnels under crossing streets (bury)
COVER_M = 3.0  # ground over the track (DEM, bare earth) for a vertex to count as underground
GAP_MAX_M = 400.0  # an open stretch longer than this between two underground runs is never joined
FALLBACK_DEPTH_M = 8.0  # an underground vertex with no height at all: this far under the ground
# a transit vehicle hidden for a stretch shorter than this would blink out under a building passage or a
# short cover (trams by Karlovy lázně, user 2026-12-09); it stays drawn there, under the cover
MIN_TRANSIT_RUN_M = 50.0
# trams in the pilot run through no tunnel, only under railway viaducts and building passages (up to
# ~90 m under the tracks by Praha hlavní nádraží): they blinked out there (user 2026-12-09)
MIN_TRAM_RUN_M = 200.0
# draped vertices this close to a covered stretch keep the ground's (DEM) height (m; past a 10 m cell)
MOUTH_LEVEL_M = 15.0
# a stretch of heights within COVER_M of the ground, between draped vertices and shorter than this, drapes
PASSAGE_LEVEL_M = 40.0

Ground = Callable[[np.ndarray], np.ndarray]


def _metres(y_u16: np.ndarray) -> np.ndarray:
    y = y_u16.astype(float) / 100 + sh.H_OFFSET_M
    y[y_u16 == sh.DRAPE] = np.nan
    return y


def _runs(mask: np.ndarray) -> list[tuple[int, int]]:
    """[start, end) of each run of True."""
    d = np.diff(np.concatenate([[0], mask.astype(np.int8), [0]]))
    return list(zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1), strict=True))


def settle(
    xz: np.ndarray,
    y_u16: np.ndarray,
    flags: np.ndarray,
    ground: Ground,
    join: bool = True,
    min_run_m: float = 0.0,
    level: Ground | None = None,
) -> tuple[np.ndarray, np.ndarray, dict]:
    """(heights, flags, counts) of one polyline with its underground runs joined, checked against the
    ground and its height runs brought down to the ground at their draped neighbours. Underground
    runs shorter than `min_run_m` stay on the surface level: those that had no heights drape, the
    others (an underpass) keep theirs. `level`: the street as drawn (its graded road), where the heights
    come up to it; the DEM without it."""
    n = len(xz)
    stats = {"joined": 0, "dropped": 0, "short": 0, "passage": 0, "level": 0, "grounded": 0, "mouth": 0}
    if n == 0:
        return y_u16, flags, stats
    y = _metres(y_u16)
    f = flags.copy()
    g = ground(xz)
    cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xz, axis=0).T))])
    under = (f & sh.V_UNDER) > 0
    # an underground vertex without a height takes one between its neighbours (or under the ground)
    hole = under & ~np.isfinite(y)
    if hole.any():
        known = under & np.isfinite(y)
        y[hole] = np.interp(cum[hole], cum[known], y[known]) if known.any() else g[hole] - FALLBACK_DEPTH_M
    if join and under.any():
        runs = _runs(under)
        for (_, a_end), (b, _) in zip(runs[:-1], runs[1:], strict=True):
            a = a_end - 1
            if cum[b] - cum[a] > GAP_MAX_M or (f[a + 1 : b] & sh.V_DECK).any():
                continue
            gap = np.arange(a + 1, b)
            yi = np.interp(cum[gap], [cum[a], cum[b]], [y[a], y[b]])
            if len(gap) and (g[gap] - yi >= COVER_M).all():
                y[gap] = yi
                f[gap] |= sh.V_UNDER
                stats["joined"] += 1
    under = (f & sh.V_UNDER) > 0
    shallow = under & ~(g - y >= COVER_M)
    if shallow.any():
        f[shallow] &= ~np.uint8(sh.V_UNDER)
        stats["dropped"] += int(shallow.sum())
    if min_run_m > 0:
        for a, b in _runs((f & sh.V_UNDER) > 0):
            if cum[min(b, n - 1)] - cum[max(a - 1, 0)] < min_run_m:
                f[a:b] &= ~np.uint8(sh.V_UNDER)
                stats["short"] += 1
                # a short cover without heights of its own (a building passage: no OSM layer, only
                # tunnel=building_passage) is at street level: given FALLBACK_DEPTH_M, the tram drawn
                # 8 m under the street vanished inside a passage one can see through (Klementinum,
                # user 2026-12-21). A short underpass with its own heights (Těšnov) keeps its dip.
                guess = hole[a:b]
                y[a:b][guess] = np.nan
                stats["passage"] += int(guess.sum())
    # a short stretch of heights near the ground between draped vertices, neither underground nor on a
    # deck (a building passage with heights from the data, dropped as too shallow): at street level.
    # Two vertices 1.6 m over and 2.6 m under the street by Klementinum kept trams off the road there.
    shallow_run = np.isfinite(y) & ((f & (sh.V_UNDER | sh.V_DECK)) == 0) & (np.abs(g - y) < COVER_M)
    for a, b in _runs(shallow_run):
        if (
            a > 0
            and b < n
            and not np.isfinite(y[a - 1])
            and not np.isfinite(y[b])
            and cum[b] - cum[a - 1] < PASSAGE_LEVEL_M
        ):
            y[a:b] = np.nan
            stats["level"] += int(b - a)
    street = level(xz) if level is not None else g
    # a draped vertex next to a height: on the ground, so the segment between them ramps down to it
    has = np.isfinite(y)
    nb = np.zeros(n, dtype=bool)
    nb[1:] |= has[:-1]
    nb[:-1] |= has[1:]
    low = ~has & nb
    if low.any():
        y[low] = street[low]
        stats["grounded"] += int(low.sum())
    # ... and so do the draped vertices out to MOUTH_LEVEL_M from a covered stretch (ground over the
    # track): draped there, a vehicle stood on the terrain's 10 m height field, which slopes up the rock
    # face over the mouth (trams 12-22 m up at Vyšehrad and Muzeum, user 2026-12-21)
    cover = np.isfinite(y) & (g - y >= COVER_M)
    if cover.any():
        for i in np.flatnonzero(cover):
            for step in (1, -1):
                k = i + step
                while 0 <= k < n and abs(cum[k] - cum[i]) <= MOUTH_LEVEL_M:
                    if np.isfinite(y[k]) and not low[k]:
                        break
                    if not np.isfinite(y[k]):
                        y[k] = street[k]
                        stats["mouth"] += 1
                    k += step
    out = np.where(np.isfinite(y), sh.to_u16(np.nan_to_num(y, nan=sh.H_OFFSET_M)), sh.DRAPE)
    return out.astype(np.uint16), f, stats


def add_counts(total: dict, part: dict) -> None:
    for k, v in part.items():
        total[k] = total.get(k, 0) + v


def meet_at_nodes(
    polys: list[np.ndarray], ys: list[np.ndarray], frm: np.ndarray, to: np.ndarray, ground: Ground
) -> int:
    """Network edges: an edge end draped at a node where another edge ends with a height (a deck or a
    tunnel) takes that height, and its next vertex the ground's, so a car leaving a bridge ramps down
    instead of dropping onto the terrain under the deck end. Returns the edge ends changed."""
    at: dict[int, list[float]] = {}
    for k in range(len(ys)):
        for node, v in ((int(frm[k]), 0), (int(to[k]), -1)):
            if ys[k][v] != sh.DRAPE:
                at.setdefault(node, []).append(float(_metres(ys[k][[v]])[0]))
    changed = 0
    for k in range(len(ys)):
        y = ys[k]
        for node, v, w in ((int(frm[k]), 0, 1), (int(to[k]), -1, -2)):
            if y[v] != sh.DRAPE or node not in at:
                continue
            y = y.copy()
            end = float(np.mean(at[node]))
            y[v] = sh.to_u16(np.array([end]))[0]
            if len(y) > 1 and y[w] == sh.DRAPE:
                # never under the road's grade from the end: the DEM stood 5 m under the street graded
                # onto the Wilsonova ramp's deck end, and the lane dipped into a V (user 2026-12-17)
                run = float(np.hypot(*(polys[k][v] - polys[k][w])))
                low = end - ROAD_GRADE * run if end > float(ground(polys[k][[w]])[0]) else -np.inf
                y[w] = sh.to_u16(np.maximum(ground(polys[k][[w]]), low))[0]
            changed += 1
        ys[k] = y
    return changed


def bury(
    polys: list[np.ndarray],
    ys: list[np.ndarray],
    frm: np.ndarray,
    to: np.ndarray,
    tunnel: np.ndarray,
    ground: Ground,
) -> int:
    """Road tunnels go down from their mouths at BURY_GRADE until BURY_M of ground is over them, where the
    line between the mouths' heights runs higher: a street crosses over them there, and their cars came up
    through it (the Malovanka ramps, 0.8 m under the street). Returns the edges lowered."""
    import igraph

    ks = np.flatnonzero(tunnel)
    if not len(ks):
        return 0
    n = int(max(frm.max(), to.max())) + 1
    length = np.array([float(np.hypot(*np.diff(polys[k], axis=0).T).sum()) for k in ks])
    g = igraph.Graph(n=n, edges=np.column_stack([frm[ks], to[ks]]).tolist())
    inside = np.zeros(n, dtype=bool)
    inside[frm[ks]] = inside[to[ks]] = True
    open_ = np.zeros(n, dtype=bool)
    open_[frm[~tunnel]] = open_[to[~tunnel]] = True
    mouths = np.flatnonzero(inside & open_)
    if not len(mouths):
        return 0
    d = np.array(g.distances(mouths.tolist(), weights=length.tolist())).min(axis=0)
    lowered = 0
    for k, whole in zip(ks, length, strict=True):
        y = _metres(ys[k])
        s = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(polys[k], axis=0).T))])
        way = np.minimum(d[frm[k]] + s, d[to[k]] + whole - s)
        deep = np.minimum(BURY_M, BURY_GRADE * np.maximum(way - BURY_FROM_M, 0.0))
        low = np.where(np.isfinite(y) & (deep > 0), np.fmin(y, ground(polys[k]) - deep), y)
        if (low < y - 0.05).any():
            ys[k] = np.where(np.isfinite(y), sh.to_u16(low), ys[k]).astype(np.uint16)
            lowered += 1
    return lowered


def short_covers(
    polys: list[np.ndarray],
    frm: np.ndarray,
    to: np.ndarray,
    tunnel: np.ndarray,
    max_m: float = MIN_TRANSIT_RUN_M,
) -> np.ndarray:
    """Tunnel road edges in a connected run of tunnel edges shorter than `max_m` in all: a building
    passage or a short cover, at street level. Given FALLBACK_DEPTH_M (no heights of their own), cars
    there were drawn 8 m under the street in the x-ray tint, sunk into the road at the Klementinum
    passage (user 2026-12-22)."""
    parent = np.arange(int(max(frm.max(initial=0), to.max(initial=0))) + 1)

    def root(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = int(parent[a])
        return a

    ks = np.flatnonzero(tunnel)
    for k in ks:
        ra, rb = root(int(frm[k])), root(int(to[k]))
        if ra != rb:
            parent[ra] = rb
    total: dict[int, float] = {}
    for k in ks:
        r = root(int(frm[k]))
        total[r] = total.get(r, 0.0) + float(np.hypot(*np.diff(polys[k], axis=0).T).sum())
    out = np.zeros(len(tunnel), dtype=bool)
    for k in ks:
        out[k] = total[root(int(frm[k]))] < max_m
    return out


def join_edges(
    polys: list[np.ndarray],
    ys: list[np.ndarray],
    vfs: list[np.ndarray],
    frm: np.ndarray,
    to: np.ndarray,
    tunnel: np.ndarray,
    ground: Ground,
) -> int:
    """Network edges: a short open edge whose both end nodes meet tunnel edges, with COVER_M of ground
    over the line between the tunnels' heights at those nodes, is a tunnel edge too (the edge between
    two pieces of one mapped tunnel). Updates `tunnel`, heights and flags in place; returns the count."""
    node_y: dict[int, float] = {}
    for k in np.flatnonzero(tunnel):
        y = _metres(ys[k])
        for node, yy in ((int(frm[k]), y[0]), (int(to[k]), y[-1])):
            if np.isfinite(yy):
                node_y[node] = float(yy)
    joined = 0
    for k in np.flatnonzero(~tunnel):
        a, b = int(frm[k]), int(to[k])
        if a not in node_y or b not in node_y or (vfs[k] & sh.V_DECK).any():
            continue
        p = polys[k]
        cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
        if cum[-1] > GAP_MAX_M:
            continue
        yi = node_y[a] + (node_y[b] - node_y[a]) * cum / max(cum[-1], 1e-9)
        if (ground(p) - yi >= COVER_M).all():
            ys[k] = sh.to_u16(yi)
            vfs[k] = vfs[k] | np.uint8(sh.V_UNDER)
            tunnel[k] = True
            joined += 1
    return joined
