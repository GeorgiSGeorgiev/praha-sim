"""The course of a race through the city: one line from start to finish (user 2026-12-22: "The track is
sometimes disconnected").

The streets a race closes are known by name; taken street by street they are loose pieces with gaps at
every junction and none at all in streets without cars. Here the course is a way through all mapped ways
(06_roads "ways", pedestrian streets and the Charles Bridge among them), along the streets in the order of
the record's `course_order`: the closed streets are cheap, the others dear, and what the race has used
already is dearer still, so that it does not run back on itself or across itself. It keeps clear of the houses
(user 2026-12-22: "the marathon path goes through buildings"): a way through one is a last resort, and the
smoothed line is moved off the corners it would cut.
"""

from __future__ import annotations

import numpy as np
import shapely

GROUND, TUNNEL, BRIDGE = 0, 1, 2
STEP_M = 8.0  # between two points of the course (web: crowd-layer.ts STEP)
NAMED = 0.35  # cost of a metre in a street of the race, against 1 elsewhere
AGAIN = 6.0  # ... of a metre used before, or beside one
BESIDE_M = 14.0
ACROSS = 30.0  # ... of one that touches the course's own line
HOUSE = 150.0  # ... of one through a house (a passage, or a way drawn too near)
WALL = 2.5  # ... of one closer than this to a wall (m), times as dear
WALL_M = 1.5
CLEAR_M = 0.5  # between the race's edge and a wall
ASIDE_M = 7.0  # the line moves at most this far to keep clear
THIN_M = 1.2  # narrower than this to each side only through a house: no fences there (web: race.ts)
NEAR_START_M = 60.0
NEAR_END_M = 320.0
LOOP_MIN_M, LOOP_M, LOOP_NEAR_M = 120.0, 1000.0, 30.0  # detours cut short (without_loops)
SKIP = {"steps", "corridor", "elevator", "platform", "construction", "proposed"}
DEAR = {"path": 1.6, "cycleway": 1.3, "service": 1.8, "motorway": 5.0, "trunk": 3.0}
HALF_M = (2.2, 3.4)  # the race takes this much to each side of its line


class Ways:
    """Ways (scene polylines) as a graph over their vertices; ways that share a vertex meet there."""

    def __init__(self, lines, names, highway, bridge, tunnel, width, car=None):
        ids: dict[tuple[int, int], int] = {}
        self.xz: list[tuple[float, float]] = []
        a, b, way = [], [], []
        # (no race runs there, but people come out of them: film sets close them, cordon.py)
        self.stairs: list[np.ndarray] = []
        for w, line in enumerate(lines):
            if line is None or len(line) < 2 or highway[w] in SKIP:
                if line is not None and len(line) > 1 and highway[w] in ("steps", "corridor"):
                    self.stairs.append(np.asarray(line, dtype=float))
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
        self.car = (
            np.ones(len(self.way), dtype=bool) if car is None else np.asarray(car, dtype=bool)[self.way]
        )

    def houses(self, houses: Houses) -> None:
        """Ways through houses and along their walls are dear (not in a tunnel)."""
        lines = shapely.linestrings(np.stack([self.p[self.a], self.p[self.b]], axis=1))
        d = houses.distance(lines)
        up = self.level != TUNNEL
        self.dear = self.dear * np.where(up & (d <= 0), HOUSE, np.where(up & (d < WALL_M), WALL, 1.0))


class Houses:
    """Distance to the nearest building footprint (scene metres)."""

    FAR_M = 30.0

    def __init__(self, polygons):
        self.polys = np.asarray(polygons, dtype=object)
        self.tree = shapely.STRtree(self.polys)

    def distance(self, geoms) -> np.ndarray:
        geoms = np.atleast_1d(np.asarray(geoms, dtype=object))
        out = np.full(len(geoms), self.FAR_M)
        (i, _), d = self.tree.query_nearest(
            geoms, max_distance=self.FAR_M, return_distance=True, all_matches=False
        )
        out[i] = np.minimum(out[i], d)
        return out


