"""What stands and grows in a garden: chosen by the kind of house, the size and the slope of the ground, put
where it belongs. All of it is generated (nobody maps a compost heap) and hangs on the plot's number.

For each property a grid of free points is scored for each thing: a terrace wants the house's garden side, a
vegetable bed the sun, the compost the far corner, the bins the gate. Nothing stands on paving, a path, a
building, a tree or a neighbour's ground.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import shapely

from . import plots as pl
from .fences import rnd

# as in web/src/render/gardens/things.ts
(TABLE, PARASOL, BENCH, LINE, COMPOST, BUTT, BINS, LETTERBOX, SWING, TRAMPOLINE, SANDPIT, GREENHOUSE, GRILL,
 WOODPILE, SHRUB, FLOWERS, ROSE, CAR, KENNEL, BIKES, CARPET, METER, LAWN, CLIMBER) = range(24)  # fmt: skip
KINDS = (
    "table", "parasol", "bench", "line", "compost", "butt", "bins", "letterbox", "swing", "trampoline",
    "sandpit", "greenhouse", "grill", "woodpile", "shrub", "flowers", "rose", "car", "kennel", "bikes",
    "carpet", "meter", "lawn", "climber",
)  # fmt: skip
# half sides (m) of the ground a thing takes: along its front, in depth
SIZE = {
    TABLE: (1.2, 1.2), PARASOL: (0.3, 0.3), BENCH: (0.8, 0.35), LINE: (2.2, 0.6), COMPOST: (0.7, 0.7),
    BUTT: (0.35, 0.35), BINS: (0.9, 0.4), LETTERBOX: (0.2, 0.2), SWING: (1.4, 1.1), TRAMPOLINE: (1.6, 1.6),
    SANDPIT: (0.9, 0.9), GREENHOUSE: (1.6, 1.1), GRILL: (0.4, 0.4), WOODPILE: (1.2, 0.35), SHRUB: (0.8, 0.8),
    FLOWERS: (0.9, 0.5), ROSE: (0.4, 0.4), CAR: (0.95, 2.2), KENNEL: (0.6, 0.6), BIKES: (1.2, 0.8),
    CARPET: (1.1, 0.5), METER: (0.3, 0.15), LAWN: (2.0, 2.0), CLIMBER: (0.9, 0.2),
}  # fmt: skip
SHED_AREA, BED_AREA, TERRACE_AREA = 7, 8, 4  # gardens/surfaces.py
STEP_M = 1.1
MAX_POINTS = 700
MIN_FREE_M2 = 25.0
STEEP = 0.22  # a steeper garden has no trampoline, pool or bed
EDGE_M = 0.5
GAP_M = 0.35  # between two things
LAWN_MIN_M, LAWN_MAX_M = 1.8, 8.0  # half side of a lawn to mow, reach looked for

# share of the gardens of a kind of house that have the thing (estimates; a tenth of them is left to itself)
SHARE = {
    pl.VILLA: {TERRACE_AREA + 100: 0.75, BENCH: 0.35, COMPOST: 0.4, BUTT: 0.3, BINS: 0.8,
               SHRUB: 1.0, FLOWERS: 0.7, ROSE: 0.5, SWING: 0.12, GRILL: 0.15, BED_AREA + 100: 0.15},
    pl.FAMILY: {TERRACE_AREA + 100: 0.65, BED_AREA + 100: 0.45, SHED_AREA + 100: 0.4, BENCH: 0.2, LINE: 0.35,
                COMPOST: 0.55, BUTT: 0.5, BINS: 0.8, SWING: 0.14, TRAMPOLINE: 0.12,
                SANDPIT: 0.1, GREENHOUSE: 0.12, GRILL: 0.25, WOODPILE: 0.15, SHRUB: 1.0, FLOWERS: 0.55,
                ROSE: 0.35, KENNEL: 0.06},
    pl.TERRACED: {TERRACE_AREA + 100: 0.6, BED_AREA + 100: 0.2, BENCH: 0.2, LINE: 0.2, COMPOST: 0.3,
                  BUTT: 0.3, BINS: 0.75, SHRUB: 1.0, FLOWERS: 0.6, ROSE: 0.35, GRILL: 0.2,
                  SANDPIT: 0.08},
    pl.FLATS: {BENCH: 0.45, LINE: 0.25, CARPET: 0.25, BINS: 0.9, SANDPIT: 0.2, BIKES: 0.3,
               SHRUB: 1.0, FLOWERS: 0.4, ROSE: 0.25, COMPOST: 0.12},
    pl.VILLAGE: {WOODPILE: 0.6, BED_AREA + 100: 0.5, SHED_AREA + 100: 0.35, COMPOST: 0.6, BUTT: 0.6,
                 LINE: 0.4,
                 BINS: 0.7, BENCH: 0.35, SHRUB: 0.8, FLOWERS: 0.4, KENNEL: 0.15},
    pl.HUT: {BED_AREA + 100: 0.85, COMPOST: 0.6, BUTT: 0.85, BENCH: 0.4, SHRUB: 0.7, FLOWERS: 0.6,
             GREENHOUSE: 0.15, GRILL: 0.2, WOODPILE: 0.15, TABLE: 0.3},
}  # fmt: skip
MORE = {SHRUB: 45.0, FLOWERS: 130.0, BED_AREA + 100: 260.0, ROSE: 200.0}  # one more per so many free m²
MOST = {SHRUB: 14, FLOWERS: 4, BED_AREA + 100: 3, ROSE: 4}
WILD = 0.1
# first what needs its place most
ORDER = (TERRACE_AREA + 100, SHED_AREA + 100, GREENHOUSE, BED_AREA + 100, BINS, BUTT, WOODPILE, COMPOST,
         TRAMPOLINE, SWING, SANDPIT, LINE, CARPET, BIKES, BENCH, TABLE, KENNEL, GRILL, FLOWERS, ROSE,
         SHRUB)  # fmt: skip
AREA_HALF = {TERRACE_AREA: (2.4, 1.6), SHED_AREA: (1.4, 1.1), BED_AREA: (2.2, 1.0)}
# share of the houses with ivy or vines on a wall (estimate)
CLIMBS = {pl.VILLA: 0.3, pl.FAMILY: 0.18, pl.TERRACED: 0.12, pl.VILLAGE: 0.25, pl.FLATS: 0.12}
CLIMB_SIDE_M, CLIMB_OUT_M, CLIMB_HIGH_M = 3.0, 0.12, (1.9, 3.3)


@dataclass
class Placed:
    things: list = field(default_factory=list)  # x, z, kind, angle, variant
    areas: list = field(default_factory=list)  # polygon, kind, tone, height


def shrub_var(height: float, seed: int) -> int:
    """A shrub's height (dm) and its own number 0..99 in one."""
    return int(round(height * 10)) * 100 + seed % 100


