"""How high the water stands (`settle`), once the ground round it is known as it is drawn.

`water.split_by_tiles` gives every piece one level, a low percentile of the terrain model inside it. That is
wrong in two places. Where a road or an underpass lowers the drawn ground beside a small basin, its sheet hung
in the air over it (user 2026-12-29, Holešovice: a rectangle 3 m over the yard). And a stream that falls 5 m
within a tile was level: drowned at its foot and deep in a slot at its head. So

- a level never stands over the drawn ground along its shore, but for the river, whose level is its own (the
  drawn bank there is behind a quay);
- the water of a stream that falls more than SLOPE_M follows its ground: `Level.at`.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..terrain import Grid
from .terrain_tiles import sample_dem

RIVER_M2 = 60_000.0  # a body this large is the river (or a harbour of it): level
STREAM_W = 9.0  # m: narrower bodies (area over half the outline) are streams
RIVER, POND, STREAM = 0, 1, 2
SHORE_OUT_M = 1.2  # the ground looked at lies this far outside the shore
SHORE_STEP_M = 3.0
LOW_SHARE = 8  # percentile of the shore the water may stand at: single dips are no outlets
UNDER_SHORE_M = 0.12  # the water stands this far under its lowest shore
SLOPE_M = 0.6  # a piece whose ground falls more than this has a sloping surface
NODE_M = 7.0  # shore points of a sloping surface
NODE_REACH_M = 9.0
OVER_M = 0.15  # a sheet this far over the ground beside it floats
FLOAT_SHARE = 0.08


class Level(float):
    """The level of a piece (m Bpv; the lowest, for a sloping one). `at`: the level at points."""

    xz: np.ndarray | None = None
    h: np.ndarray | None = None
    kind: int = RIVER

    def at(self, x, z) -> np.ndarray:
        x, z = np.asarray(x, float), np.asarray(z, float)
        if self.xz is None or not len(x):
            return np.full(len(x), float(self))
        out = np.empty(len(x))
        for i in range(0, len(x), 4096):
            d = np.hypot(x[i : i + 4096, None] - self.xz[:, 0], z[i : i + 4096, None] - self.xz[:, 1])
            w = 1.0 / (d * d + 0.25) ** 2
            out[i : i + 4096] = (w * self.h).sum(axis=1) / w.sum(axis=1)
        return out


def level_at(level, x, z) -> np.ndarray:
    return level.at(x, z) if isinstance(level, Level) else np.full(len(x), float(level))


def _shore(piece, out: float, step: float, tile: float = 1000.0) -> np.ndarray:
    """Points `out` metres outside the shore, but not along the tile's border, which is a cut."""
    ring = shapely.get_exterior_ring(shapely.buffer(piece, out, quad_segs=2))
    n = max(4, int(shapely.length(ring) / step))
    p = shapely.get_coordinates(shapely.line_interpolate_point(ring, np.arange(n) / n, normalized=True))
    x0, z0, x1, z1 = shapely.bounds(piece)
    rim = np.zeros(len(p), bool)
    for k, (a, b) in enumerate(((x0, x1), (z0, z1))):
        for v in (a, b):
            if abs(v / tile - round(v / tile)) < 1e-4:
                rim |= np.abs(p[:, k] - v) < out + 0.05
    return p[~rim]


def kind_of(body) -> int:
    if shapely.area(body) >= RIVER_M2:
        return RIVER
    return STREAM if shapely.area(body) / max(shapely.length(body) / 2, 1e-6) < STREAM_W else POND


