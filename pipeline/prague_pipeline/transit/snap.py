"""Snap transit shapes to mapped tracks and offset road shapes onto the kerb lane (pure functions).

All coordinates are metres in EPSG:5514 (x east-ish, y north-ish), so the right of a travel
direction (dx, dy) is (dy, -dx). GTFS shapes are drawn on the centre line of a street or between
the two tracks; the vehicles must run where they really run:

- tram: on the OSM `railway=tram` track to the right of the travel direction (right-hand running;
  Prague maps every track as its own way). A single track is that track.
- rail: on the nearest `railway=rail` track that runs the same way, preferring main tracks over
  service (yard) tracks.
- bus, trolleybus: on the kerb lane of the road they follow (`LaneModel`).

A greedy choice with hysteresis (a candidate on the way the shape is already on, or on a way that
shares a vertex with it, gets a bonus) keeps the result from flicking between parallel tracks.
`Resampled.s_old` / `s_new` give the arc length of every kept vertex along the input and along the
output, so stop distances move with the shape (`remap_dist`).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import shapely

STEP_M = 5.0  # tracks: vertices at most this far apart
ROAD_STEP_M = 10.0
TRAM_RADIUS_M = 4.0
RAIL_RADIUS_M = 6.0
MAX_ANGLE_DEG = 40.0
SIDE_EPS_M = 0.3  # a track this close to the shape counts as "on" it, not to its right or left
LEFT_PENALTY = 3.0  # tram: a track that is not to the right costs this much more
DIST_WEIGHT = 0.25
STICK_BONUS = 1.0  # same way, or one that shares a vertex with the previous way
SERVICE_PENALTY = 2.0  # rail: yard and siding tracks
LANE_M = 3.2
FALLBACK_OFFSET_M = 1.6
ROAD_RADIUS_M = 8.0
ROAD_MAX_ANGLE_DEG = 55.0
EDGE_MARGIN_M = 1.4  # half a bus and a hand: it stays this far inside the edge of the road
OFFSET_RATE = 0.35  # m of lateral change per m along the shape at most
DIR_SPAN = 2  # travel direction from the vertices this many steps either side


def resample(xy: np.ndarray, step: float) -> tuple[np.ndarray, np.ndarray]:
    """The polyline with vertices inserted so no segment exceeds `step`; also the arc length of each
    output vertex along the input."""
    xy = np.asarray(xy, dtype=float)
    seg = np.diff(xy, axis=0)
    length = np.hypot(seg[:, 0], seg[:, 1])
    parts = np.maximum(np.ceil(length / step), 1).astype(int)
    idx = np.repeat(np.arange(len(seg)), parts)
    t = np.concatenate([np.arange(p) / p for p in parts])
    pts = np.vstack([xy[:-1][idx] + seg[idx] * t[:, None], xy[-1:]])
    s0 = np.concatenate([[0.0], np.cumsum(length)])
    s = np.concatenate([s0[:-1][idx] + length[idx] * t, s0[-1:]])
    return pts, s


def arc(xy: np.ndarray) -> np.ndarray:
    return np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])


def directions(pts: np.ndarray, span: int = DIR_SPAN) -> np.ndarray:
    """Unit travel direction at every vertex, from the vertices `span` steps away."""
    n = len(pts)
    lo = np.clip(np.arange(n) - span, 0, n - 1)
    hi = np.clip(np.arange(n) + span, 0, n - 1)
    d = pts[hi] - pts[lo]
    norm = np.hypot(d[:, 0], d[:, 1])
    bad = norm < 1e-9
    d[bad] = (pts[-1] - pts[0]) if n > 1 else (1.0, 0.0)
    norm = np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)
    return d / norm[:, None]


class LineIndex:
    """Segments of a set of ways, with a tree and the way adjacency (ways sharing a vertex)."""

    def __init__(self, geoms: np.ndarray, **attrs: np.ndarray):
        geoms = np.asarray(geoms, dtype=object)
        parts, src = shapely.get_parts(geoms, return_index=True) if len(geoms) else (geoms, np.zeros(0, int))
        ok = shapely.get_type_id(parts) == 1
        parts, src = parts[ok], src[ok]
        self.attrs = {k: np.asarray(v)[src] for k, v in attrs.items()}
        self.way_src = src
        coords, idx = shapely.get_coordinates(parts, return_index=True)
        same = idx[1:] == idx[:-1]
        a, b, self.way = coords[:-1][same], coords[1:][same], idx[:-1][same]
        keep = np.hypot(*(b - a).T) > 1e-6
        self.a, self.b, self.way = a[keep], b[keep], self.way[keep]
        self.tree = (
            shapely.STRtree(shapely.linestrings(np.stack([self.a, self.b], axis=1))) if len(self.a) else None
        )
        key = np.rint(coords * 100).astype(np.int64)
        vkey = key[:, 0] * 4_000_000_007 + key[:, 1]
        by_vertex: dict[int, set[int]] = {}
        for v, w in zip(vkey.tolist(), idx.tolist(), strict=True):
            by_vertex.setdefault(v, set()).add(w)
        self.adj: dict[int, set[int]] = {}
        for ws in by_vertex.values():
            if len(ws) > 1:
                for w in ws:
                    self.adj.setdefault(w, set()).update(ws)

    def __len__(self) -> int:
        return len(self.a)

    def candidates(
        self, pts: np.ndarray, dirs: np.ndarray, radius: float, max_angle: float
    ) -> dict[str, np.ndarray]:
        """Per (point, way) the nearest compatible segment within `radius`: point index `pi`, `way`, foot
        point `q`, `dist`, signed `side` (negative = right of travel), `fwd` (travel along the segment)."""
        empty = {
            "pi": np.zeros(0, int), "way": np.zeros(0, int), "q": np.zeros((0, 2)),
            "dist": np.zeros(0), "side": np.zeros(0), "fwd": np.zeros(0, bool),
        }  # fmt: skip
        if self.tree is None or not len(pts):
            return empty
        pi, si = self.tree.query(shapely.points(pts), predicate="dwithin", distance=radius)
        p, d = pts[pi], dirs[pi]
        a, ab = self.a[si], self.b[si] - self.a[si]
        len2 = (ab**2).sum(axis=1)
        t = np.clip(((p - a) * ab).sum(axis=1) / len2, 0.0, 1.0)
        q = a + t[:, None] * ab
        dq = q - p
        dist = np.hypot(dq[:, 0], dq[:, 1])
        dot = (d * ab).sum(axis=1) / np.sqrt(len2)
        ok = (dist <= radius) & (np.abs(dot) >= np.cos(np.radians(max_angle)))
        pi, si, q, dist, dq, d, dot = pi[ok], si[ok], q[ok], dist[ok], dq[ok], d[ok], dot[ok]
        way = self.way[si]
        order = np.lexsort((dist, way, pi))
        pi, way, q, dist, dq, d, dot = (
            pi[order],
            way[order],
            q[order],
            dist[order],
            dq[order],
            d[order],
            dot[order],
        )
        first = np.ones(len(pi), bool)
        first[1:] = (pi[1:] != pi[:-1]) | (way[1:] != way[:-1])
        side = d[:, 0] * dq[:, 1] - d[:, 1] * dq[:, 0]
        return {
            "pi": pi[first], "way": way[first], "q": q[first], "dist": dist[first],
            "side": side[first], "fwd": dot[first] > 0,
        }  # fmt: skip

    def nearest(self, xy: np.ndarray, radius: float) -> np.ndarray:
        """Way index of the nearest segment within `radius` per point, -1 when none."""
        out = np.full(len(xy), -1, dtype=np.int64)
        if self.tree is None or not len(xy):
            return out
        res, _ = self.tree.query_nearest(
            shapely.points(xy), max_distance=radius, return_distance=True, all_matches=False
        )
        out[res[0]] = self.way[res[1]]
        return out


@dataclass
class Snapped:
    xy: np.ndarray  # the new vertices
    s_old: np.ndarray  # arc length along the input shape at each new vertex
    s_new: np.ndarray  # arc length along the new shape
    on_track: np.ndarray  # per resampled input vertex: snapped
    seg_len: np.ndarray  # length of each resampled input segment (for shares)


def _build(pts: np.ndarray, s: np.ndarray, new: np.ndarray, on: np.ndarray) -> Snapped:
    """Drop duplicates and vertices that step back against the travel direction."""
    keep = [0]
    for i in range(1, len(new)):
        j = keep[-1]
        step = new[i] - new[j]
        fwd = float(step @ (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]))
        if np.hypot(*step) < 0.05 or (fwd < 0 and np.hypot(*step) < 2.0 * STEP_M):
            continue
        keep.append(i)
    if keep[-1] != len(new) - 1:
        keep.append(len(new) - 1)
    k = np.array(keep)
    xy = new[k]
    return Snapped(xy, s[k], arc(xy), on, np.hypot(*np.diff(pts, axis=0).T))


def snap_to_tracks(
    shape: np.ndarray, index: LineIndex, *, right_hand: bool, radius: float, service: np.ndarray | None = None
) -> Snapped:
    """Snap `shape` (n, 2) onto the ways of `index`; vertices with no compatible way within `radius` stay.

    `right_hand`: prefer the way to the right of travel (trams); else the nearest way, with
    `service[way]` as an extra cost (rail yards)."""
    pts, s = resample(shape, STEP_M)
    n = len(pts)
    dirs = directions(pts)
    c = index.candidates(pts, dirs, radius, MAX_ANGLE_DEG)
    bounds = np.searchsorted(c["pi"], np.arange(n + 1))
    cost = c["dist"] * DIST_WEIGHT if right_hand else c["dist"].copy()
    if right_hand:
        cost += np.where(c["side"] <= -SIDE_EPS_M, 0.0, LEFT_PENALTY)
    elif service is not None:
        cost += np.where(service[c["way"]], SERVICE_PENALTY, 0.0)
    new = pts.copy()
    on = np.zeros(n, dtype=bool)
    prev = -1
    ways = c["way"]
    for i in range(n):
        lo, hi = bounds[i], bounds[i + 1]
        if lo == hi:
            continue
        cc = cost[lo:hi]
        if prev >= 0:
            near = index.adj.get(prev, ())
            bonus = np.fromiter(
                (STICK_BONUS if (w == prev or w in near) else 0.0 for w in ways[lo:hi].tolist()),
                float,
                hi - lo,
            )
            cc = cc - bonus
        k = lo + int(np.argmin(cc))
        new[i] = c["q"][k]
        on[i] = True
        prev = int(ways[k])
    return _build(pts, s, new, on)


def remap_dist(dist: np.ndarray, snapped: Snapped) -> np.ndarray:
    """Distances along the input shape -> along the snapped one (monotone)."""
    return np.interp(dist, snapped.s_old, snapped.s_new)


def snapped_share(sn: Snapped) -> tuple[float, float]:
    """(length of the input on a track, total input length), metres."""
    on = sn.on_track[:-1] & sn.on_track[1:]
    return float(sn.seg_len[on].sum()), float(sn.seg_len.sum())


# roads ----------------------------------------------------------------------------------------
class LaneModel:
    """Kerb-lane offsets from the drivable graph (06 edges)."""

    def __init__(
        self,
        geoms: np.ndarray,
        lanes_fwd: np.ndarray,
        lanes_bwd: np.ndarray,
        oneway: np.ndarray,
        width: np.ndarray,
        single_lane_way: np.ndarray,
    ):
        self.index = LineIndex(
            geoms, lf=lanes_fwd, lb=lanes_bwd, one=oneway, width=width, single=single_lane_way
        )

    def offsets(self, pts: np.ndarray, dirs: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Per vertex: (metres its lane lies right of the centreline, metres the vertex does, matched)."""
        n = len(pts)
        out = np.full(n, FALLBACK_OFFSET_M)
        have = np.zeros(n)
        matched = np.zeros(n, dtype=bool)
        c = self.index.candidates(pts, dirs, ROAD_RADIUS_M, ROAD_MAX_ANGLE_DEG)
        if not len(c["pi"]):
            return out, have, matched
        # nearest candidate per point, a carriageway against the bus only where there is no other
        against = self.index.attrs["one"][c["way"]].astype(bool) & ~c["fwd"]
        order = np.lexsort((c["dist"] + ROAD_RADIUS_M * against, c["pi"]))
        pi = c["pi"][order]
        first = np.ones(len(pi), bool)
        first[1:] = pi[1:] != pi[:-1]
        sel = order[first]
        w, fwd, p = c["way"][sel], c["fwd"][sel], c["pi"][sel]
        a = self.index.attrs
        lf, lb = a["lf"][w].astype(float), a["lb"][w].astype(float)
        one = a["one"][w].astype(bool)
        lanes = np.where(fwd, lf, lb)
        off = np.where(one, np.where(fwd, (lf / 2 - 0.5) * LANE_M, FALLBACK_OFFSET_M), (lanes - 0.5) * LANE_M)
        # a bus lane on a one-way contraflow edge or a road with no lanes mapped: the fallback
        off = np.where(lanes <= 0, FALLBACK_OFFSET_M, off)
        cap = np.maximum(a["width"][w].astype(float) / 2 - EDGE_MARGIN_M, 0.0)
        off = np.where(a["single"][w].astype(bool), 0.0, np.minimum(off, cap))
        out[p], matched[p] = off, True
        # (in a contraflow lane the line of the timetable is the best there is)
        have[p] = np.where(one & ~fwd, 0.0, c["side"][sel])
        return out, have, matched


