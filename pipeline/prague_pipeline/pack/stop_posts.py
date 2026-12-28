"""stops.json: what stands at the stops of trams and buses, and the ways down into the metro (M9 part 4).

A post with the stop's name and its lines at every platform of the timetable, a shelter where OpenStreetMap
has one, and a stair with barriers at every metro entrance mapped in the open. Nothing of it may stand on a
road, a track, a zebra, a cycle path, before a door, in a wall or in the middle of a walkway (`Blocked`): a
thing goes to the free place nearest to where it is mapped, and one that finds none is listed in the counts,
not left out in silence. Sizes are estimates; no operator's logo."""

from __future__ import annotations

import copy
import json
from dataclasses import dataclass

import numpy as np
import shapely

VERSION = 1
POST_R_M = 0.3  # a post with its sign, seen from above
POST_REACH_M = 14.0
SHELTER_M = ((4.2, 1.5), (3.0, 1.3))  # length and depth, the first that fits
SHELTER_REACH_M = 14.0
SHELTER_SNAP_M = 30.0  # a mapped shelter belongs to the nearest platform within this
STAIR_M = 5.4  # down to where the way goes on under the street
STAIR_DEPTH_M = 3.1
STAIR_W_M = (1.8, 2.6, 4.0)  # least, usual and most
BARRIER_M = 0.25  # its thickness, with a hand's room
STAIR_REACH_M = 6.0
TOP_FREE_M = 1.6  # nothing stands in front of the first step
INSIDE_M = 1.5  # an entrance this near a house is one in its wall
STEP_M = 0.4
LANE_M = 3.2
KERB_M = 0.35
TRACK_M = 1.75  # from the middle of a track: half a tram, its swing and a margin
BODY_STEP_M = 1.5
BUS_BODY = (6.0, 1.28)  # half length and width (web/src/sim/swept.ts)
TRAM_BODY = (7.0, 1.25)
BODY_ROOM_M = 0.3
MANY = 40  # so many things put down later are looked at one by one before the tree is built anew
WALK_M = 0.45  # the middle of a walkway stays free by this much on each side


def rect(x: float, z: float, a: float, ahead: tuple[float, float], half: float):
    """A rectangle from `ahead[0]` to `ahead[1]` metres along direction a, `half` metres to either side."""
    c, s = np.cos(a), np.sin(a)
    pts = [(u, v) for u, v in ((ahead[0], -half), (ahead[1], -half), (ahead[1], half), (ahead[0], half))]
    return shapely.Polygon([(x + u * c - v * s, z + u * s + v * c) for u, v in pts])


def rects(at: np.ndarray, half_long, half_wide) -> np.ndarray:
    """Rectangles round the points (x, z, direction), all at once."""
    at = np.asarray(at, dtype=float).reshape(-1, 3)
    c, s = np.cos(at[:, 2])[:, None], np.sin(at[:, 2])[:, None]
    long, wide = (
        np.broadcast_to(np.asarray(h, dtype=float), len(at))[:, None] for h in (half_long, half_wide)
    )
    u, v = long * np.array([-1, 1, 1, -1]), wide * np.array([-1, -1, 1, 1])
    ring = np.stack([at[:, :1] + u * c - v * s, at[:, 1:2] + u * s + v * c], axis=2)
    return shapely.polygons(np.concatenate([ring, ring[:, :1]], axis=1))


@dataclass
class Blocked:
    """Areas nothing may stand on, by what they are."""

    geoms: np.ndarray
    kind: np.ndarray
    more: tuple = ()  # (shape, kind) put down since: few, looked at one by one

    def __post_init__(self) -> None:
        self.tree = shapely.STRtree(self.geoms)
        shapely.prepare(self.geoms)

    def near(self, p, r: float) -> list:
        fixed = self.geoms[self.tree.query(p, predicate="dwithin", distance=r)]
        return [*fixed, *(g for g, _ in self.more if g.distance(p) <= r)]

    def hits(self, shapes: np.ndarray) -> np.ndarray:
        """Which of the shapes touch an area. (The areas are prepared: faster than the tree's own test.)"""
        out = np.zeros(len(shapes), dtype=bool)
        i, j = self.tree.query(shapes)
        out[i[shapely.intersects(self.geoms[j], shapes[i])]] = True
        for g, _ in self.more:
            out |= shapely.intersects(g, shapes)
        return out

    def touches(self, shape) -> bool:
        return bool(self.hits(np.array([shape], dtype=object))[0])

    def also(self, shapes: list, kind: str) -> Blocked:
        """These, and more."""
        if len(shapes) + len(self.more) <= MANY:
            out = copy.copy(self)
            out.more = (*self.more, *((g, kind) for g in shapes))
            return out
        extra = [*self.more, *((g, kind) for g in shapes)]
        geoms, kinds = (np.empty(len(extra), dtype=object) for _ in range(2))
        geoms[:], kinds[:] = [g for g, _ in extra], [k for _, k in extra]
        return Blocked(np.concatenate([self.geoms, geoms]), np.concatenate([self.kind, kinds]))

    def why(self, shape) -> list[str]:
        fixed = self.kind[self.tree.query(shape, predicate="intersects")].tolist()
        return sorted({*fixed, *(k for g, k in self.more if g.intersects(shape))})


