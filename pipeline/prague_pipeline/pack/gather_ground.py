"""Where a crowd stands and what is put up for it (city_events.json: protests, gatherings, film sets).

A square's free ground is worked out as for the markets (fairs.Ground): clear of houses, trees, water,
monuments, walls, tracks and carriageways. A street that is shut for the event counts as free over its lanes,
but not where cars are parked; a bridge named in `shut` is free between its parapets. The crowd is scaled to
that ground: it stands before a stage put where the most people see it best, rows filling from the front, and
nobody stands in a wall, on open tracks or in a car.
"""

from __future__ import annotations

import numpy as np
import shapely

from .fairs import Ground

HOUSE_M, TREE_M, WATER_M, MONUMENT_M, WALL_M, TRAM_M, ROAD_M = 0.7, 0.7, 1.2, 5.0, 0.5, 1.9, 0.5
PARKED_M = 2.5  # beside the lanes of a street
LANE_M = 3.2
DECK_HALF_M = 3.9  # of the Charles Bridge, clear of the statues' plinths
LEVEL_M = 4.0  # a crowd on a slope, but not on a terrace over it
STEP_M = 1.25
FRONT_M = 3.2  # from the stage to the first row
DEEP_M = 85.0  # nobody stands farther from the stage
REACH_M = 170.0
STAGE = {0: (1.6, 1.6), 1: (4.6, 9.6)}  # a crate with a speaker; the big stage: depth and width


