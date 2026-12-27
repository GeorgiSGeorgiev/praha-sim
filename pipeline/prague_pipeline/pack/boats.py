"""boats.json: the ways of the boats on the Vltava, their berths and the weirs.

data/curated/game/boat_routes.yaml names the points a kind of boat sails by (an estimate of the game),
boats.B1.yaml the real piers, locks and weirs. The way between the points is the cheapest one on the drawn
water that keeps clear of banks, islands, weirs, moored boats and the piers of Charles Bridge, rather in
the middle than along the edge. There-and-back ways keep right where there is room, so boats pass each
other. Heights are the levels the water is drawn at (pack/water.py). Format: docs/schemas.md ("boats.json").
`pp.py boats` builds the file on its own.
"""

from __future__ import annotations

import heapq
import json
import math

import numpy as np
import shapely

from ..areas import DATA_CURATED
from ..terrain import load_dem
from .frame import wgs84_to_scene

VERSION = 1
CELL_M = 2.5
SNAP_M = 16.0  # a named point this far from free water is an error
RIVER_M2 = 1e6  # the river, not a pond
CLEAR_M = 0.6  # water left beside a hull
KEEP_RIGHT_M = 13.0
ROOM_SLOPE = 0.35
SPUR_M, SPUR_WIDE_M = 400.0, 9.0  # out and back within this length, this near its own way out
ROOM_M = 20.0  # free water beside the line that is told to the boats, at most
STEP_M = 5.0
IN_LOCK_M = 3.0  # off a chamber's middle line
WEIR_M = 3.0
PIER_HALF_M, PIER_LONG_M = 5.0, 14.0  # Charles Bridge: half a pier along the bridge, half its length across
LEVEL_EASE_M = 25.0
MOOR_REACH_M, MOOR_OFF_M = 90.0, 0.8


def _yaml(name: str):
    import yaml

    return yaml.safe_load((DATA_CURATED / name).read_text(encoding="utf-8"))


def _at(p: dict) -> tuple[float, float]:
    return wgs84_to_scene(p["lon"], p["lat"])


def bridge_piers(bridge: dict) -> list:
    """The piers of Charles Bridge stand under its pairs of statues (web: generators/parapet.ts)."""
    part = next(p for p in bridge["parts"] if p["type"] == "parapet")
    a, b = np.array(_at(part["from"])), np.array(_at(part["to"]))
    u = (b - a) / np.hypot(*(b - a))
    pts = np.array([_at(s) for s in part["statues"]])
    along = (pts - a) @ u
    order = np.argsort(along)
    out, group = [], [order[0]]
    for k in order[1:].tolist() + [None]:
        if k is not None and along[k] - along[group[-1]] < 12:
            group.append(k)
            continue
        c = pts[group].mean(axis=0) if len(group) > 1 else a + u * along[group[0]]
        n = np.array([-u[1], u[0]]) * PIER_LONG_M
        out.append(shapely.LineString([c - n, c + n]).buffer(PIER_HALF_M, cap_style="flat"))
        group = [k]
    return out


def _segments(area) -> np.ndarray:
    """The outline in its single segments: the nearest one is found by an index."""
    out = []
    for ring in shapely.get_parts(shapely.get_rings(shapely.get_parts(area))):
        c = shapely.get_coordinates(ring)
        out.append(shapely.linestrings(np.stack([c[:-1], c[1:]], axis=1)))
    return np.concatenate(out)