def over_kerb(xy: np.ndarray, model: LaneModel, half: float, slack: float) -> tuple[np.ndarray, np.ndarray]:
    """(points every few metres along `xy`, a vehicle `half` wide to each side is over the edge of the road
    there by more than `slack`). Where no road runs along, nothing is said (see pack/off_road.py)."""
    pts, _ = resample(xy, STEP_M)
    c = model.index.candidates(pts, directions(pts, span=1), ROAD_RADIUS_M, MAX_ANGLE_DEG)
    room = model.index.attrs["width"][c["way"]].astype(float) / 2 + slack
    inside = np.abs(c["side"]) + half <= room
    near, good = (np.zeros(len(pts), dtype=bool) for _ in range(2))
    near[c["pi"]] = True
    good[c["pi"][inside]] = True
    return pts, near & ~good


def limit_rate(off: np.ndarray, s: np.ndarray, rate: float = OFFSET_RATE) -> np.ndarray:
    """Make the offset change by at most `rate` m per m along the shape (a lane drop is a taper)."""
    off = off.copy()
    ds = np.diff(s)
    for i in range(1, len(off)):
        off[i] = min(off[i], off[i - 1] + rate * ds[i - 1])
    for i in range(len(off) - 2, -1, -1):
        off[i] = min(off[i], off[i + 1] + rate * ds[i])
    return off