def rect(x: float, z: float, a: float, half) -> shapely.Polygon:
    """A rectangle whose front (depth axis) looks along angle a (0 = +x)."""
    u, v = np.array([np.cos(a), np.sin(a)]), np.array([-np.sin(a), np.cos(a)])
    w, d = half
    c = np.array([x, z])
    return shapely.Polygon([c - w * v - d * u, c + w * v - d * u, c + w * v + d * u, c - w * v + d * u])


def furnish(
    ident: int, kind: int, ground, house, taken, front, gate, slope: float, bare: bool = True
) -> Placed:
    """The things of one garden. `taken`: ground that is not free (with the houses); `front`: its street side
    or None; `gate`: where one comes in, or None; `slope`: rise per metre; `bare`: no shrubs are
    known there, so some are made up."""
    out = Placed()
    share = SHARE.get(kind)
    if share is None:
        return out
    room = shapely.buffer(ground, -EDGE_M)
    free = shapely.difference(room, taken)
    if free.area < MIN_FREE_M2:
        return out
    x0, z0, x1, z1 = free.bounds
    step = max(STEP_M, np.sqrt((x1 - x0) * (z1 - z0) / MAX_POINTS))
    gx, gz = np.meshgrid(np.arange(x0 + step / 2, x1, step), np.arange(z0 + step / 2, z1, step))
    shapely.prepare(free)
    ok = shapely.contains_xy(free, gx.ravel(), gz.ravel())
    p = np.column_stack([gx.ravel()[ok], gz.ravel()[ok]])
    if len(p) < 6:
        return out
    pts = shapely.points(p)
    dh = shapely.distance(pts, house)
    clear = shapely.distance(pts, shapely.boundary(free))
    db = shapely.distance(
        pts, shapely.get_exterior_ring(max(shapely.get_parts(ground), key=lambda g: g.area))
    )
    df = shapely.distance(pts, front) if front is not None else np.full(len(p), 12.0)
    dg = shapely.distance(pts, shapely.Point(gate)) if gate is not None else df
    mid = shapely.get_coordinates(house.centroid)[0]
    away = (p - mid) / np.maximum(np.hypot(*(p - mid).T), 1e-6)[:, None]
    south = away[:, 1]  # z grows southwards
    hd = _axis(house)

    n_rand = len(ORDER) + 60
    r = rnd(np.full(n_rand, ident) + np.arange(n_rand) * 1_000_003, 21)
    wild = r[-1] < WILD
    put: list = []  # the ground of what stands already: x, z, reach, shape
    score = {
        TERRACE_AREA + 100: lambda: -3 * np.abs(dh - 1.8) + 0.25 * np.minimum(df, 20) + 1.2 * south,
        SHED_AREA + 100: lambda: (
            0.35 * np.minimum(dh, 25) - 1.5 * np.abs(db - 2.0) + 0.3 * np.minimum(df, 20)
        ),
        GREENHOUSE: lambda: 2 * south + 0.2 * np.minimum(dh, 15) - 0.5 * np.abs(db - 2.5),
        BED_AREA + 100: lambda: 2.5 * south + 0.25 * np.minimum(dh, 14) + 0.2 * np.minimum(df, 15) - 0.2 * db,
        BINS: lambda: -dg - 0.5 * db,
        BUTT: lambda: -3 * np.abs(dh - 0.7) + 0.1 * df,
        WOODPILE: lambda: -2 * np.abs(dh - 0.9) + 0.25 * np.minimum(df, 20) - south,
        COMPOST: lambda: 0.3 * np.minimum(dh, 30) - 1.5 * np.abs(db - 1.3) + 0.3 * np.minimum(df, 25),
        LINE: lambda: 0.3 * np.minimum(df, 18) - 0.3 * np.abs(dh - 7) + south,
        TRAMPOLINE: lambda: 0.3 * np.minimum(df, 18) - 0.2 * np.abs(dh - 10) + 0.3 * np.minimum(db, 3),
        SWING: lambda: 0.3 * np.minimum(df, 18) - 0.2 * np.abs(dh - 9),
        SANDPIT: lambda: 0.3 * np.minimum(df, 18) - 0.3 * np.abs(dh - 6),
        BENCH: lambda: 0.15 * np.minimum(df, 18) - 0.6 * np.abs(db - 1.4) + 0.5 * south,
        SHRUB: lambda: -2.2 * np.abs(db - 1.0) - 0.05 * df,
        FLOWERS: lambda: -1.6 * np.abs(dh - 1.1) + 0.8 * south - 0.05 * df,
        ROSE: lambda: -0.12 * df - 0.6 * np.abs(dh - 2.5) + 0.5 * south,
    }
    for i, what in enumerate(ORDER):
        want = share.get(what, 0.0) * (0.35 if wild and what not in (SHRUB, BINS) else 1.0)
        if r[i] >= want or (what == SHRUB and not bare):
            continue
        if slope > STEEP and what in (TRAMPOLINE, SWING, SANDPIT, GREENHOUSE, BED_AREA + 100):
            continue
        count = 1
        if what in MORE:
            count = min(MOST[what], 1 + int(free.area / MORE[what] * (0.5 + r[i + 20])))
        base = score.get(what, lambda: -0.3 * np.abs(dh - 5) + 0.1 * df)()
        # no two gardens alike: the best place moves a little with the plot's number
        s = base + 1.5 * rnd(np.arange(len(p)) + ident * 31, 40 + i)
        half = AREA_HALF[what - 100] if what >= 100 else SIZE[what]
        k_size = 0.8 + 0.5 * r[(i * 7 + 3) % n_rand]
        if what >= 100:
            half = (half[0] * k_size, half[1] * k_size)
        s = np.where(clear < min(half), -np.inf, s)
        for _ in range(count):
            for k in np.argsort(-s)[:12]:
                if s[k] == -np.inf:
                    break
                q = p[k]
                a = _facing(what, q, mid, hd, house)
                box = rect(q[0], q[1], a, half)
                reach = float(np.hypot(*half))
                if not free.contains(box) or any(
                    (q[0] - x) ** 2 + (q[1] - z) ** 2 < (reach + far + GAP_M) ** 2 and box.dwithin(o, GAP_M)
                    for x, z, far, o in put
                ):
                    s[k] = -np.inf
                    continue
                put.append((q[0], q[1], reach, box))
                var = int(1000 * rnd(np.array([ident + int(k)]), 60 + i)[0])
                if what == SHRUB:
                    var = shrub_var(0.8 + 1.4 * (var % 100) / 100, var)
                if what >= 100:
                    height = 2.1 + 0.5 * k_size if what - 100 == SHED_AREA else 0.0
                    out.areas.append((box, what - 100, var % 16, height))
                    if what - 100 == TERRACE_AREA and r[i + 20] < 0.8:
                        out.things.append((q[0], q[1], TABLE, a, var))
                        if r[i + 22] < 0.45:
                            out.things.append((q[0], q[1], PARASOL, a, var))
                else:
                    out.things.append((q[0], q[1], what, a, var))
                near = np.hypot(*(p - q).T) < (2 * min(half) + GAP_M)
                s[near] = -np.inf
                break
    out.things += climbers(ident, kind, house, free)
    if kind != pl.HUT and slope <= STEEP and not wild:
        # the biggest free square of lawn, for whoever mows it (nothing to see until somebody does)
        gap = np.minimum(clear, LAWN_MAX_M)
        if put:
            gap = np.minimum(gap, shapely.distance(pts, shapely.union_all([o for *_, o in put])))
        k = int(np.argmax(gap))
        half = float(gap[k]) / np.sqrt(2) - 0.5
        if half >= LAWN_MIN_M:
            out.things.append((p[k][0], p[k][1], LAWN, hd, shrub_var(half, ident)))
    return out