def bodies(line: np.ndarray, half: tuple[float, float], near: shapely.STRtree, reach: float) -> list:
    """The rigid bodies (half length, half width with its room) of vehicles along a line, each a chord of it,
    every few metres near the given points: as the game lays them (web/src/sim/swept.ts)."""
    seg = np.hypot(*np.diff(line, axis=0).T)
    line = line[np.r_[True, seg > 1e-6]]
    if len(line) < 2:
        return []
    at = np.r_[0.0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
    s = np.arange(0.0, at[-1], BODY_STEP_M)
    p = np.column_stack([np.interp(s, at, line[:, k]) for k in (0, 1)])
    i, _ = near.query(shapely.points(p), predicate="dwithin", distance=reach)
    s = s[np.unique(i)]
    a, b = (np.column_stack([np.interp(s + d, at, line[:, k]) for k in (0, 1)]) for d in (-half[0], half[0]))
    mid, h = (a + b) / 2, np.arctan2(*(b - a).T[::-1])
    return [((round(x * 2), round(z * 2), round(t * 20)), x, z, t) for (x, z), t in zip(mid, h, strict=True)]


def areas(parts: dict[str, np.ndarray]) -> Blocked:
    geoms, kind = [], []
    for k, g in parts.items():
        g = np.asarray(g, dtype=object)
        g = g[~(shapely.is_missing(g) | shapely.is_empty(g))]
        geoms.append(g)
        kind += [k] * len(g)
    return Blocked(np.concatenate(geoms), np.array(kind, dtype=object))


def spiral(reach: float, step: float = STEP_M) -> np.ndarray:
    """Offsets within `reach`, the nearest first."""
    k = np.arange(-int(reach / step), int(reach / step) + 1) * step
    g = np.array(np.meshgrid(k, k)).reshape(2, -1).T
    d = np.hypot(*g.T)
    return g[np.argsort(d, kind="stable")][: int((d <= reach).sum())]


def place_post(b: Blocked, p: np.ndarray) -> np.ndarray | None:
    """The free place nearest to p for a post."""
    hit = b.near(shapely.Point(p), POST_REACH_M + 1)
    cand = p + spiral(POST_REACH_M)
    pts = shapely.points(cand)
    ok = np.ones(len(cand), bool)
    for g in hit:
        ok[ok] &= shapely.distance(g, pts[ok]) >= POST_R_M
        if not ok.any():
            return None
    return cand[int(np.argmax(ok))]


def place_shelter(b: Blocked, p: np.ndarray, a: float, kerb: np.ndarray) -> tuple | None:
    """(x, z, direction it opens to, length, depth): along the street at p, its open side to the vehicles.
    `kerb`: the point of the street or track the stop is at."""
    offs = spiral(SHELTER_REACH_M, 0.6)
    face = kerb - p
    n = np.array([-np.sin(a), np.cos(a)])
    if face @ n < 0:
        n = -n
    out = float(np.arctan2(n[1], n[0]))
    for length, depth in SHELTER_M:
        for q in p + offs:
            if (q - kerb) @ n > 0:  # on the other side of the way
                continue
            r = rect(*q, out, (-depth / 2, depth / 2), length / 2)
            if b.touches(r):
                continue
            return float(q[0]), float(q[1]), out, length, depth
    return None


def stair_shape(x: float, z: float, a: float, w: float):
    """Everything a stair takes up: the opening with its barriers."""
    return rect(x, z, a, (0.0, STAIR_M + BARRIER_M), w / 2 + BARRIER_M)


def place_stair(b: Blocked, p: np.ndarray, a: float, width: float) -> tuple | None:
    """(x, z, direction down, width) of the stair nearest to where it is mapped: turned and narrowed a little
    before it is moved."""
    best, cost = None, np.inf
    turns = np.radians([0, 10, -10, 20, -20, 35, -35, 50, -50, 90, -90, 180])
    for off in spiral(STAIR_REACH_M, 0.8):
        far = float(np.hypot(*off))
        if far > cost:
            break
        for t in turns:
            for w in sorted({width, min(width, STAIR_W_M[1]), STAIR_W_M[0]}, reverse=True):
                c = far + 1.2 * abs(t) + 1.5 * (width - w)
                if c >= cost:
                    continue
                q = p + off
                if b.touches(stair_shape(*q, a + t, w)):
                    continue
                front = rect(*q, a + t, (-TOP_FREE_M, 0.0), w / 2 - 0.2)
                if any(k not in ("walkway",) for k in b.why(front)):
                    continue
                best, cost = (float(q[0]), float(q[1]), float(a + t), float(w)), c
    return best


def barriers(x: float, z: float, a: float, w: float) -> list[np.ndarray]:
    """The three lines nobody walks through: both sides and the far end."""
    c, s = np.cos(a), np.sin(a)
    h = w / 2 + BARRIER_M / 2
    e = STAIR_M + BARRIER_M / 2

    def at(u: float, v: float) -> tuple[float, float]:
        return x + u * c - v * s, z + u * s + v * c

    return [np.array([at(0, -h), at(e, -h), at(e, h), at(0, h)])]


def shelter_walls(x: float, z: float, a: float, length: float, depth: float) -> list[np.ndarray]:
    """Its back and both ends, seen from above; it opens towards direction a."""
    c, s = np.cos(a), np.sin(a)

    def at(u: float, v: float) -> tuple[float, float]:
        return x + u * c - v * s, z + u * s + v * c

    d, h = depth / 2, length / 2
    return [np.array([at(d * 0.4, -h), at(-d, -h), at(-d, h), at(d * 0.4, h)])]


def encode(posts: list, shelters: list, stairs: list) -> bytes:
    doc = {
        "version": VERSION,
        "fields": {
            "posts": ["x", "z", "y", "a", "kind", "stop", "lines"],
            "shelters": ["x", "z", "y", "a", "length", "depth"],
            "stairs": ["x", "z", "y", "a", "width", "length", "depth", "name", "open", "left", "right"],
        },
        "posts": posts,
        "shelters": shelters,
        "stairs": stairs,
    }
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