def find(
    ways: Ways,
    order: list[str],
    named: set[str],
    start: tuple[float, float],
    end: tuple[float, float] | None = None,
) -> tuple[list[int], list[str]]:
    """Edge numbers of the course, signed by direction (n + 1, or −(n + 1) run backwards), and the streets
    of `order` it could not reach. It starts at the vertex nearest `start` and ends there too, or at the one
    nearest `end`."""
    import igraph

    g = igraph.Graph(n=len(ways.p), edges=np.column_stack([ways.a, ways.b]).tolist())
    cost = ways.len * ways.dear * np.where(np.isin(ways.names, list(named)), NAMED, 1.0)
    first = np.unique(np.concatenate([ways.a, ways.b]))
    if end is not None:
        # (on the streets that hang together, not on a loose piece of path beside the point)
        part = g.connected_components(mode="weak")
        first = first[np.array(part.membership)[first] == int(np.argmax(part.sizes()))]
    at = home = int(first[np.argmin(np.hypot(*(ways.p[first] - np.array(start)).T))])
    if end is not None:
        home = int(first[np.argmin(np.hypot(*(ways.p[first] - np.array(end)).T))])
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
        met = np.unique(np.concatenate([ways.a[path], ways.b[path]]))
        met = met[np.hypot(*(ways.p[met] - ways.p[home]).T) > NEAR_START_M]
        touch = np.isin(ways.a, met) | np.isin(ways.b, met)
        cost = np.where(touch, np.maximum(cost, ways.len * ways.dear * ACROSS), cost)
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


def without_loops(ways: Ways, route: list[int]) -> list[int]:
    """A detour there and back by the next street (to the middle of one of the race's streets and on from
    where it came) cut short: where the route comes back within LOOP_NEAR_M of itself after at most LOOP_M."""
    import igraph

    g = igraph.Graph(n=len(ways.p), edges=np.column_stack([ways.a, ways.b]).tolist())
    dear = (ways.len * ways.dear).tolist()
    for _ in range(50):
        if not route:
            break
        k = np.abs(np.array(route)) - 1
        fwd = np.array(route) > 0
        nodes = np.append(np.where(fwd, ways.a[k], ways.b[k]), ways.b[k[-1]] if fwd[-1] else ways.a[k[-1]])
        p = ways.p[nodes]
        s = np.concatenate([[0.0], np.cumsum(ways.len[k])])
        best = None
        for i in range(len(nodes) - 1):
            j = np.flatnonzero((s > s[i] + LOOP_MIN_M) & (s <= s[i] + LOOP_M))
            j = j[np.hypot(*(p[j] - p[i]).T) <= LOOP_NEAR_M]
            for m in j[::-1]:
                saved = s[m] - s[i]
                if best is not None and saved <= best[0]:
                    break
                way = g.get_shortest_paths(int(nodes[i]), int(nodes[m]), weights=dear, output="epath")[0]
                if ways.len[way].sum() < 0.35 * saved:
                    best = (saved - float(ways.len[way].sum()), i, int(m), way)
                    break
        if best is None:
            break
        _, i, m, way = best
        at, link = int(nodes[i]), []
        for e in way:
            out = ways.a[e] == at
            link.append(e + 1 if out else -(e + 1))
            at = int(ways.b[e] if out else ways.a[e])
        route = without_spurs([*route[:i], *link, *route[m:]])
    return route