def climbers(ident: int, kind: int, house, free) -> list[tuple]:
    """Three plants side by side up a wall of the house, where the ground before it is free (so not over a
    path, a drive or a door that one leads to). None reaches higher than a ground floor and a half."""
    r = rnd(np.full(5, ident) + np.arange(5) * 7919, 87)
    if r[0] >= CLIMBS.get(kind, 0.0):
        return []
    shell = shapely.get_exterior_ring(max(shapely.get_parts(house), key=lambda g: g.area))
    ring = shapely.get_coordinates(shell)
    inside = shapely.Polygon(ring)
    sides = [k for k in range(len(ring) - 1) if np.hypot(*(ring[k + 1] - ring[k])) >= CLIMB_SIDE_M]
    for turn in range(len(sides)):
        k = sides[(int(r[1] * len(sides)) + turn) % len(sides)]
        a, b = ring[k], ring[k + 1]
        long = float(np.hypot(*(b - a)))
        u = (b - a) / long
        n = np.array([u[1], -u[0]])
        if inside.contains(shapely.Point((a + b) / 2 + 0.05 * n)):
            n = -n
        at = 1.4 + r[2] * (long - 2.8)
        put = [(a + u * (at + d), h) for d, h in ((-0.75, 0.75), (0.0, 1.0), (0.7, 0.6))]
        if not all(free.contains(shapely.Point(q + 0.95 * n)) for q, _ in put):
            continue
        high = CLIMB_HIGH_M[0] + r[3] * (CLIMB_HIGH_M[1] - CLIMB_HIGH_M[0])
        face = float(np.arctan2(n[1], n[0]))
        return [(*(q + CLIMB_OUT_M * n), CLIMBER, face, shrub_var(high * h, int(100 * r[4]))) for q, h in put]
    return []


def _axis(house) -> float:
    """Direction of a house's longer wall."""
    c = shapely.get_coordinates(shapely.minimum_rotated_rectangle(house))
    if len(c) < 4:
        return 0.0
    e = c[1:3] - c[0:2]
    v = e[int(np.argmax(np.hypot(*e.T)))]
    return float(np.arctan2(v[1], v[0]))


def _facing(what: int, q: np.ndarray, mid: np.ndarray, axis: float, house) -> float:
    """Square to the house: the quarter turn nearest to looking away from it (benches look at it)."""
    if what in (SHRUB, ROSE, TRAMPOLINE):
        return 0.0
    near = shapely.get_coordinates(shapely.shortest_line(house, shapely.Point(q)))
    d = q - (near[0] if len(near) else mid)
    a = np.arctan2(d[1], d[0]) + (np.pi if what == BENCH else 0.0)
    return float(axis + np.round((a - axis) / (np.pi / 2)) * (np.pi / 2))