def settle(pieces: dict, bodies: np.ndarray, dem: Grid, ground) -> tuple[dict, dict]:
    """`pieces` with their levels set right. `ground(x, z)`: the drawn ground, no water cut into it."""
    tree = shapely.STRtree(bodies)
    kinds = np.array([kind_of(b) for b in bodies], int)
    n = {"pieces": 0, "lowered": 0, "lowered_over_1m": 0, "sloping": 0, "worst_m": 0.0, "worst_at": None}
    out: dict = {}
    whole: dict[int, list] = {}  # the pieces of a pond on both sides of a tile's border: one level
    for key, ps in pieces.items():
        got = []
        for piece, level in ps:
            n["pieces"] += 1
            own = tree.query(shapely.point_on_surface(piece), predicate="dwithin", distance=0.5)
            kind = int(kinds[own[0]]) if len(own) else POND
            new = Level(level)
            if kind != RIVER:
                piece, new = _settled(piece, float(level), dem, ground, kind)
                down = float(level) - float(new)
                if new.xz is not None:
                    n["sloping"] += 1
                elif down > OVER_M:
                    n["lowered"] += 1
                    n["lowered_over_1m"] += down > 1.0
                    if down > n["worst_m"]:
                        c = shapely.point_on_surface(piece)
                        n["worst_m"], n["worst_at"] = round(down, 2), [round(c.x), round(c.y)]
            new.kind = kind
            got.append((piece, new))
            if kind == POND and len(own):
                whole.setdefault(int(own[0]), []).append((got, len(got) - 1))
        out[key] = got
    for parts in whole.values():
        low = Level(min(got[i][1] for got, i in parts))
        low.kind = POND
        for got, i in parts:
            got[i] = (got[i][0], low)
    return out, n


def _settled(piece, level: float, dem: Grid, ground, kind: int) -> tuple[object, Level]:
    p = _shore(piece, SHORE_OUT_M, SHORE_STEP_M)
    g = ground(p[:, 0], p[:, 1]) if len(p) else np.empty(0)
    ok = np.isfinite(g)
    p, g = p[ok], g[ok]
    if not len(g):
        return piece, Level(level)
    lo, hi = np.percentile(g, [LOW_SHARE, 92])
    if hi - lo <= SLOPE_M or kind == POND:
        return piece, Level(min(level, lo - UNDER_SHORE_M))
    fine = shapely.segmentize(piece, NODE_M)
    node = _shore(piece, 0.05, NODE_M)
    if len(node) < 3:
        return piece, Level(min(level, lo - UNDER_SHORE_M))
    inside = np.minimum(sample_dem(dem, node[:, 0], node[:, 1]), ground(node[:, 0], node[:, 1]))
    d = np.hypot(node[:, None, 0] - p[:, 0], node[:, None, 1] - p[:, 1])
    bank = np.where(d <= NODE_REACH_M, g, np.inf).min(axis=1)
    h = np.minimum(np.nan_to_num(inside, nan=np.inf), bank)
    h = np.where(np.isfinite(h), h, level) - UNDER_SHORE_M
    # both shores and the next few metres agree: water is level across, and falls without bumps
    d = np.hypot(node[:, None, 0] - node[:, 0], node[:, None, 1] - node[:, 1])
    for _ in range(2):
        w = np.exp(-((d / NODE_REACH_M) ** 2))
        mean = (w * h).sum(axis=1) / w.sum(axis=1)
        h = np.minimum(h, mean)
    lv = Level(h.min())
    lv.xz, lv.h = node, h
    return fine, lv


def floating(pieces: dict, ground) -> list[tuple[float, float, float, float]]:
    """x, z, share of the shore, m: the sheets that stand over the ground beside them."""
    bad = []
    for ps in pieces.values():
        for piece, level in ps:
            if getattr(level, "kind", POND) == RIVER:
                continue
            p = _shore(piece, SHORE_OUT_M, SHORE_STEP_M)
            if not len(p):
                continue
            over = level_at(level, p[:, 0], p[:, 1]) - ground(p[:, 0], p[:, 1])
            over = over[np.isfinite(over)]
            if len(over) and (over > OVER_M).mean() > FLOAT_SHARE:
                c = shapely.point_on_surface(piece)
                bad.append(
                    (round(c.x), round(c.y), round(float((over > OVER_M).mean()), 2), float(over.max()))
                )
    return sorted(bad, key=lambda b: -b[3])
