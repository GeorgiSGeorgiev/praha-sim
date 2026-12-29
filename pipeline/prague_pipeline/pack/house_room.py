"""Room between the houses along the streets (user 2026-12-28: "during turns cars can go through building
corners").

The simulation drives each direction of a small street 1.6 m beside its line; a yard's way or an old lane is
narrower than that, and cars cut through the corners of 170 houses though the middle was free. So each
street that needs it gets the free room to the right and left of its line, every STEP_M: from the line to
the first house wall beside a car standing there. The web lays the lanes over by it (sim/traffic/
house-room.ts). The openings of passages are free, their sides are walls. And round each junction where a
turning car could reach a house the wall itself is given as points (`corners`; sim/traffic/house-turns.ts
turns later there, or swings out). Checked by web/tests/unit/walls-pilot.test.ts.
"""

from __future__ import annotations

import numpy as np
import shapely

STEP_M = 3.0  # web sim/traffic/track-room.ts ROOM_STEP_M
FINE_M = 1.0
WALL_M = 0.5  # the walls are looked at as points this far apart
CAR_HALF_M = 2.4  # half a car's length, and a little
REACH_M = 6.3
UNIT_M = 0.01
NONE = 10000
DEEP_M = 2.0  # a line deeper in a house runs under or through it: left alone
OWN_M = 1.0  # walls this near the one a line runs behind are the same wall
SPARE_M = 0.35  # rows are kept where a car in its lane has less than this beside it
CAR_M = 0.9
LANE_M = 3.2
NODE_M = 14.0  # a turn's curve ends this far from the node
CORNER_UNIT_M = 0.12  # web sim/data/network.ts
CUT_M = 1.3  # a turn comes this much nearer to the inner corner than the lanes themselves
SWING_OUT_M = 1.6  # ... and one that keeps off that corner this much farther out, to a wall opposite
WALL_THIN_M = 0.6  # points of one node are at least about this far apart