class River:
    """The free water and its levels."""

    def __init__(self, water, blocks: list, pieces: dict | None = None):
        self.water = water
        self.free = shapely.difference(water, shapely.union_all(blocks)) if blocks else water
        shapely.prepare(self.free)
        self.edge = shapely.STRtree(_segments(self.free))
        self.pieces = pieces or {}
        x0, z0, x1, z1 = water.bounds
        self.x0, self.z0 = x0, z0
        self.nx, self.nz = int((x1 - x0) / CELL_M) + 1, int((z1 - z0) / CELL_M) + 1
        gx, gz = np.meshgrid(x0 + CELL_M * np.arange(self.nx), z0 + CELL_M * np.arange(self.nz))
        self.pools: dict[float, list[np.ndarray]] = {}
        self.clear = self.clearance(gx.ravel(), gz.ravel())

    def clearance(self, x, z) -> np.ndarray:
        """Metres to the nearest edge of the free water (0 outside it)."""
        inside = np.flatnonzero(shapely.contains_xy(self.free, x, z))
        out = np.zeros(len(x))
        if len(inside):
            i, d = self.edge.query_nearest(
                shapely.points(x[inside], z[inside]), return_distance=True, all_matches=False
            )
            out[inside[i[0]]] = d
        return out

    def off_shore(self, p: np.ndarray, need: float) -> np.ndarray:
        """Points a little too near a shore, moved off it."""
        for _ in range(4):
            short = need + 0.05 - self.clearance(p[:, 0], p[:, 1])
            k = np.flatnonzero((short > 0) & (short < need))
            if not len(k):
                break
            pts = shapely.points(p[k])
            line = shapely.shortest_line(self.edge.geometries[self.edge.nearest(pts)], pts)
            c = shapely.get_coordinates(line).reshape(-1, 2, 2)
            away = c[:, 1] - c[:, 0]
            p = p.copy()
            p[k] += away / np.maximum(np.hypot(*away.T), 1e-6)[:, None] * short[k, None]
        return p

    def level(self, x: float, z: float) -> float:
        from ..areas import TILE_SIZE

        best, y = math.inf, math.nan
        for piece, lev in self.pieces.get((math.floor(x / TILE_SIZE), math.floor(z / TILE_SIZE)), []):
            d = shapely.distance(piece, shapely.Point(x, z))
            if d < best:
                best, y = d, lev
        return y

    def _pools(self, need: float) -> list[np.ndarray]:
        """The cells with room, in groups a hull can move about in (weirs and narrows part them)."""
        if need in self.pools:
            return self.pools[need]
        ok = self.clear >= need
        out, seen = [], ~ok
        for c in np.flatnonzero(ok).tolist():
            if seen[c]:
                continue
            seen[c] = True
            stack, group = [c], []
            while stack:
                k = stack.pop()
                group.append(k)
                up, down = k - self.nx, k + self.nx
                for n in (k - 1, k + 1, up - 1, up, up + 1, down - 1, down, down + 1):
                    if 0 <= n < len(seen) and not seen[n]:
                        seen[n] = True
                        stack.append(n)
            out.append(np.array(group))
        self.pools[need] = out
        return out

    def _ends(self, a, b, need: float) -> tuple[int, int]:
        """The cells nearest to a and b that lie in one pool."""
        best = (math.inf, -1, -1)
        for g in self._pools(need):
            x, z = self.x0 + CELL_M * (g % self.nx), self.z0 + CELL_M * (g // self.nx)
            da, db = np.hypot(x - a[0], z - a[1]), np.hypot(x - b[0], z - b[1])
            i, k = int(np.argmin(da)), int(np.argmin(db))
            if max(da[i], db[k]) <= SNAP_M and da[i] + db[k] < best[0]:
                best = (float(da[i] + db[k]), int(g[i]), int(g[k]))
        if best[1] < 0:
            raise ValueError(f"no way by water from {a} to {b}")
        return best[1], best[2]

    def way(self, a, b, need: float) -> np.ndarray:
        """The cheapest way from a to b with `need` metres clear on both sides (n x 2)."""
        s, t = self._ends(a, b, need)
        cost = 1 + 12 / np.maximum(self.clear, 1)
        dist, prev, heap = {s: 0.0}, {}, [(0.0, s)]
        around = [(dx, dz, math.hypot(dx, dz)) for dx in (-1, 0, 1) for dz in (-1, 0, 1) if dx or dz]
        while heap:
            d, c = heapq.heappop(heap)
            if c == t:
                break
            if d > dist[c]:
                continue
            cx, cz = c % self.nx, c // self.nx
            for dx, dz, w in around:
                x, z = cx + dx, cz + dz
                if not (0 <= x < self.nx and 0 <= z < self.nz):
                    continue
                n = z * self.nx + x
                if self.clear[n] < need:
                    continue
                e = d + w * cost[n]
                if e < dist.get(n, math.inf):
                    dist[n], prev[n] = e, c
                    heapq.heappush(heap, (e, n))
        cells = [t]
        while cells[-1] != s:
            cells.append(prev[cells[-1]])
        c = np.array(cells[::-1])
        return np.column_stack([self.x0 + CELL_M * (c % self.nx), self.z0 + CELL_M * (c // self.nx)])


def _resample(p: np.ndarray, step: float = STEP_M) -> np.ndarray:
    seg = np.hypot(*np.diff(p, axis=0).T)
    keep = np.concatenate([[True], seg > 1e-6])
    p = p[keep]
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    n = max(int(round(s[-1] / step)), 1)
    t = np.linspace(0, s[-1], n + 1)
    return np.column_stack([np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])])


def smooth(river: River, p: np.ndarray, need: float, closed: bool, rounds: int = 160) -> np.ndarray:
    """Curves instead of the grid's corners, as far as the hull stays clear."""
    p = river.off_shore(_resample(p), need)
    if closed:
        p = p[:-1]
    for _ in range(rounds):
        q = (np.roll(p, 1, axis=0) + 2 * p + np.roll(p, -1, axis=0)) / 4
        if not closed:
            q[0], q[-1] = p[0], p[-1]
        ok = river.clearance(q[:, 0], q[:, 1]) >= need
        p = np.where(ok[:, None], q, p)
    return _resample(np.vstack([p, p[:1]]) if closed else p)


def keep_right(river: River, p: np.ndarray, need: float) -> np.ndarray:
    """There on the right side and back on the other one, as a closed way."""

    def side(q: np.ndarray) -> np.ndarray:
        d = np.gradient(q, axis=0)
        d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
        right = np.column_stack([-d[:, 1], d[:, 0]])  # x east, z south
        out = q.copy()
        for off in np.arange(1.0, KEEP_RIGHT_M + 0.1, 1.0):
            t = q + right * off
            ok = river.clearance(t[:, 0], t[:, 1]) >= need + 1
            ok &= np.hypot(*(out - q).T) >= off - 1.01
            out = np.where(ok[:, None], t, out)
        return out

    return np.vstack([side(p), side(p[::-1]), side(p)[:1]])


def moor(river: River, at, length: float, beam: float, taken: list) -> tuple[float, float, float] | None:
    """The place for a hull along the bank nearest to `at`: x, z and direction (radians, x to z)."""
    near = shapely.intersection(shapely.boundary(river.water), shapely.Point(at).buffer(MOOR_REACH_M))
    room = shapely.difference(river.free, shapely.union_all(taken)) if taken else river.free
    best = None
    for line in shapely.get_parts(shapely.line_merge(near)):
        for s in np.arange(0, line.length, 3.0):
            q = [line.interpolate(min(max(v, 0), line.length)) for v in (s - 14, s, s + 14)]
            a = math.atan2(q[2].y - q[0].y, q[2].x - q[0].x)
            for sign in (-1, 1):
                for off in np.arange(MOOR_OFF_M, 9.0, 1.2):
                    n = beam / 2 + off
                    x, z = q[1].x - math.sin(a) * n * sign, q[1].y + math.cos(a) * n * sign
                    cost = math.hypot(x - at[0], z - at[1]) + 6 * off
                    if (best is None or cost < best[0]) and shapely.covers(room, hull(x, z, a, length, beam)):
                        best = (cost, x, z, a)
    return best[1:] if best else None


def hull(x: float, z: float, a: float, length: float, beam: float):
    u, v = np.array([math.cos(a), math.sin(a)]) * length / 2, np.array([-math.sin(a), math.cos(a)]) * beam / 2
    c = np.array([x, z])
    return shapely.Polygon([c - u - v, c + u - v, c + u + v, c - u + v])


def berths(data: bytes) -> list:
    """The hulls of the moored boats in a boats.json."""
    return [hull(m["x"], m["z"], m["a"], *m["size"][:2]) for m in json.loads(data)["moored"]]


def no_spurs(p: np.ndarray) -> np.ndarray:
    """A loop without the bits that run out to a point and back the same way."""
    p = _resample(p)
    k = int(SPUR_M / STEP_M)
    i, keep = 0, []
    while i < len(p):
        keep.append(i)
        j = np.arange(i + 4, min(i + k, len(p)))
        back = j[np.hypot(*(p[j] - p[i]).T) < SPUR_WIDE_M] if len(j) else j
        i = int(back[-1]) if len(back) else i + 1
    return p[keep]


def _nearest(p: np.ndarray, q) -> int:
    return int(np.argmin(np.hypot(p[:, 0] - q[0], p[:, 1] - q[1])))


def route(river: River, r: dict, locks: list[dict]) -> dict:
    """One way: points, water level, stops and the stretches in locks (metres along it)."""
    need = r["beam"] / 2 + CLEAR_M
    grid = need - CELL_M / 2  # a narrow channel falls between the cells: a little less, put right below
    pts = [tuple(p) for p in r["points"]]
    closed = r["way"] == "loop"
    # through a lock straight along its middle, elsewhere the cheapest way
    gates = [{tuple(q) for q in k["points"]} for k in locks]
    legs = [
        np.array([a, b], dtype=float) if {a, b} in gates else river.way(a, b, grid)
        for a, b in zip(pts, pts[1:] + (pts[:1] if closed else []), strict=False)
    ]
    p = np.vstack(legs)
    if closed and r.get("spread"):  # (rolled: a spur may lie over the start)
        p = no_spurs(np.roll(no_spurs(p), len(p) // 3, axis=0))
    p = smooth(river, p, need, closed)
    if r["way"] == "there-and-back":
        p = smooth(river, keep_right(river, p, need), need, True, 12)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    y = np.array([river.level(*q) for q in p])
    k = max(int(LEVEL_EASE_M / STEP_M), 1)
    y = np.convolve(np.pad(y, k, mode="edge"), np.ones(2 * k + 1) / (2 * k + 1), mode="valid")
    spans = []
    for i, k0 in enumerate(locks):
        inside = shapely.distance(shapely.LineString(k0["points"]), shapely.points(p)) <= IN_LOCK_M
        for run in np.split(np.flatnonzero(inside), np.flatnonzero(np.diff(np.flatnonzero(inside)) > 1) + 1):
            if len(run) > 3:
                spans.append([i, round(float(s[run[0]]), 1), round(float(s[run[-1]]), 1)])
                y[run] = np.interp(s[run], [s[run[0]], s[run[-1]]], [y[run[0]], y[run[-1]]])
    room = np.clip(river.clearance(p[:, 0], p[:, 1]) - need, 0, ROOM_M)
    for q in (room, room[::-1]):  # it opens and closes gently, so nobody is pushed aside
        for i in range(1, len(q)):
            q[i] = min(q[i], q[i - 1] + ROOM_SLOPE * STEP_M)
    stops = []
    if "stop_s" in r:
        stops.append([0, r["stop_s"]])
        for q in r.get("stops", []):
            d = np.hypot(p[:, 0] - pts[q][0], p[:, 1] - pts[q][1])
            half = len(p) // 2
            stops += [[round(float(s[int(np.argmin(d[:half]))]), 1), r["stop_s"]]]
            stops += [[round(float(s[half + int(np.argmin(d[half:]))]), 1), r["stop_s"]]]
        if r["way"] == "there-and-back" and r.get("stops"):
            stops.append([round(float(s[_nearest(p, pts[-1])]), 1), r["stop_s"]])
    return {
        "id": r["id"],
        "closed": r["way"] != "through",
        "p": [round(float(v), 1) for v in p.ravel()],
        "y": [round(float(v), 2) for v in y],
        "room": [round(float(v), 1) for v in room],
        "locks": sorted(spans, key=lambda v: v[1]),
        "stops": sorted(stops),
    }


def build(water: np.ndarray, pieces: dict) -> tuple[bytes, dict]:
    """The file and its counts, from the drawn water (scene metres)."""
    facts = {r["id"]: r for r in _yaml("boats.B1.yaml")}
    plan = _yaml("game/boat_routes.yaml")
    river = [g for g in water if shapely.area(g) >= RIVER_M2]
    if not river:
        return json.dumps(
            {"version": VERSION, "routes": [], "fleets": [], "moored": [], "weirs": []}
        ).encode(), {}
    body = max(river, key=shapely.area)
    weirs = []
    for r in facts.values():
        lines = r.get("lines") or ([{"ends": r["ends"]}] if r.get("subtype") == "weir" else [])
        for w in lines:
            q = [wgs84_to_scene(lon, lat) for lat, lon in (w.get("points") or w["ends"])]
            weirs.append({"id": r["id"], "fall": r["fall_m"], "p": [round(v, 1) for c in q for v in c]})
    lines = [shapely.LineString(np.reshape(w["p"], (-1, 2))) for w in weirs]
    blocks = [shapely.buffer(g, WEIR_M) for g in lines] + bridge_piers(_yaml("landmark_models.H.yaml")[0])
    rv = River(body, blocks, pieces)
    moored, hulls, missed = [], [], []
    for m in plan["moored"]:
        at = _at(facts[m["at"]]["location"])
        q = moor(rv, at, m["length"], m["beam"], [shapely.buffer(h, 3.0) for h in hulls])
        if q is None:
            missed.append(m["at"])
            continue
        hulls.append(hull(*q, m["length"], m["beam"]))
        moored.append(
            {
                "model": m["model"],
                "name": facts[m["at"]]["name"] if m["model"] in ("hotel", "theatre") else None,
                "x": round(q[0], 1),
                "z": round(q[1], 1),
                "y": round(rv.level(q[0], q[1]), 2),
                "a": round(q[2], 3),
                "size": [m["length"], m["beam"], m["height"]],
            }
        )
    rv = River(body, blocks + [shapely.buffer(h, 2.0) for h in hulls], pieces)
    routes = [route(rv, r, plan["locks"]) for r in plan["routes"]]
    keys = ("id", "model", "name", "routes", "n", "kmh", "hours", "month", "rain")
    fleets = [
        {k: f[k] for k in keys} | {"size": [f["length"], f["beam"], f["height"]], "maxQ": f["max_m3s"]}
        for f in plan["fleets"]
    ]
    for w in weirs:
        w["y"] = round(rv.level(*np.reshape(w["p"], (-1, 2)).mean(axis=0)), 2)
    data = {
        "version": VERSION,
        "locks": [{"id": k["id"], "wait": k["wait_s"]} for k in plan["locks"]],
        "routes": routes,
        "fleets": fleets,
        "moored": moored,
        "weirs": weirs,
    }
    counts = {
        "routes": len(routes),
        "km": round(sum(len(r["y"]) for r in routes) * STEP_M / 1000, 1),
        "lock_passages": sum(len(r["locks"]) for r in routes),
        "boats_at_peak": sum(f["n"] for f in fleets),
        "moored": len(moored),
        "no_berth": missed,
        "weirs": len(weirs),
    }
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(), counts


def load(ctx) -> tuple[np.ndarray, dict]:
    """The drawn water from the built layers."""
    from .ground_probe import _pieces

    return _pieces(ctx, load_dem(ctx, "dem2"))


def report(ctx, out=None) -> int:
    """`pp.py boats`: the ways alone, without packing the area."""
    data, counts = build(*load(ctx))
    for k, v in counts.items():
        print(f"{k}: {v}")
    if out:
        out.write_bytes(data)
        print(f"{len(data) / 1e3:.0f} kB -> {out}")
    return 0
