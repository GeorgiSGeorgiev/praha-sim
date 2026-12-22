"""The course of a race through the city: one line from start to finish (user 2026-12-22: "The track is
sometimes disconnected").

The streets a race closes are known by name; taken street by street they are loose pieces with gaps at
every junction and none at all in streets without cars. Here the course is a way through all mapped ways
(06_roads "ways", pedestrian streets and the Charles Bridge among them), along the streets in the order of
the record's `course_order`: the closed streets are cheap, the others dear, and what the race has used
already is dearer still, so that it does not run back on itself.
"""

from __future__ import annotations

import numpy as np

GROUND, TUNNEL, BRIDGE = 0, 1, 2
STEP_M = 8.0  # between two points of the course (web: crowd-layer.ts STEP)
NAMED = 0.35  # cost of a metre in a street of the race, against 1 elsewhere
AGAIN = 6.0  # ... of a metre used before, or beside one
BESIDE_M = 14.0
NEAR_START_M = 60.0
SKIP = {"steps", "corridor", "elevator", "platform", "construction", "proposed"}
DEAR = {"path": 1.6, "cycleway": 1.3, "service": 1.8, "motorway": 5.0, "trunk": 3.0}
HALF_M = (2.2, 3.4)  # the race takes this much to each side of its line


class Ways:
    """Ways (scene polylines) as a graph over their vertices; ways that share a vertex meet there."""

    def __init__(self, lines, names, highway, bridge, tunnel, width):
        ids: dict[tuple[int, int], int] = {}
        self.xz: list[tuple[float, float]] = []
        a, b, way = [], [], []
        for w, line in enumerate(lines):
            if line is None or len(line) < 2 or highway[w] in SKIP:
                continue
            prev = -1
            for x, z in line:
                k = (round(x * 10), round(z * 10))
                n = ids.setdefault(k, len(ids))
                if n == len(self.xz):
                    self.xz.append((float(x), float(z)))
                if prev >= 0 and prev != n:
                    a.append(prev)
                    b.append(n)
                    way.append(w)
                prev = n
        self.p = np.array(self.xz)
        self.a, self.b, self.way = np.array(a), np.array(b), np.array(way)
        self.mid = (self.p[self.a] + self.p[self.b]) / 2
        self.len = np.hypot(*(self.p[self.a] - self.p[self.b]).T)
        self.names = np.array(names, dtype=object)[self.way]
        self.level = np.where(
            np.asarray(tunnel)[self.way], TUNNEL, np.where(np.asarray(bridge)[self.way], BRIDGE, GROUND)
        )
        self.width = np.asarray(width, dtype=float)[self.way]
        self.dear = np.array([DEAR.get(highway[w], 1.0) for w in self.way])


def find(
    ways: Ways, order: list[str], named: set[str], start: tuple[float, float]
) -> tuple[list[int], list[str]]:
    """Edge numbers of the course, signed by direction (n + 1, or −(n + 1) run backwards), and the streets
    of `order` it could not reach. It starts and ends at the vertex nearest `start`."""
    import igraph

    g = igraph.Graph(n=len(ways.p), edges=np.column_stack([ways.a, ways.b]).tolist())
    cost = ways.len * ways.dear * np.where(np.isin(ways.names, list(named)), NAMED, 1.0)
    first = np.unique(np.concatenate([ways.a, ways.b]))
    at = home = int(first[np.argmin(np.hypot(*(ways.p[first] - np.array(start)).T))])
    route: list[int] = []
    missing: list[str] = []
    for name in [*order, None]:
        if name is None:
            goal = home
        else:
            own = np.flatnonzero(ways.names == name)
            if not len(own):
                missing.append(name)
                continue
            # its middle by length (of a bridge: over the river)
            c = np.average(ways.mid[own], axis=0, weights=ways.len[own])
            goal = int(ways.a[own[np.argmin(np.hypot(*(ways.mid[own] - c).T))]])
        if goal == at:
            continue
        path = g.get_shortest_paths(at, goal, weights=cost.tolist(), output="epath")[0]
        if not path:
            missing.append(name or "finish")
            continue
        for e in path:
            fwd = ways.a[e] == at
            route.append(e + 1 if fwd else -(e + 1))
            at = int(ways.b[e] if fwd else ways.a[e])
        used = ways.mid[path]
        far = np.hypot(*(used - ways.p[home]).T) > NEAR_START_M
        for m in used[far]:
            cost[np.hypot(*(ways.mid - m).T) < BESIDE_M] = np.inf
        cost = np.where(np.isinf(cost), ways.len * ways.dear * AGAIN, cost)
    return route, missing


def without_spurs(route: list[int]) -> list[int]:
    """A way out and straight back again (the middle of a street reached and left the same way) cut out."""
    out: list[int] = []
    for e in route:
        if out and out[-1] == -e:
            out.pop()
        else:
            out.append(e)
    return out


def points(ways: Ways, route: list[int]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The course every STEP_M: (xz, level, half width)."""
    if not route:
        return np.empty((0, 2)), np.empty(0, int), np.empty(0)
    seq = [ways.a[route[0] - 1] if route[0] > 0 else ways.b[-route[0] - 1]]
    for e in route:
        seq.append(ways.b[e - 1] if e > 0 else ways.a[-e - 1])
    p = _smooth(ways.p[np.array(seq)])
    k = np.abs(np.array(route)) - 1
    cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    s = np.arange(0.0, cum[-1], STEP_M)
    seg = np.clip(np.searchsorted(cum, s, side="right") - 1, 0, len(k) - 1)
    xz = np.column_stack([np.interp(s, cum, p[:, 0]), np.interp(s, cum, p[:, 1])])
    half = np.clip(ways.width[k][seg] / 2 - 1.6, *HALF_M)
    # no wider than its neighbours by a jump
    if len(half) > 4:
        half = np.convolve(np.pad(half, 2, mode="edge"), np.ones(5) / 5, mode="valid")
    return xz, ways.level[k][seg], half


def _smooth(p: np.ndarray) -> np.ndarray:
    """Tiny hooks at junctions (a crossing's few metres sideways) evened out; the ends stay."""
    if len(p) < 5:
        return p
    cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    out = p.copy()
    for i in range(1, len(p) - 1):
        r = min(10.0, cum[i], cum[-1] - cum[i])
        s = np.linspace(cum[i] - r, cum[i] + r, 9)
        out[i] = np.interp(s, cum, p[:, 0]).mean(), np.interp(s, cum, p[:, 1]).mean()
    return out
