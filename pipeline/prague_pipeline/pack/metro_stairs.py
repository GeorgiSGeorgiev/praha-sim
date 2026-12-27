"""The ways down into the metro as part of the walkable graph (pack/sim_peds.py): from the nearest walkway to
the first step, down between the barriers, and on until nobody can see who walks there. A spot of its own kind
at the bottom draws people; there they leave the street, and others come up (web: sim/peds/metro.ts)."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import shapely

from . import sim_heights as sh
from . import stop_posts as sp
from .peds_spots import Spots

FOOTWAY, STEPS = 2, 4
METRO = 10  # web: SPOT.metro
WEIGHT = 200  # as busy as a big sight (estimate)
JOIN_M = 30.0
AT_M = 0.4
ON_M = 1.6  # it goes on so far under cover
COVERED = 0.5  # a mapped way with this share of itself over the stairs is the stairs


@dataclass
class Down:
    polys: list[np.ndarray]
    width: list[float] = field(default_factory=list)
    kind: list[int] = field(default_factory=list)
    heights: dict[int, np.ndarray] = field(default_factory=dict)
    gone: set[int] = field(default_factory=set)  # mapped ways the stairs replace
    counts: dict = field(default_factory=dict)

    def attrs(self, flags) -> tuple:
        """type, bridge, tunnel, half width of a road, flags, width: of the ways added."""
        n = len(self.kind)
        no = np.zeros(n, dtype=bool)
        return (
            np.array(self.kind, dtype=np.int64),
            no,
            no,
            np.full(n, np.nan),
            np.zeros(n, flags),
            self.width,
        )

    def add_spots(self, s: Spots, src: list[int]) -> Spots:
        """The spot at the bottom of each stair; `src`: which way each edge is of."""
        rows = [k for k, q in enumerate(src) if q in self.heights]
        if not rows:
            return s
        end = [self.polys[src[k]] for k in rows]
        far = [float(np.hypot(*np.diff(p, axis=0).T).sum()) for p in end]
        n = len(rows)
        return Spots(
            np.vstack([s.xz, [p[-1] for p in end]]),
            np.concatenate([s.kind, np.full(n, METRO, dtype=s.kind.dtype)]),
            np.concatenate([s.weight, np.full(n, WEIGHT, dtype=s.weight.dtype)]),
            np.concatenate([s.edge, np.array(rows, dtype=s.edge.dtype)]),
            np.concatenate([s.s, far]),
        )


def join(polys: list[np.ndarray], stairs: list[dict], attrs: tuple) -> Down:
    """`polys` with the stairs and the paths to them; the mapped ways that lay where the stairs are now, and
    those that led on from the entrance under the street, are gone. `attrs`: type, tunnel, off the roads."""
    out = Down(list(polys))
    if not stairs:
        return out
    kind, tunnel, path = attrs
    lines = np.array([shapely.LineString(p) for p in polys], dtype=object)
    tree = shapely.STRtree(lines)
    joined = 0
    lost = []
    for t in stairs:
        hole = sp.rect(t["x"], t["z"], t["a"], (0.2, sp.STAIR_M), t["w"] / 2)
        at = shapely.Point(t["p"])
        for k in tree.query(hole.buffer(sp.STAIR_REACH_M + 2), predicate="intersects"):
            line = lines[k]
            from_it = (tunnel[k] or kind[k] == STEPS) and line.distance(at) < AT_M
            over = kind[k] == STEPS and line.intersection(hole).length > COVERED * line.length
            if path[k] and (from_it or over):
                out.gone.add(int(k))
        top = np.array([t["x"], t["z"]])
        # the nearest point where a walkway bends or ends, with nothing between it and the first step
        c, s = np.cos(t["a"]), np.sin(t["a"])
        front = top - np.array([c, s]) * 0.6
        found: list[tuple[float, np.ndarray]] = []
        for k in tree.query(shapely.Point(front), predicate="dwithin", distance=JOIN_M):
            if not path[k] or tunnel[k] or kind[k] == STEPS or int(k) in out.gone:
                continue
            q = polys[k]
            d = np.hypot(*(q - front).T)
            d = np.where((q - top) @ np.array([c, s]) > 0.0, d + 6.0, d)  # (behind the first step: round it)
            found += [(float(d[i]), q[i]) for i in np.argsort(d)[:3] if d[i] < JOIN_M]
        # (never over a road: there they cross at a zebra)
        near = tree.query(shapely.Point(front), predicate="dwithin", distance=JOIN_M)
        roads = lines[near[~path[near]]]
        best = None
        for _, q in sorted(found, key=lambda f: f[0]):
            if not shapely.intersects(roads, shapely.LineString([q, front])).any():
                best = q
                break
        body = sp.stair_shape(t["x"], t["z"], t["a"], t["w"]).buffer(0.4)
        if best is None:
            lost.append([round(t["x"]), round(t["z"])])
        else:
            way = round_it(best, front, body, t)
            out.polys.append(np.vstack([way, top]))
            out.kind.append(FOOTWAY)
            out.width.append(min(2.5, t["w"]))
            joined += 1
        # down at an even slope, then level under cover
        u = np.array([0.0, sp.STAIR_M, sp.STAIR_M + ON_M])
        h = t["y"] - np.array([0.0, sp.STAIR_DEPTH_M, sp.STAIR_DEPTH_M])
        out.heights[len(out.polys)] = sh.to_u16(h)
        out.polys.append(top + u[:, None] * np.array([c, s]))
        out.kind.append(STEPS)
        out.width.append(t["w"] - 0.5)
    out.counts = {
        "stairs": len(stairs),
        "joined": joined,
        "not_joined": lost,
        "mapped_ways_replaced": len(out.gone),
    }
    return out


def round_it(a: np.ndarray, b: np.ndarray, body, t: dict) -> np.ndarray:
    """The path from a to b, round the corner of the barriers where the straight one goes through them."""
    if not shapely.LineString([a, b]).intersects(body):
        return np.array([a, b])
    c, s = np.cos(t["a"]), np.sin(t["a"])
    best, far = None, np.inf
    h = t["w"] / 2 + sp.BARRIER_M + 0.7
    for side in (-h, h):
        near = np.array([t["x"] - 0.5 * c - side * s, t["z"] - 0.5 * s + side * c])
        end = near + (sp.STAIR_M + 1.6) * np.array([c, s])
        for way in ([a, near, b], [a, end, near, b]):
            line = shapely.LineString(way)
            cost = line.length + (50 if line.intersects(body) else 0)
            if cost < far:
                best, far = way, cost
    return np.array(best)