class Place:
    """The free ground round one point, some streets shut."""

    def __init__(self, g: Ground, x: float, z: float, shut: set[str], reach: float = REACH_M, taken=None):
        self.g, self.x, self.z = g, x, z
        disc = shapely.Point(x, z).buffer(reach)
        cut = []

        def near(tree: shapely.STRtree, by) -> None:
            i = tree.query(disc, predicate="intersects")
            if len(i):
                cut.append(shapely.buffer(tree.geometries[i], by[i] if np.ndim(by) else by))

        i = g.t_road.query(disc, predicate="intersects")
        own = np.array([g.road_names[k] in shut for k in i], dtype=bool)
        lanes = np.minimum(g.road_half[i], np.maximum(LANE_M, g.road_half[i] - PARKED_M))
        self.closed = shapely.union_all(shapely.buffer(g.roads[i[own]], lanes[own])) if own.any() else None
        deck = [k for k, n in enumerate(g.names) if n in shut and g.deck[k] and g.named[k].intersects(disc)]
        self.deck = None
        self.shut_deck = deck or None  # which of `g.named`
        if deck:
            self.deck = shapely.union_all(shapely.buffer(g.named[deck], DECK_HALF_M, cap_style="flat"))
        parked = None
        if own.any():
            wide = shapely.buffer(g.roads[i[own]], g.road_half[i[own]] + 0.3, cap_style="flat")
            parked = shapely.difference(shapely.union_all(wide), self.closed)
        near(g.t_house, HOUSE_M)
        near(g.t_tree, TREE_M)
        near(g.t_water, WATER_M)
        solid = shapely.union_all(np.concatenate(cut)) if cut else shapely.Point()
        cut = []
        if (~own).any():
            cut.append(shapely.buffer(g.roads[i[~own]], g.road_half[i[~own]] + ROAD_M))
        near(g.t_tram, TRAM_M)
        open_ = shapely.union_all(np.concatenate(cut)) if cut else shapely.Point()
        if self.closed is not None:
            # (tracks and side streets within the shut street are shut too)
            open_ = shapely.difference(open_, self.closed)
            solid = shapely.union(solid, parked)
        more = [shapely.Point(p).buffer(MONUMENT_M) for p in g.monuments]
        more += [b.buffer(HOUSE_M) for b in g.blocks]
        if len(g.solids):
            walls = g.solids[g.solids[:, 6] == 1][:, :4].reshape(-1, 2, 2)
            line = shapely.linestrings(walls)
            line = line[shapely.intersects(line, disc)]
            more += list(shapely.buffer(line, WALL_M))
        if taken is not None:
            more.append(taken)
        free = shapely.difference(disc, shapely.union_all([solid, open_, *more]))
        if self.deck is not None:
            free = shapely.intersection(self.deck, disc)
        # one piece, wide enough to walk in, the one the point is in or nearest to
        free = shapely.buffer(shapely.buffer(free, -0.6), 0.55)
        parts = shapely.get_parts(free)
        parts = parts[shapely.area(parts) > 12]
        d = shapely.distance(parts, shapely.Point(x, z)) - np.minimum(shapely.area(parts), 400) / 100
        self.free = parts[int(np.argmin(d))] if len(parts) else shapely.Polygon()
        shapely.prepare(self.free)
        self.y0 = float(g.level(x, z)[0])
        # another way's traffic keeps off the crowd by this
        self.grid = self._grid()

    def _grid(self) -> np.ndarray:
        """Places to stand (x, z): staggered rows, a little uneven, on the level of the point."""
        if self.free.is_empty:
            return np.empty((0, 2))
        x0, z0, x1, z1 = self.free.bounds
        a, b = np.meshgrid(np.arange(x0, x1, STEP_M), np.arange(z0, z1, STEP_M))
        a = a + (np.arange(len(a))[:, None] % 2) * STEP_M / 2
        rng = np.random.default_rng(7)
        p = np.column_stack([a.ravel(), b.ravel()]) + rng.uniform(-0.28, 0.28, (a.size, 2))
        p = p[shapely.contains_xy(self.free, p[:, 0], p[:, 1])]
        if not len(p) or self.deck is not None:
            return p
        return p[np.abs(self.g.level(p[:, 0], p[:, 1]) - self.y0) < LEVEL_M]

    def crowd(self, want: int, big: bool, face=None) -> tuple[list | None, np.ndarray]:
        """The stage (x, z, the way the crowd looks, size) and where up to `want` people stand before it."""
        p = self.grid
        if len(p) < 12:
            return None, p[:0]
        depth, width = STAGE[int(big)]
        room = shapely.buffer(self.free, -(0.6 if not big else 1.0))
        c = p[np.argsort(np.hypot(p[:, 0] - self.x, p[:, 1] - self.z))]
        reach = min(75.0, 18 + 1.4 * np.sqrt(want) * STEP_M)
        c = c[np.hypot(c[:, 0] - self.x, c[:, 1] - self.z) < reach]
        c = c[:: max(1, len(c) // 160)]
        base = self.g.direction(self.x, self.z)
        turns = [base + k * np.pi / 4 for k in range(8)] if face is None else [face]
        best, score = None, np.inf
        for sx, sz in c:
            for h in turns:
                # (the stage: its front edge at the point, its depth beyond)
                n, t = np.array([np.cos(h), np.sin(h)]), np.array([-np.sin(h), np.cos(h)])
                o = np.array([sx, sz])
                box = shapely.polygons(
                    [
                        o - t * width / 2,
                        o + t * width / 2,
                        o + t * width / 2 + n * depth,
                        o - t * width / 2 + n * depth,
                    ]
                )
                if not room.contains(box):
                    continue
                v = p - o
                back, lat = -(v @ n), np.abs(v @ t)
                ok = (back > FRONT_M) & (back < DEEP_M) & (lat < 4 + back * 1.1)
                if ok.sum() < min(want, len(p)) * 0.35:
                    continue
                cost = np.sort(back[ok] + 0.45 * lat[ok])[:want]
                s = cost.mean() + (want - len(cost)) * 0.12 + 0.04 * np.hypot(sx - self.x, sz - self.z)
                if s < score:
                    best, score = (o, h, n, t), s
        if best is None:
            return (
                self.crowd(want, False, face)
                if big
                else (None, p[np.argsort(np.hypot(*(p - [self.x, self.z]).T))[:want]])
            )
        o, h, n, t = best
        v = p - o
        back, lat = -(v @ n), np.abs(v @ t)
        ok = np.flatnonzero((back > FRONT_M) & (back < DEEP_M) & (lat < 4 + back * 1.1))
        ok = ok[np.argsort(back[ok] + 0.45 * lat[ok], kind="stable")[:want]]
        return [round(float(o[0]), 1), round(float(o[1]), 1), round(float(h), 3), int(big)], p[ok]

    def loose(self, want: int, spread: float = 2.2, keep: float = 0.0) -> np.ndarray:
        """Places for people who stand about in small groups, thinned to `spread` times the usual distance."""
        p = self.grid
        d = np.hypot(p[:, 0] - self.x, p[:, 1] - self.z)
        p, d = p[d > keep], d[d > keep]
        pick = np.random.default_rng(11).random(len(p)) < 1 / spread
        o = np.argsort(d[pick], kind="stable")[:want]
        return p[pick][o]

    def rim(self, people: np.ndarray, n: int) -> list[list[float]]:
        """`n` places just outside a crowd, all round it, looking at it: the police."""
        p = self.grid
        if len(people) < 5 or n <= 0 or not len(p):
            return []
        d = shapely.distance(shapely.multipoints(people), shapely.points(p))
        p = p[(d > 1.7) & (d < 6.0)]
        if not len(p):
            return []
        # far from one another: each next one where the fewest are
        out = [int(np.argmax(np.hypot(*(p - people.mean(axis=0)).T)))]
        apart = np.hypot(*(p - p[out[0]]).T)
        while len(out) < min(n, len(p)) and apart.max() > 3.0:
            out.append(int(np.argmax(apart)))
            apart = np.minimum(apart, np.hypot(*(p - p[out[-1]]).T))
        near = [people[int(np.argmin(np.hypot(*(people - q).T)))] for q in p[out]]
        return [
            [
                round(float(q[0]), 1),
                round(float(q[1]), 1),
                round(float(np.arctan2(m[1] - q[1], m[0] - q[0])), 2),
            ]
            for q, m in zip(p[out], near, strict=True)
        ]

    def box(
        self,
        w: float,
        d: float,
        near: tuple[float, float],
        band: tuple[float, float],
        taken: list,
        facing=None,
    ):
        """A free place for a thing `w` long and `d` deep, `band` metres from `near`: [x, z, direction]."""
        p = self.grid
        r = np.hypot(p[:, 0] - near[0], p[:, 1] - near[1])
        c = p[(r >= band[0]) & (r <= band[1])]
        c = c[np.argsort(np.hypot(c[:, 0] - near[0], c[:, 1] - near[1]), kind="stable")]
        base = self.g.direction(self.x, self.z)
        busy = shapely.union_all(taken) if taken else None
        if busy is not None and len(c):
            c = c[shapely.distance(busy, shapely.points(c)) > d / 2]
        steep = None  # (the best place on a slope, for when there is no level one)
        for q in c[:900]:
            to = float(np.arctan2(near[1] - q[1], near[0] - q[0]))
            tries = [to] if facing == "to" else [base, base + np.pi / 2]
            for a in tries:
                u, v = np.array([np.cos(a), np.sin(a)]) * w / 2, np.array([-np.sin(a), np.cos(a)]) * d / 2
                b = shapely.polygons([q - u - v, q + u - v, q + u + v, q - u + v])
                if self.free.contains(b) and (busy is None or not busy.intersects(b)):
                    if not self._even(np.array([q - u - v, q + u - v, q + u + v, q - u + v]), w):
                        steep = steep or (b, q, a)
                        continue
                    break
            else:
                continue
            break
        else:
            if steep is None:
                return None
            b, q, a = steep
        taken.append(shapely.buffer(b, 0.5))
        return [round(float(q[0]), 1), round(float(q[1]), 1), round(float(a), 2)]

    def _even(self, c: np.ndarray, long: float) -> bool:
        """All four corners (in turn) on one plane, and that not steep."""
        y = self.g.level(c[:, 0], c[:, 1])
        return abs(y[0] - y[1] + y[2] - y[3]) / 4 < 0.05 and float(np.ptp(y)) < 0.1 + 0.1 * long

    def fence(self, r: float, step: float = 2.25) -> list[list[float]]:
        """A ring of barriers `r` metres round the point, where there is ground for them."""
        n = max(8, int(2 * np.pi * r / step))
        out = []
        for k in range(n):
            a = 2 * np.pi * k / n
            q = (self.x + r * np.cos(a), self.z + r * np.sin(a))
            if self.free.buffer(-0.2).contains(shapely.Point(q)):
                out.append([round(q[0], 1), round(q[1], 1), round(float(a + np.pi / 2), 2)])
        return out


def gates(lines: list[np.ndarray], width: float = 7.0) -> list[list[float]]:
    """Barriers across a shut street where its lines lead on: x, z, direction of the row, half width."""
    ends = [(ln[0], ln[1]) for ln in lines] + [(ln[-1], ln[-2]) for ln in lines]
    out = []
    for k, (p, q) in enumerate(ends):
        if any(np.hypot(*(p - o[0])) < 9 for i, o in enumerate(ends) if i != k):
            continue
        v = np.asarray(q) - p
        a = np.arctan2(v[1], v[0]) + np.pi / 2
        out.append([round(float(p[0]), 1), round(float(p[1]), 1), round(float(a), 2), width / 2])
    return out
