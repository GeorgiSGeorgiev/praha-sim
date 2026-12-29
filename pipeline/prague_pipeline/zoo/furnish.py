"""Rocks, trunks, feeding places, climbing frames, shelters, pools and gates of an enclosure.

The table (`has`) says what there is; where each stands is worked out: on ground that is truly free, so that
nothing stands in a wall, a tree or in the way through a door. The same table always gives the same places.
"""

from __future__ import annotations

import math
import zlib
from dataclasses import dataclass, field

import numpy as np
import shapely
import shapely.affinity
from shapely.geometry import LineString, Point, Polygon

from . import traits
from .enclosures import Enclosure
from .zone import Zone

TRUNK_M = 0.7  # room round a living tree
TRIES = 260
KINDS = ("rock", "trunk", "snag", "feed", "climb", "burrow", "shelter", "tier")
POOL_SHARE = 0.1  # of the ground
PLATFORMS = ((0.4, 0.0), (0.65, 2.1), (0.92, 4.2))  # of a climbing frame: share of its height, angle
PLATFORM_R = 0.85
SNAG_LIMBS = ((0.55, 0.4), (0.75, 2.6), (0.95, 4.6))
SNAG_R = 0.7


@dataclass
class Furniture:
    props: list[tuple[str, float, float, float, float]] = field(
        default_factory=list
    )  # kind, x, z, turn, size
    solid: list = field(default_factory=list)  # their footprints
    pools: list = field(default_factory=list)
    doors: list[tuple[float, float, float]] = field(default_factory=list)  # x, z, heading inwards
    gates: list[tuple[float, float, float]] = field(default_factory=list)


def _rng(name: str) -> np.random.Generator:
    return np.random.default_rng(zlib.crc32(name.encode()))


def _sample(g: np.random.Generator, area, n: int) -> np.ndarray:
    x0, z0, x1, z1 = area.bounds
    p = np.column_stack([g.uniform(x0, x1, n * 3), g.uniform(z0, z1, n * 3)])
    return p[shapely.contains_xy(area, p[:, 0], p[:, 1])][:n]


def _middle(line: np.ndarray, ring: Polygon, at: float = 0.5) -> tuple[float, float, float]:
    """A point of a side and the heading (rad, x to z) into the enclosure."""
    ls = LineString(line)
    s = ls.length * at
    p, q = ls.interpolate(max(0, s - 0.4)), ls.interpolate(min(ls.length, s + 0.4))
    d = np.array([q.x - p.x, q.y - p.y])
    d /= max(float(np.hypot(*d)), 1e-9)
    m = ls.interpolate(s)
    n = np.array([-d[1], d[0]])
    if not ring.contains(Point(m.x + n[0] * 0.3, m.y + n[1] * 0.3)):
        n = -n
    return m.x, m.y, math.atan2(n[1], n[0])


def openings(e: Enclosure, f: Furniture) -> None:
    """Doors into the houses, and the keepers' gates in the fence away from the visitors."""
    house = sorted((s for s in e.sides if s[0] == "house"), key=lambda s: -LineString(s[1]).length)
    for _, p in house[:2]:
        if LineString(p).length > 2.0:
            f.doors.append(_middle(p, e.ring))
    back = sorted((s for s in e.sides if s[0] == "back"), key=lambda s: -LineString(s[1]).length)
    front = sorted((s for s in e.sides if s[0] == "front"), key=lambda s: -LineString(s[1]).length)
    want = int(e.rec["has"].get("gates", 0))
    places = [(p, at) for at in (0.5, 0.2, 0.8) for _, p in [*back, *front] if LineString(p).length > 3.0]
    for p, at in places[:want]:
        f.gates.append(_middle(p, e.ring, at))


def _blob(g: np.random.Generator, x: float, z: float, r: float) -> Polygon:
    a = np.linspace(0, 2 * np.pi, 20, endpoint=False)
    k = 1 + 0.13 * np.sin(2 * a + g.uniform(0, 6)) + 0.08 * np.sin(3 * a + g.uniform(0, 6))
    turn, flat = g.uniform(0, np.pi), g.uniform(0.62, 0.85)
    u, v = r * k * np.cos(a), r * k * np.sin(a) * flat
    return Polygon(
        np.column_stack([x + u * np.cos(turn) - v * np.sin(turn), z + u * np.sin(turn) + v * np.cos(turn)])
    )


def _shape(kind: str, x: float, z: float, turn: float, size: float):
    if kind == "trunk":
        d = np.array([math.cos(turn), math.sin(turn)]) * size / 2
        return LineString([(x - d[0], z - d[1]), (x + d[0], z + d[1])]).buffer(0.32)
    if kind == "tier":
        d = np.array([math.cos(turn), math.sin(turn)]) * size / 2
        return LineString([(x - d[0], z - d[1]), (x + d[0], z + d[1])]).buffer(0.1)
    if kind == "shelter":
        roof = shapely.box(x - size / 2, z - size * 0.35, x + size / 2, z + size * 0.35)
        return shapely.affinity.rotate(roof, turn, use_radians=True)
    r = {"rock": size * 1.05, "snag": 0.5, "feed": 0.7 * size, "climb": 1.15, "burrow": 0.6}[kind]
    return Point(x, z).buffer(r)