class Walls:
    def __init__(self, foot: np.ndarray, open_: np.ndarray):
        foot = np.asarray(foot, dtype=object)
        solid = shapely.union_all(shapely.make_valid(foot))
        if len(open_):
            solid = shapely.difference(solid, shapely.union_all(open_))
        self.parts = np.array([q for q in shapely.get_parts(solid) if q.geom_type == "Polygon"], dtype=object)
        shapely.prepare(self.parts)
        self.tree = shapely.STRtree(self.parts)
        rings = shapely.segmentize(shapely.boundary(self.parts), WALL_M)
        self.xz = shapely.get_coordinates(rings)
        self.points = shapely.STRtree(shapely.points(self.xz))

    def free(self, p: np.ndarray, d: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Metres free to the right (-dz, dx) and left of points `p` going `d` (unit); inf: nothing near."""
        n = len(p)
        right, left = np.full(n, np.inf), np.full(n, np.inf)
        pts = shapely.points(p)
        i, j = self.points.query(pts, predicate="dwithin", distance=float(np.hypot(REACH_M, CAR_HALF_M)))
        if not len(i):
            return right, left
        r = self.xz[j] - p[i]
        ahead = np.abs((r * d[i]).sum(axis=1)) <= CAR_HALF_M
        i, r = i[ahead], r[ahead]
        v = r[:, 1] * d[i, 0] - r[:, 0] * d[i, 1]
        inside = np.zeros(n, dtype=bool)
        inside[self.tree.query(pts, predicate="within")[0]] = True
        ok = ~inside[i]
        np.minimum.at(right, i[ok & (v >= 0)], v[ok & (v >= 0)])
        np.minimum.at(left, i[ok & (v < 0)], -v[ok & (v < 0)])
        for k in np.unique(i[~ok]):  # a line drawn a little behind a wall: out on that wall's side
            w = v[i == k]
            near = w[np.argmin(np.abs(w))]
            if abs(near) > DEEP_M:
                continue
            s = 1.0 if near >= 0 else -1.0
            # (all of this wall within the car's length: it must be passed by its farthest point)
            wall = float((s * w[np.abs(w - near) < OWN_M]).max())
            beyond = s * w[s * w > wall + OWN_M]
            far = float(beyond.min()) if len(beyond) else np.inf
            (right if s > 0 else left)[k] = far
            (left if s > 0 else right)[k] = -max(wall, 0.0)
        return right, left


def body_reach(lanes_f: int, lanes_b: int) -> float:
    """How far from its line the bodies in a street's outer lanes reach (m)."""
    most = max(int(lanes_f), int(lanes_b))
    return (most * LANE_M if lanes_b > 0 and lanes_f > 0 else most * LANE_M / 2) - LANE_M / 2 + CAR_M


def rows(
    polys: list[np.ndarray],
    skip: np.ndarray,
    lanes_f: np.ndarray,
    lanes_b: np.ndarray,
    walls: Walls | None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """(edge, start, right, left): the rows of the streets that need them (i16, UNIT_M; NONE: free)."""
    none = np.zeros(0, np.int16)
    if walls is None:
        return np.zeros(0, np.uint32), np.zeros(1, np.uint32), none, none
    edge, start, out_r, out_l = [], [0], [], []
    for k, p in enumerate(polys):
        if skip[k]:
            continue
        cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        if cum[-1] < 0.5:
            continue
        n = int(np.ceil(round(cum[-1], 2) / STEP_M)) + 1
        s = np.minimum(np.arange(0.0, (n - 1) * STEP_M + 0.1, FINE_M), cum[-1])
        g = shapely.linestrings(p)
        c = shapely.get_coordinates(shapely.line_interpolate_point(g, s))
        a = shapely.get_coordinates(shapely.line_interpolate_point(g, np.maximum(s - 0.4, 0)))
        b = shapely.get_coordinates(shapely.line_interpolate_point(g, np.minimum(s + 0.4, cum[-1])))
        d = b - a
        d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
        right, left = walls.free(c, d)
        reach = body_reach(lanes_f[k], lanes_b[k]) + SPARE_M
        if min(right.min(), left.min()) >= reach:
            continue
        at = np.minimum(np.rint(s / STEP_M).astype(int), n - 1)
        lo = np.full((2, n), np.inf)
        for m, side in enumerate((right, left)):
            np.minimum.at(lo[m], at, side)
        lo = np.where(lo < REACH_M, np.floor(np.maximum(lo, -DEEP_M - 1) / UNIT_M), NONE)
        edge.append(k)
        start.append(start[-1] + n)
        out_r.append(lo[0].astype(np.int16))
        out_l.append(lo[1].astype(np.int16))
    if not edge:
        return np.zeros(0, np.uint32), np.zeros(1, np.uint32), none, none
    return np.array(edge, np.uint32), np.array(start, np.uint32), np.concatenate(out_r), np.concatenate(out_l)


def corners(
    polys: list[np.ndarray],
    skip: np.ndarray,
    lanes_f: np.ndarray,
    lanes_b: np.ndarray,
    ends: tuple[np.ndarray, np.ndarray],
    node_xz: np.ndarray,
    walls: Walls | None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """(node, start, dx, dz): the wall points a car turning there could reach (u8, CORNER_UNIT_M, 128 = 0)."""
    none = np.zeros(0, np.uint8)
    out, start, dx, dz = [], [0], [], []
    at: dict[int, list[tuple[int, bool]]] = {}
    for k in np.flatnonzero(~skip):
        at.setdefault(int(ends[0][k]), []).append((int(k), False))
        at.setdefault(int(ends[1][k]), []).append((int(k), True))
    for n in sorted(at) if walls is not None else []:
        if len(at[n]) < 2:
            continue
        near = walls.points.query(shapely.Point(node_xz[n]), predicate="dwithin", distance=NODE_M)
        if not len(near):
            continue
        p = walls.xz[np.unique(near)]
        pts = shapely.points(p)
        gap = np.full(len(p), np.inf)
        for k, back in at[n]:
            c = polys[k][::-1] if back else polys[k]
            own = shapely.distance(shapely.linestrings(c), pts) - body_reach(lanes_f[k], lanes_b[k])
            gap = np.minimum(gap, own)
        if gap.min() > CUT_M:  # (no corner in the way: nothing makes it swing out)
            continue
        p = np.rint((p[gap <= CUT_M + SWING_OUT_M] - node_xz[n]) / CORNER_UNIT_M).astype(int) + 128
        _, i = np.unique((p // int(WALL_THIN_M / CORNER_UNIT_M)), axis=0, return_index=True)
        p = p[np.sort(i)].clip(0, 255)
        out.append(n)
        start.append(start[-1] + len(p))
        dx.append(p[:, 0].astype(np.uint8))
        dz.append(p[:, 1].astype(np.uint8))
    if not out:
        return np.zeros(0, np.uint32), np.zeros(1, np.uint32), none, none
    return np.array(out, np.uint32), np.array(start, np.uint32), np.concatenate(dx), np.concatenate(dz)
