"""Car lanes kept clear of the houses.

An OSM centre line may run closer to a house than half a carriageway, or a little inside its plan (the
line was drawn under the Dancing House's overhanging tower, so cars drove through it, 2026-12-23). The
line is moved away from the house, to the middle where a street is narrow, and the shift fades out along
the road. It is a function of position only, so ways, graph edges, nodes and crossings stay joined.
"""

from __future__ import annotations

import numpy as np
import shapely

STEP_M = 2.0  # spacing of the points a line is measured at
LANE_M = 3.25
CAR_M = 1.3  # from the outer lane's middle to the wall: half a car and a hand
MAX_M = 3.6  # a line is never moved further
DEEP_M = 2.0  # a line deeper in a house is a passage or a mapping error: left alone
FADE = 0.12  # metres of shift lost per metre along the road
MIN_AREA_M2 = 15.0


class Clearance:
    """The shift of the car ways `lines` away from `buildings`; `fixed` ways (tunnels, bridges, passages)
    stay where they are, and so do their ends."""

    def __init__(self, lines: np.ndarray, lanes: np.ndarray, fixed: np.ndarray, buildings: np.ndarray):
        self.b = buildings[shapely.area(buildings) >= MIN_AREA_M2]
        self.tree = shapely.STRtree(self.b)
        dense = shapely.segmentize(lines, STEP_M)
        c, part = shapely.get_coordinates(dense, return_index=True)
        key, self.of = np.unique(np.round(c, 2), axis=0, return_inverse=True)
        self.of = self.of.ravel()
        self.p = key
        need = np.zeros(len(key))
        np.maximum.at(need, self.of, (np.maximum(lanes, 1) - 1)[part] * LANE_M / 2 + CAR_M)
        self.need = need
        self.pin = np.zeros(len(key), bool)
        self.pin[self.of[fixed[part]]] = True
        same = part[1:] == part[:-1]
        self.a, self.z = self.of[:-1][same], self.of[1:][same]
        self.d = self._spread(self._push())
        self.nodes = shapely.STRtree(shapely.points(self.p))

    def _gap(self, p: np.ndarray, reach: float) -> tuple[np.ndarray, np.ndarray]:
        """Signed distance to the nearest house (negative inside) and the unit vector away from it."""
        pts = shapely.points(p)
        gap, away = np.full(len(p), reach), np.zeros((len(p), 2))
        i, j = self.tree.query_nearest(pts, max_distance=reach, all_matches=False)
        if not len(i):
            return gap, away
        edge = shapely.boundary(self.b[j])
        q = shapely.get_coordinates(
            shapely.line_interpolate_point(edge, shapely.line_locate_point(edge, pts[i]))
        )
        v = p[i] - q
        r = np.hypot(v[:, 0], v[:, 1])
        inside = shapely.contains(self.b[j], pts[i])
        sign = np.where(inside, -1.0, 1.0)
        gap[i] = sign * r
        away[i] = v * (sign / np.maximum(r, 1e-6))[:, None]
        return gap, away

    def _push(self) -> np.ndarray:
        reach = float(self.need.max(initial=0)) + 0.1
        g0, _ = self._gap(self.p, reach)
        q = self.p.copy()
        live = (g0 < self.need) & (g0 > -DEEP_M) & ~self.pin
        for _ in range(8):  # small steps, so between two houses it settles in the middle
            g, away = self._gap(q[live], reach)
            short = np.clip(self.need[live] - g, 0, None)
            q[live] += away * np.minimum(short, 0.9)[:, None] * 0.7
        d = q - self.p
        r = np.hypot(d[:, 0], d[:, 1])
        g1, _ = self._gap(q, reach)
        d[(r > MAX_M) | (g1 < g0 + 0.15)] = 0.0
        return d

    def _spread(self, d: np.ndarray) -> np.ndarray:
        """The shift fading along the roads, never towards another house."""
        if not len(self.a):
            return d
        a, z = np.r_[self.a, self.z], np.r_[self.z, self.a]
        loss = np.hypot(*(self.p[a] - self.p[z]).T) * FADE
        out = d.copy()
        for _ in range(int(MAX_M / FADE / STEP_M) + 2):
            r = np.hypot(out[:, 0], out[:, 1])
            cand = r[a] - loss
            better = np.nonzero((cand > r[z] + 0.01) & ~self.pin[z])[0]
            if not len(better):
                break
            better = better[np.argsort(cand[better])]
            out[z[better]] = out[a[better]] * (cand[better] / np.maximum(r[a[better]], 1e-6))[:, None]
        own = np.hypot(d[:, 0], d[:, 1]) > 0
        reach = float(self.need.max(initial=0)) + 0.1
        g0, _ = self._gap(self.p, reach)
        g1, _ = self._gap(self.p + out, reach)
        out[~own & (g1 < np.minimum(g0, self.need) - 0.05)] = 0.0
        return out

    def shift(self, xy: np.ndarray) -> np.ndarray:
        """The shift at any points (zero away from the car ways)."""
        out = np.zeros((len(xy), 2))
        if not len(xy):
            return out
        i, j = self.nodes.query(shapely.points(xy), predicate="dwithin", distance=STEP_M)
        if not len(i):
            return out
        w = 1.0 / (0.02 + np.hypot(*(xy[i] - self.p[j]).T)) ** 2
        tot = np.zeros(len(xy))
        np.add.at(tot, i, w)
        np.add.at(out, i, self.d[j] * w[:, None])
        return out / np.maximum(tot, 1e-9)[:, None]

    def move(self, geoms: np.ndarray, only_shared: np.ndarray | None = None) -> np.ndarray:
        """Geometries on the moved lines; ways in `only_shared` (footways) move only where they meet one."""
        near = self.nodes.query(geoms, predicate="dwithin", distance=0.05)
        moved = np.hypot(self.d[near[1], 0], self.d[near[1], 1]) > 0.02
        todo = np.unique(near[0][moved])
        out = geoms.copy()
        for k in todo.tolist():
            walk = only_shared is not None and only_shared[k]
            g = (
                geoms[k]
                if walk or shapely.get_type_id(geoms[k]) == 0
                else shapely.segmentize(geoms[k], STEP_M)
            )
            c = shapely.get_coordinates(g)
            s = self.shift(c)
            if walk:
                on = self.nodes.query(shapely.points(c), predicate="dwithin", distance=0.03)[0]
                keep = np.zeros(len(c), bool)
                keep[on] = True
                s[~keep] = 0.0
            g = shapely.set_coordinates(g, c + s)
            out[k] = g if walk or shapely.get_type_id(g) == 0 else shapely.simplify(g, 0.05)
        return out

    def counts(self) -> dict:
        r = np.hypot(self.d[:, 0], self.d[:, 1])
        return {"points_moved": int((r > 0.05).sum()), "max_shift_m": round(float(r.max(initial=0)), 2)}
