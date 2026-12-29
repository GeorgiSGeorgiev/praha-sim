"""furniture.json: benches, litter bins and street lamps (user 2026-12-27/28). All that OpenStreetMap has is
there, moved no farther than it needs to stand free (pack/stop_posts.py `Blocked`, pack/vehicle_room.py);
where the map is thin, plausible ones are added by a fixed rule and marked as our own (`own`). Kinds and sizes
are typical ones of Prague, not measured on the spot (estimates)."""

from __future__ import annotations

import json
import zlib

import numpy as np
import shapely

from . import bench_rows as br
from . import stop_posts as sp
from .playthings import BOARD, FOUNTAIN

VERSION = 1
BENCH_DEEP_M, BENCH_LONG_M, SEAT_M = 0.6, 1.8, 0.6
LEGS_M = 0.45  # free before a bench: the sitters' feet
BENCH_REACH_M, BIN_REACH_M, LAMP_REACH_M = 4.0, 2.5, 2.5
BIN_R_M, LAMP_R_M = 0.28, 0.09
LEVEL_M = 0.28  # the ground under a bench rises no more than this along it
WALL_M, WAY_M, WATER_M = 2.6, 7.0, 22.0  # what a bench turns from or to
# benches: 0 wooden with a back and cast-iron sides, 1 wooden without a back, 2 a block of stone or concrete,
# 3 steel with wooden slats
WOOD, PLAIN, BLOCK, STEEL = 0, 1, 2, 3
MAST, LANTERN, PARK = 0, 1, 2  # lamps: a mast with its arm over the road, the old town's lantern, a park's
OWN_BENCH_EVERY_M, OWN_BENCH_FREE_M = 45.0, 38.0
OWN_LAMP_EVERY_M, OWN_LAMP_FREE_M = 34.0, 24.0
BEHIND_M = 1.75
COMPASS = {q: k * 22.5 for k, q in enumerate(
    "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split()
)}  # fmt: skip


def noise(x: float, z: float, k: int = 0) -> float:
    """The same number in [0, 1) for the same place on every build."""
    return (zlib.crc32(f"{x:.1f},{z:.1f},{k}".encode()) % 9973) / 9973


def heading(tag) -> float | None:
    """The direction a sitter looks, as a scene angle (east 0, south a quarter), from OSM's `direction`."""
    q = str(tag or "").strip().upper()
    try:
        deg = COMPASS[q] if q in COMPASS else float(q)
    except ValueError:
        return None
    return float(np.radians(deg - 90.0)) if np.isfinite(deg) else None


def kind_of(material, backrest) -> int:
    m = str(material or "")
    if any(q in m for q in ("stone", "concrete", "granite", "marble", "brick")):
        return BLOCK
    if "metal" in m or "steel" in m:
        return STEEL
    return PLAIN if backrest == "no" else WOOD


def length_of(seats) -> float:
    try:
        n = int(float(str(seats)))
    except ValueError:
        return BENCH_LONG_M
    return float(np.clip(n * SEAT_M, 1.2, 3.0))


class Lines:
    """The nearest of some lines or areas, and the point of it."""

    def __init__(self, geoms: np.ndarray):
        self.geoms, self.tree = geoms, shapely.STRtree(geoms)

    def to(self, p: np.ndarray, reach: float) -> tuple[np.ndarray, float] | None:
        if not len(self.geoms):
            return None
        pt = shapely.Point(p)
        k = self.tree.query_nearest(pt, max_distance=reach, all_matches=False)
        if not len(k):
            return None
        q = shapely.get_coordinates(shapely.shortest_line(pt, self.geoms[int(k[0])]))[1]
        return q, float(np.hypot(*(q - p)))


def facing(p: np.ndarray, walls: Lines, ways: Lines, water: Lines) -> float:
    """Where a bench looks if nobody mapped it: from the wall behind it, to the river, else to the way."""
    for lines, reach, sign in ((walls, WALL_M, -1), (water, WATER_M, 1), (ways, WAY_M, 1)):
        got = lines.to(p, reach)
        if got and got[1] > 0.05:
            d = (got[0] - p) * sign
            return float(np.arctan2(d[1], d[0]))
    return noise(*p) * 2 * np.pi