def even_rate(off: np.ndarray, s: np.ndarray, rate: float = OFFSET_RATE) -> np.ndarray:
    """As limit_rate, but to both sides alike: the middle of what is reached from below and from above."""
    return (limit_rate(off, s, rate) - limit_rate(-off, s, rate)) / 2


def _median(v: np.ndarray) -> np.ndarray:
    """Of each value and its two neighbours: one vertex at a junction does not pull the bus aside."""
    if len(v) < 3:
        return v
    p = np.r_[v[0], v, v[-1]]
    return np.median(np.stack([p[:-2], p[1:-1], p[2:]]), axis=0)


def offset_right(pts: np.ndarray, off: np.ndarray) -> np.ndarray:
    """Move each vertex `off[i]` metres to the right of the travel direction (mitred, bisector)."""
    n = len(pts)
    seg = np.diff(pts, axis=0)
    ln = np.maximum(np.hypot(seg[:, 0], seg[:, 1]), 1e-9)
    u = seg / ln[:, None]
    nrm = np.column_stack([u[:, 1], -u[:, 0]])  # right normal per segment
    vn = np.zeros((n, 2))
    vn[0], vn[-1] = nrm[0], nrm[-1]
    if n > 2:
        m = nrm[:-1] + nrm[1:]
        mlen = np.maximum(np.hypot(m[:, 0], m[:, 1]), 1e-9)
        m = m / mlen[:, None]
        cos_half = np.clip((m * nrm[1:]).sum(axis=1), 0.5, 1.0)  # miter limit: at most 2x
        vn[1:-1] = m / cos_half[:, None]
    return pts + vn * off[:, None]


def offset_shape(shape: np.ndarray, model: LaneModel) -> tuple[Snapped, np.ndarray, float]:
    """A road shape moved to the kerb lane: (result, per-vertex offset, share of vertices matched)."""
    pts, s = resample(shape, ROAD_STEP_M)
    dirs = directions(pts, span=1)
    lane, have, matched = model.offsets(pts, dirs)
    # from where the line lies, not from the middle of the road: many lines are drawn in the right lane
    # already, and the bus drove on the pavement (user 2026-12-29)
    off = even_rate(limit_rate(lane, s) - _median(have), s)
    new = offset_right(pts, off)
    sn = Snapped(new, s, arc(new), matched, np.hypot(*np.diff(pts, axis=0).T))
    return sn, off, float(matched.mean())
