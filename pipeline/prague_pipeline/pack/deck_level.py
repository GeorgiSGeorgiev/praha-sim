"""One surface where decks meet: junctions on bridges, and the ground beside them.

OSM maps a junction on a bridge as a dozen short ways, each a deck of its own whose height followed its own
line through IPR's noisy bridge model. At the Čechův most junction they waved by up to 0.5 m against each
other, and the road decks covered the tram tracks in pieces (user 2026-12-23: "the tram tracks look broken").
Tracks lie only 3 cm over the road. Rules:

- `even_decks`: where decks overlap, all of them take one smooth surface (a weighted mean of their heights
  around the point), eased in along each line; a tram track then lies on top of every road deck across its
  whole width.
- `Under`: the ground beside and under a deck never stands over it (the DEM of the bridgehead lay 0.7 m over
  the decks and hid them).
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid

SAMPLE_M = 1.5
REACH_M = 9.0  # decks this near a point shape the surface there ...
SIGMA_M = 4.0
SAME_M = 1.0  # ... where they lie at one level (a deck over another is another surface)
EASE_M = 6.0  # a line eases into the common surface over this length
OVER_M = 0.6  # a road deck this far over a track at most covers it (more is another level)
OVER_CELLS = 0.8  # ground vertices this near a deck (cells) can carry a triangle over its edge
UNDER_MAX_M = 2.5  # ground higher than this over a deck is a bank the deck runs into, not its bridgehead


def _rows(lines: pd.DataFrame, bh) -> np.ndarray:
    ok = lines["bridge"].to_numpy(dtype=bool) & (bh.group >= 0)
    if "deck_drop" in lines:
        ok &= ~lines["deck_drop"].to_numpy(dtype=bool)
    return np.array([r for r in np.flatnonzero(ok).tolist() if r not in bh.hung], dtype=int)


def _samples(lines: pd.DataFrame, bh, dem: Grid, rows: np.ndarray) -> tuple:
    """(row index into `rows`, s, xz, height, unit normal) every SAMPLE_M of every deck."""
    geoms = lines["geometry"].to_numpy()
    ri, ss, pts, hh = [], [], [], []
    for k, row in enumerate(rows.tolist()):
        g = geoms[row]
        s = np.linspace(0.0, g.length, max(int(np.ceil(g.length / SAMPLE_M)), 1) + 1)
        c = shapely.get_coordinates(shapely.line_interpolate_point(g, s))
        ri.append(np.full(len(s), k))
        ss.append(s)
        pts.append(c)
        hh.append(bh.heights(row, c, dem))
    xz = np.concatenate(pts)
    ri = np.concatenate(ri)
    d = np.gradient(xz, axis=0) if len(xz) > 1 else np.ones_like(xz)
    first = np.r_[True, ri[1:] != ri[:-1]]
    last = np.r_[first[1:], True]
    nxt = np.minimum(np.arange(len(xz)) + 1, len(xz) - 1)
    prv = np.maximum(np.arange(len(xz)) - 1, 0)
    d[first] = xz[nxt[first]] - xz[first]
    d[last] = xz[last] - xz[prv[last]]
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
    return ri, np.concatenate(ss), xz, np.concatenate(hh), np.column_stack([-d[:, 1], d[:, 0]])


def even_decks(lines: pd.DataFrame, bh, dem: Grid, tram_cls: int = 2) -> dict:
    """Fills bh.even (row -> (geometry, s, metres)); counts. After every other deck height is known."""
    rows = _rows(lines, bh)
    out = {"decks_evened": 0, "decks_evened_max_m": 0.0, "tracks_raised_m": 0.0}
    if len(rows) < 2:
        return out
    geoms = lines["geometry"].to_numpy()[rows]
    half = lines["width_m"].to_numpy(dtype=float)[rows] / 2
    ri, s, xz, h, nrm = _samples(lines, bh, dem, rows)
    pads = shapely.STRtree(shapely.buffer(geoms, half, cap_style="flat"))
    p = shapely.points(xz)
    # crowded: another deck at this level runs under or into this one's width here
    crowd = np.zeros(len(xz), dtype=bool)
    qi, pi = pads.query(p, predicate="dwithin", distance=1.0)
    m = ri[qi] != pi
    qi, pi = qi[m], pi[m]
    along = shapely.line_locate_point(geoms[pi], p[qi])
    start = np.r_[np.flatnonzero(np.r_[True, ri[1:] != ri[:-1]]), len(ri)]
    other = np.empty(len(qi))
    for k in np.unique(pi):
        w = pi == k
        a, b = start[k], start[k + 1]
        other[w] = np.interp(along[w], s[a:b], h[a:b])
    near = np.abs(other - h[qi]) < SAME_M
    ends = (along[near] > 0.5) & (along[near] < shapely.length(geoms[pi[near]]) - 0.5)
    crowd[qi[near][ends]] = True
    if not crowd.any():
        return out
    tree = shapely.STRtree(p)
    even = h.copy()
    want = np.zeros(len(xz))
    for k in np.unique(ri[crowd]).tolist():
        a, b = start[k], start[k + 1]
        c = s[a:b][crowd[a:b]]
        want[a:b] = 1 - np.clip(np.min(np.abs(s[a:b, None] - c[None, :]), axis=1) / EASE_M, 0, 1)
    todo = np.flatnonzero(want > 0)
    a, j = tree.query(p[todo], predicate="dwithin", distance=REACH_M)
    i = todo[a]
    m = np.abs(h[j] - h[i]) < SAME_M
    a, i, j = a[m], i[m], j[m]
    w = np.exp(-((xz[j] - xz[i]) ** 2).sum(axis=1) / (2 * SIGMA_M**2)) * half[ri[j]]
    mean = np.bincount(a, w * h[j], len(todo)) / np.bincount(a, w, len(todo))
    even[todo] += (mean - h[todo]) * want[todo]
    # tracks on top of the roads across their whole width
    kind, cls = lines["kind"].to_numpy()[rows], lines["cls"].to_numpy()[rows]
    tram = (kind == 1) & (cls == tram_cls)
    road = kind == 0
    up = np.zeros(len(xz))
    ti = np.flatnonzero(tram[ri] & crowd)
    for off in (-0.95, 0.0, 0.95):
        q = shapely.points(xz[ti] + nrm[ti] * (half[ri[ti]] * off)[:, None])
        a, b = pads.query(q, predicate="intersects")
        m = road[b]
        a, b = a[m], b[m]
        al = shapely.line_locate_point(geoms[b], q[a])
        for k in np.unique(b):
            w = b == k
            hr = np.interp(al[w], s[start[k] : start[k + 1]], even[start[k] : start[k + 1]])
            d = hr - even[ti[a[w]]]
            np.maximum.at(up, ti[a[w]], np.where(d < OVER_M, np.maximum(d, 0), 0))
    # a running maximum, so the ribbon between two samples is clear too
    upm = np.maximum(up, np.maximum(np.r_[0, up[:-1]] * np.r_[False, ri[1:] == ri[:-1]],
                                    np.r_[up[1:], 0] * np.r_[ri[1:] == ri[:-1], False]))  # fmt: skip
    even += upm
    for k in np.unique(ri[want > 0]).tolist():
        a, b = start[k], start[k + 1]
        d = even[a:b] - h[a:b]
        if np.abs(d).max() < 0.01:
            continue
        bh.even[int(rows[k])] = (geoms[k], s[a:b], d)
        out["decks_evened"] += 1
    out["decks_evened_max_m"] = round(float(np.abs(even - h).max()), 2)
    out["tracks_raised_m"] = round(float(upm.max()), 2)
    return out


class Under:
    """The ground at decks: never over them."""

    def __init__(self, lines: pd.DataFrame, bh, dem: Grid):
        rows = _rows(lines, bh)
        self.tree = None
        if not len(rows):
            return
        ri, _, self.xz, self.h, _ = _samples(lines, bh, dem, rows)
        self.half = lines["width_m"].to_numpy(dtype=float)[rows][ri] / 2
        self.tree = shapely.STRtree(shapely.points(self.xz))
        self.reach = float(self.half.max())

    def cap(self, h: np.ndarray, x: np.ndarray, z: np.ndarray, cell: float) -> int:
        """Lowers ground vertices (in place) that stand over a deck beside them; returns how many."""
        if self.tree is None or not len(h):
            return 0
        far = OVER_CELLS * cell
        i, j = self.tree.query(shapely.points(x, z), predicate="dwithin", distance=far + self.reach)
        d = np.maximum(np.hypot(self.xz[j, 0] - x[i], self.xz[j, 1] - z[i]) - self.half[j], 0.0)
        over = h[i] - self.h[j]
        ok = (d < far) & (over > 0) & (over < UNDER_MAX_M)
        most = np.full(len(h), np.inf)
        np.minimum.at(most, i[ok], self.h[j[ok]] + 0.1 * d[ok])
        low = most < h
        h[low] = most[low]
        return int(low.sum())