def points(
    ways: Ways, route: list[int], houses: Houses | None = None
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The course every STEP_M: (xz, level, half width), clear of `houses`."""
    if not route:
        return np.empty((0, 2)), np.empty(0, int), np.empty(0)
    seq = [ways.a[route[0] - 1] if route[0] > 0 else ways.b[-route[0] - 1]]
    for e in route:
        seq.append(ways.b[e - 1] if e > 0 else ways.a[-e - 1])
    raw = ways.p[np.array(seq)]
    p = _smooth(raw)
    k = np.abs(np.array(route)) - 1
    cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    s = np.arange(0.0, cum[-1], STEP_M)
    seg = np.clip(np.searchsorted(cum, s, side="right") - 1, 0, len(k) - 1)
    xz = np.column_stack([np.interp(s, cum, p[:, 0]), np.interp(s, cum, p[:, 1])])
    half = np.clip(ways.width[k][seg] / 2 - 1.6, *HALF_M)
    # no wider than its neighbours by a jump
    if len(half) > 4:
        half = np.convolve(np.pad(half, 2, mode="edge"), np.ones(5) / 5, mode="valid")
    level = ways.level[k][seg]
    if houses is not None:
        line = np.column_stack([np.interp(s, cum, raw[:, 0]), np.interp(s, cum, raw[:, 1])])
        xz, half = _clear(xz, line, half, level, houses)
        xz, level, half = _even(xz, level, half, houses)
    return xz, level, half


def _even(xz: np.ndarray, level: np.ndarray, half: np.ndarray, houses: Houses) -> tuple:
    """Points STEP_M apart again, where going round the corner of a house has pulled them apart."""
    step = np.hypot(*np.diff(xz, axis=0).T)
    if len(xz) < 3 or step.max() < STEP_M + 2.5:
        return xz, level, half
    cum = np.concatenate([[0.0], np.cumsum(step)])
    s = np.linspace(0.0, cum[-1], int(round(cum[-1] / STEP_M)) + 1)
    out = np.column_stack([np.interp(s, cum, xz[:, 0]), np.interp(s, cum, xz[:, 1])])
    near = np.clip(np.round(np.interp(s, cum, np.arange(len(xz)))).astype(int), 0, len(xz) - 1)
    wide = np.interp(s, cum, half)
    for i in range(len(out)):
        if level[near[i]] != TUNNEL:
            wide[i] = np.clip(_room(out, i, out[i], houses) - CLEAR_M, THIN_M - 0.2, wide[i])
    return out, level[near], wide


def _clear(
    xz: np.ndarray, raw: np.ndarray, half: np.ndarray, level: np.ndarray, houses: Houses
) -> tuple[np.ndarray, np.ndarray]:
    """The line moved off the houses, and no wider than there is room beside it."""
    xz = xz.copy()
    half = half.copy()
    for _ in range(3):
        for i in range(1, len(xz) - 1):
            if level[i] == TUNNEL:
                continue
            want = half[i] + CLEAR_M
            if _room(xz, i, xz[i], houses) >= want:
                continue
            a, b = xz[i - 1], xz[i + 1]
            u = (b - a) / (np.hypot(*(b - a)) or 1.0)
            side = np.array([-u[1], u[0]])
            offs = np.arange(-ASIDE_M, ASIDE_M + 0.1, 0.5)
            tries = [xz[i], raw[i], *(raw[i] + side * o for o in offs), *(xz[i] + side * o for o in offs)]
            room = np.array([min(_room(xz, i, q, houses), want) for q in tries])
            off = np.array([np.hypot(*(q - xz[i])) for q in tries])
            xz[i] = tries[int(np.argmin(off * 0.15 - room))]
    for i in range(len(xz)):
        if level[i] != TUNNEL:
            half[i] = np.clip(_room(xz, i, xz[i], houses) - CLEAR_M, THIN_M - 0.2, half[i])
    return xz, half


def _room(xz: np.ndarray, i: int, q: np.ndarray, houses: Houses) -> float:
    """Metres between the nearest house and the line to and from point i, were it at q."""
    ends = [xz[j] for j in (i - 1, i + 1) if 0 <= j < len(xz)]
    if not ends:  # (at the edge of the area one point is all there is of a way)
        return float(houses.distance(np.array([shapely.Point(q)])).min())
    return float(houses.distance(shapely.linestrings([[e * 0.5 + q * 0.5, q] for e in ends])).min())


def finish_apart(xz: np.ndarray, level: np.ndarray, half: np.ndarray) -> int:
    """How many points the course keeps: it ends before it comes onto its own first stretch (both ends lie
    in one square, and the finish ran across the start)."""
    n = len(xz)
    near = int(NEAR_END_M / STEP_M)
    if n < 6 * near:
        return n
    first = shapely.LineString(xz[: near + 1])
    for i in range(n - near, n):
        wide = half[i] + half[:near].max() + 1.0
        if level[i] == level[0] and shapely.distance(first, shapely.Point(xz[i])) < wide:
            return i
    return n


def crossings(xz: np.ndarray, level: np.ndarray) -> list[tuple[float, float]]:
    """Where the course crosses itself on one level (its ends by the start left out)."""
    out = []
    n = len(xz)
    lines = shapely.linestrings(np.stack([xz[:-1], xz[1:]], axis=1))
    a, b = shapely.STRtree(lines).query(lines, predicate="intersects")
    for i, j in zip(a, b, strict=True):
        if j - i < 3 or level[i] != level[j]:
            continue
        if min(i, n - 1 - j) * STEP_M < NEAR_START_M and np.hypot(*(xz[i] - xz[0])) < 2 * NEAR_START_M:
            continue
        out.append((round(float(xz[i][0]), 1), round(float(xz[i][1]), 1)))
    return out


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