def bench_shape(q: np.ndarray, a: float, long: float):
    """The bench and the feet of who sits on it."""
    return bench_shapes(q.reshape(1, 2), a, long)[0]


def bench_shapes(q: np.ndarray, a: float, long: float) -> np.ndarray:
    """... at each of these places."""
    mid = q + np.array([np.cos(a), np.sin(a)]) * LEGS_M / 2
    return sp.rects(np.column_stack([mid, np.full(len(q), a)]), (BENCH_DEEP_M + LEGS_M) / 2, long / 2 + 0.05)


class Yard:
    """What stands so far, and the ground under it."""

    def __init__(self, blocked: sp.Blocked, ground):
        self.blocked, self.ground = blocked, ground
        self.cells: dict[tuple[int, int], list] = {}

    def y(self, *pts: np.ndarray) -> np.ndarray:
        q = np.array(pts)
        return np.asarray(self.ground(q[:, 0], q[:, 1]), dtype=float)

    def free(self, shape) -> bool:
        return not self.blocked.hits(np.array([shape]))[0] and self._room(shape)

    def _room(self, shape) -> bool:
        """Nothing put down so far touches it."""
        c = shape.centroid
        i, j = int(c.x // 8), int(c.y // 8)
        near = (g for a in (-1, 0, 1) for b in (-1, 0, 1) for g in self.cells.get((i + a, j + b), ()))
        return not any(g.intersects(shape) for g in near)

    def _tries(self, p: np.ndarray, offs: np.ndarray, shapes):
        """The places p + offs with nothing fixed in the way, the nearest first: (point, shape). The
        first alone, as it is mostly free, then all the others at once."""
        for part in (slice(0, 1), slice(1, None)):
            q = p + offs[part]
            if not len(q):
                return
            g = shapes(q)
            for k in np.flatnonzero(~self.blocked.hits(g)):
                if self._room(g[k]):
                    yield q[k], g[k]

    def put(self, shape) -> None:
        c = shape.centroid
        self.cells.setdefault((int(c.x // 8), int(c.y // 8)), []).append(shape)

    def stands(self, q: np.ndarray, a: float, long: float) -> bool:
        """There is room for a bench right here."""
        side = np.array([-np.sin(a), np.cos(a)]) * long / 2
        return self.free(bench_shape(q, a, long)) and np.ptp(self.y(q - side, q, q + side)) <= LEVEL_M

    def bench(
        self,
        p: np.ndarray,
        a: float,
        long: float,
        reach: float = BENCH_REACH_M,
        seats: br.Seats | None = None,
    ) -> tuple | None:
        """`seats`: those that stand already; none goes behind or before one that looks the same way."""
        side = np.array([-np.sin(a), np.cos(a)]) * long / 2
        offs = sp.spiral(reach, 0.4) if reach else np.zeros((1, 2))
        for q, shape in self._tries(p, offs, lambda q: bench_shapes(q, a, long)):
            if seats is not None and seats.row(q, a, long):
                continue
            y = self.y(q - side, q, q + side)
            if np.ptp(y) <= LEVEL_M:  # (never where the ground has no height)
                self.put(shape)
                return q, float(y.min())
        return None

    def post(self, p: np.ndarray, r: float, reach: float) -> tuple | None:
        for q, shape in self._tries(
            p, sp.spiral(reach, 0.3), lambda q: shapely.buffer(shapely.points(q), r, quad_segs=4)
        ):
            y = float(self.y(q)[0])
            if np.isfinite(y):
                self.put(shape.buffer(0.15, 4))
                return q, y
        return None


def along(line, every: float, first: float) -> list[tuple[np.ndarray, np.ndarray]]:
    """Points of a line and its direction there."""
    out = []
    for s in np.arange(first, line.length, every):
        a, b = shapely.get_coordinates(shapely.line_interpolate_point(line, [max(s - 0.5, 0), s + 0.5]))
        d = b - a
        n = float(np.hypot(*d))
        if n > 1e-6:
            out.append(((a + b) / 2, d / n))
    return out


class Taken:
    """Points on a grid, for `is there one within r`."""

    def __init__(self, r: float):
        self.r, self.cells = r, {}

    def add(self, q) -> None:
        self.cells.setdefault((int(q[0] // self.r), int(q[1] // self.r)), []).append(
            (float(q[0]), float(q[1]))
        )

    def near(self, q) -> bool:
        i, j = int(q[0] // self.r), int(q[1] // self.r)
        return any(
            np.hypot(x - q[0], z - q[1]) < self.r
            for a in (-1, 0, 1)
            for b in (-1, 0, 1)
            for x, z in self.cells.get((i + a, j + b), ())
        )


def _pattern(yard: Yard, g: br.Group, size: np.ndarray, behind: np.ndarray, seats: br.Seats):
    """(which, its place or None, the way it looks, length): all give way by the same distance."""
    who = [(k, i) for k, i in enumerate(g.who) if not behind[i]]

    def tries(k: int, i: int, m: float, slide) -> tuple | None:
        for s in slide:
            q, a = g.at(k, m, s)
            if got := yard.bench(q, a, size[i], 0.0, seats):
                return got, a
        return None

    best, most = 0.0, -1.0
    for m in br.SHIFTS_M:
        n = sum(yard.stands(*g.at(k, m), size[i]) for k, i in who) - 0.35 * abs(m)
        if n > most + 1e-9:
            best, most = m, n
    for k, i in who:
        got = tries(k, i, best, (0.0, 0.3, -0.3, 0.6, -0.6, 1.0, -1.0, 1.5, -1.5, 2.0, -2.0))
        yield i, got[0] if got else None, got[1] if got else 0.0, size[i]


def benches(yard: Yard, mapped: list, paths: np.ndarray, look: tuple) -> tuple[list, dict]:
    """`mapped`: (point, direction or None, kind, length); `paths`: ways through parks and along the river,
    for our own ones. Rows [x, z, y, a, kind, length, own]."""
    rows, lost, moved = [], [], []
    taken = Taken(OWN_BENCH_FREE_M)
    at = np.array([m[0] for m in mapped], dtype=float).reshape(-1, 2)
    look_to = np.array([facing(p, *look) if a is None else a for p, a, *_ in mapped], dtype=float)
    patterns = br.groups(at, look_to)
    for g in patterns:
        look_to[g.who] = g.a
    size = np.array([m[3] for m in mapped], dtype=float)
    behind = br.second(at, look_to, size)
    seats = br.Seats()

    def stand(i: int, got: tuple | None, a: float, long: float) -> None:
        if got is None:
            lost.append([round(float(v)) for v in at[i]])
            return
        q, y = got
        moved.append(float(np.hypot(*(q - at[i]))))
        taken.add(q)
        seats.add(q, a, long)
        rows.append([*q, y, a, mapped[i][2], long, 0])

    together = set()
    for g in patterns:
        together |= set(g.who.tolist())
        for i, got, a, long in _pattern(yard, g, size, behind, seats):
            stand(i, got, a, long)
    for i, (p, _, _, long) in enumerate(mapped):
        if i in together or behind[i]:
            continue
        a = look_to[i]
        got = yard.bench(p, a, long, seats=seats) or yard.bench(p, a, 1.2, seats=seats)
        stand(i, got, a, long)
    n = len(rows)
    for line in paths:
        for c, d in along(line, OWN_BENCH_EVERY_M, 12.0 + 20.0 * noise(*shapely.get_coordinates(line)[0])):
            if taken.near(c):
                continue
            side = np.array([-d[1], d[0]]) * (1 if noise(*c, 1) < 0.5 else -1)
            p = c + side * 2.1
            got = yard.bench(p, float(np.arctan2(-side[1], -side[0])), BENCH_LONG_M, 1.2, seats)
            if got:
                taken.add(got[0])
                kind = WOOD if noise(*c, 2) < 0.8 else PLAIN
                rows.append([*got[0], got[1], np.arctan2(-side[1], -side[0]), kind, BENCH_LONG_M, 1])
    return rows, {
        "mapped": len(mapped),
        "drawn": n,
        "second_row": int(behind.sum()),
        "patterns": [sum(g.ring is not None for g in patterns), sum(g.ring is None for g in patterns)],
        "no_room": len(lost),
        "no_room_at": lost[:12],
        "moved_m_p50_p95": [round(float(v), 1) for v in np.percentile(moved or [0], [50, 95])],
        "own": len(rows) - n,
    }


def bins(yard: Yard, mapped: list, near: list) -> tuple[list, dict]:
    """`near`: our own benches; every third gets a bin where none is mapped. Rows [x, z, y, own]."""
    rows, lost = [], 0
    taken = Taken(30.0)
    for p in mapped:
        got = yard.post(p, BIN_R_M, BIN_REACH_M)
        if got is None:
            lost += 1
            continue
        taken.add(got[0])
        rows.append([*got[0], got[1], 0])
    n = len(rows)
    for b in near:
        q = np.array(b[:2])
        if noise(*q, 3) > 0.34 or taken.near(q):
            continue
        side = np.array([-np.sin(b[3]), np.cos(b[3])]) * (b[5] / 2 + 0.55)
        got = yard.post(q + side, BIN_R_M, 0.9)
        if got:
            taken.add(got[0])
            rows.append([*got[0], got[1], 1])
    return rows, {"mapped": len(mapped), "drawn": n, "no_room": lost, "own": len(rows) - n}


def lamps(
    yard: Yard, mapped: list, streets: list, paths: list, decks: list, old, crown=None
) -> tuple[list, dict]:
    """`mapped`: (point, kind or None); `streets`: (line, metres from its middle to the kerb) and `paths`, for
    our own; `decks`: (line, heights) of bridges' parapets; `old`: the old town, whose lamps are lanterns;
    `crown`: whether a point lies under a tree (none of our own stands there).
    Rows [x, z, y, a (the way the arm hangs), kind, own, on a deck]."""
    road = Lines(np.array([s[0] for s in streets], dtype=object))
    rail = Lines(np.array([shapely.LineString(q) for q, _ in decks], dtype=object))
    rows, lost, on_deck, shaded = [], 0, 0, 0
    taken = Taken(OWN_LAMP_FREE_M)

    def to_road(q: np.ndarray, reach: float = 16.0) -> tuple[float, float]:
        got = road.to(q, reach)
        if not got or got[1] < 0.05:
            return noise(*q) * 6.28, 99.0
        d = got[0] - q
        return float(np.arctan2(d[1], d[0])), got[1]

    def usual(q: np.ndarray, far: float) -> int:
        if shapely.contains_xy(old, q[0], q[1]):
            return LANTERN
        return MAST if far < 12 else PARK

    for p, kind in mapped:
        top = _on_deck(p, rail, decks, yard)
        if top is not None:
            q, y, a = top
            on_deck += 1
            taken.add(q)
            rows.append([*q, y, a, LANTERN if shapely.contains_xy(old, *q) else MAST, 0, 1])
            continue
        got = yard.post(p, LAMP_R_M, LAMP_REACH_M)
        if got is None:
            lost += 1
            continue
        a, far = to_road(got[0])
        taken.add(got[0])
        rows.append([*got[0], got[1], a, usual(got[0], far) if kind is None else kind, 0, 0])
    n = len(rows)
    for lines, own_kind in ((streets, None), (paths, PARK)):
        for line, off in lines:
            start = 6.0 + 14.0 * noise(*shapely.get_coordinates(line)[0])
            for k, (c, d) in enumerate(along(line, OWN_LAMP_EVERY_M, start)):
                if taken.near(c):
                    continue
                turn = 1 if (k % 2 == 0 or off < 5) else -1
                # behind the parked cars where the pavement is wide enough, else at the kerb
                tries = [
                    (side, m)
                    for m in ((off + BEHIND_M, off) if off >= 3 else (off,))
                    for side in (turn, -turn)
                ]
                for side, m in tries:
                    out = np.array([-d[1], d[0]]) * side
                    if crown is not None and crown(c + out * m):
                        got = None
                        shaded += 1
                        continue
                    got = yard.post(c + out * m, LAMP_R_M, 0.0 if m == off else 0.3)
                    if got:
                        break
                if not got:
                    continue
                taken.add(got[0])
                kind = usual(got[0], 0.0) if own_kind is None else own_kind
                if own_kind == PARK and shapely.contains_xy(old, *got[0]):
                    kind = LANTERN
                rows.append([*got[0], got[1], float(np.arctan2(-out[1], -out[0])), kind, 1, 0])
    return rows, {
        "mapped": len(mapped),
        "drawn": n,
        "on_bridges": on_deck,
        "no_room": lost,
        "own": len(rows) - n,
        "tries_under_a_tree": shaded,
    }


def _on_deck(p: np.ndarray, rail: Lines, decks: list, yard: Yard) -> tuple | None:
    """The place on the parapet for a lamp mapped on a bridge: (point, height, direction over the deck)."""
    got = rail.to(p, 3.5)
    if not got:
        return None
    k = int(rail.tree.query_nearest(shapely.Point(p), max_distance=3.5, all_matches=False)[0])
    xz, h = decks[k]
    line = rail.geoms[k]
    s = float(np.clip(shapely.line_locate_point(line, shapely.Point(p)), 0.3, max(line.length - 0.3, 0.3)))
    a, b = shapely.get_coordinates(shapely.line_interpolate_point(line, [s - 0.2, s + 0.2]))
    q = (a + b) / 2
    along_m = np.r_[0, np.cumsum(np.hypot(*np.diff(xz, axis=0).T))]
    y = float(np.interp(s, along_m, h))
    if y - float(yard.y(q)[0]) < 1.4:  # it stands on the land already
        return None
    d = b - a
    # (the deck lies on the left of travel, as in pack/solids.py `_inside`)
    inward = np.array([-d[1], d[0]]) / max(float(np.hypot(*d)), 1e-9)
    return q + inward * 0.2, y, float(np.arctan2(inward[1], inward[0]))


def solid(rows: dict) -> list[tuple]:
    """What nobody walks through: (line, half thickness, on the ground) for pack/solids.py."""
    out = []
    for x, z, _, a, _, long, _ in rows["benches"]:
        s = np.array([-np.sin(a), np.cos(a)]) * (long / 2 - 0.1)
        out.append((np.array([[x, z] - s, [x, z] + s]), BENCH_DEEP_M / 2, True))
    posts = [q for q in rows.get("play", []) if q[4] in (FOUNTAIN, BOARD)]
    for r, half in ((rows["bins"], 0.2), (rows["lamps"], 0.08), ([q[:3] for q in posts], 0.25)):
        out += [(np.array([[q[0] - 0.2, q[1]], [q[0] + 0.2, q[1]]]), half, True) for q in r if not _deck(q)]
    return out


def _deck(q: list) -> bool:
    return len(q) == 7 and bool(q[6])


def at_kerb(rows: dict) -> np.ndarray:
    """(n, 2) points of all of it, for the parking spaces beside it (pack/kerbs.py)."""
    pts = [r[:2] for k in ("bins", "lamps") for r in rows[k] if not _deck(r)]
    for x, z, _, a, _, long, _ in rows["benches"]:
        s = np.array([-np.sin(a), np.cos(a)]) * (long / 2 - 0.2)
        pts += [[x - s[0], z - s[1]], [x + s[0], z + s[1]]]
    return np.array(pts, dtype=float).reshape(-1, 2)


def encode(rows: dict) -> bytes:
    doc = {
        "version": VERSION,
        "fields": {
            "benches": ["x", "z", "y", "a", "kind", "length", "own"],
            "bins": ["x", "z", "y", "own"],
            "lamps": ["x", "z", "y", "a", "kind", "own", "deck"],
            "picnics": ["x", "z", "a", "n"],
            "play": ["x", "z", "y", "a", "kind", "long", "own"],
        },
        **{
            k: [[_short(v) for v in r] for r in rows.get(k, [])]
            for k in ("benches", "bins", "lamps", "picnics", "play")
        },
    }
    return json.dumps(doc, separators=(",", ":")).encode()


def _short(v) -> float | int:
    v = round(float(v), 2)
    return int(v) if v == int(v) else v