def perches(kind: str, x: float, z: float, turn: float, size: float) -> list[tuple[float, float, float]]:
    """Where an animal can sit on a climbing frame or a dead tree: x, z, height."""
    spec, r = (PLATFORMS, PLATFORM_R) if kind == "climb" else (SNAG_LIMBS, SNAG_R)
    return [(x + r * math.cos(turn + a), z + r * math.sin(turn + a), size * h) for h, a in spec]


def furnish(e: Enclosure, z: Zone, trees: np.ndarray, houses, wet) -> Furniture:
    g = _rng(e.id)
    f = Furniture()
    has = e.rec["has"]
    openings(e, f)
    doorway = [
        Point(x + 1.4 * math.cos(a), y + 1.4 * math.sin(a)).buffer(1.7) for x, y, a in f.doors + f.gates
    ]
    trunks = [Point(p).buffer(TRUNK_M) for p in trees]
    free = z.land.buffer(-0.3).difference(shapely.union_all([houses.buffer(0.5), wet.buffer(0.3), *trunks]))
    small = max(0.45, min(1.0, math.sqrt(z.land.area) / 22))
    forms = {a["form"] for a in e.rec["animals"]}
    front = [LineString(p) for k, p in e.sides if k == "front"]
    view = shapely.union_all(front) if front else e.ring.exterior

    def put(kind: str, size: float, toward: str = "", gap: float = 0.35, turn: float | None = None) -> bool:
        blocked = shapely.union_all([*f.solid, *doorway])
        reach = {"trunk": 0.5 * size, "shelter": 0.6 * size, "tier": 0.45 * size}.get(kind, 0.0)
        room = free.difference(blocked.buffer(gap))
        if room.is_empty:
            return False
        p = _sample(g, room, TRIES)
        if not len(p):
            return False
        pts = shapely.points(p)
        score = g.uniform(0, 6, len(p))
        if toward == "back":
            score += np.minimum(shapely.distance(pts, view), 25)
        elif toward == "front":
            score -= np.abs(shapely.distance(pts, view) - 0.4 * math.sqrt(z.land.area)) * 1.2
        elif toward == "edge":
            score -= shapely.distance(pts, z.land.exterior) * 2
        for i in np.argsort(-score)[:60]:
            a = float(g.uniform(0, 2 * np.pi)) if turn is None else turn
            s = _shape(kind, p[i][0], p[i][1], a, size)
            if reach and not room.buffer(0.05).contains(s):
                continue
            if not z.land.buffer(-0.1).contains(s) or s.intersects(blocked):
                continue
            f.props.append((kind, float(p[i][0]), float(p[i][1]), a, size))
            f.solid.append(s)
            return True
        return False

    if has.get("pool") and wet.intersection(z.land).area < 12:
        r = math.sqrt(max(3.0, min(70.0, POOL_SHARE * z.land.area)) / math.pi)
        for shrink in (1.0, 0.8, 0.6, 0.45):
            room = free.buffer(-r * shrink * 1.25).difference(shapely.union_all(doorway).buffer(r * shrink))
            p = _sample(g, room, 80) if not room.is_empty else []
            if len(p):
                d = shapely.distance(shapely.points(p), view)
                x, y = p[int(np.argmin(np.abs(d - 0.35 * math.sqrt(z.land.area))))]
                pool = _blob(g, float(x), float(y), r * shrink)
                f.pools.append(pool)
                f.solid.append(pool.buffer(0.25))
                break
    if has.get("tiers"):  # the log edges of Gobi's stepped slope
        for _ in range(16):
            put("tier", float(g.uniform(4, 9)), gap=0.8, turn=float(g.normal(0.85, 0.12)))
    if not f.doors and not has.get("site") and z.land.area > 60 and e.rec["animals"]:
        put("shelter", 2.4 + 2.2 * small if not forms & {"giraffe", "elephant"} else 7.0, "back")
    for _ in range(int(has.get("climb", 0) and max(1, min(6, round(has["climb"] / 2))))):
        put("climb", 2.2 + 1.6 * small, "front")
    for _ in range(int(has.get("feed", 0))):
        put("feed", 0.6 + 0.6 * small, "front")
    for _ in range(int(has.get("burrows", 0))):
        put("burrow", 0.6)
    for i in range(int(has.get("trunks", 0))):
        up = i % 3 == 0 and (forms & (traits.CLIMB | traits.FLY) or z.land.area > 300)
        put("snag" if up else "trunk", (2.6 + 2.4 * small) if up else float(g.uniform(1.6, 5.2) * small))
    if forms & traits.FLY and not any(p[0] in ("climb", "snag") for p in f.props):
        put("snag", 2.6, "front")
    for i in range(int(has.get("rocks", 0))):
        put("rock", float(g.uniform(0.35, 1.35) * small * (1.3 if i < 2 else 1.0)), "edge" if i % 2 else "")
    return f
