"""The short ramps of pack/path_level.py: packed as decks without a parapet, and the walkways on them."""

from __future__ import annotations

import numpy as np
import shapely

from ..areas import TILE_SIZE
from .bridge_sides import FLAG_NO_PARAPET_LEFT, FLAG_NO_PARAPET_RIGHT
from .lines import FLAG_BRIDGE, FLAG_HEIGHTS, KIND_ROAD, TileLine
from .path_level import Slab
from .sim_heights import DRAPE, to_u16

FLAGS = FLAG_BRIDGE | FLAG_HEIGHTS | FLAG_NO_PARAPET_LEFT | FLAG_NO_PARAPET_RIGHT
ON_M = 0.8  # a walkway this near a ramp's middle runs on it
WALK_LIFT_M = 0.25  # the drawn way over its packed height (web: render/surface.ts ROAD_LIFT)
STEP_M = 1.0


def add_to_tiles(per_tile: dict, slabs: list[Slab], lines) -> int:
    """Each ramp as a deck line of its footpath's class, cut at the tile borders (LOD 0)."""
    cls = lines["cls"].to_numpy()
    n = 0
    for q in slabs:
        t = np.floor((q.xz[:-1] + q.xz[1:]) / 2 / TILE_SIZE).astype(int)
        cut = np.flatnonzero((t[1:] != t[:-1]).any(axis=1)) + 1
        for a, b in zip(np.r_[0, cut], np.r_[cut, len(t)], strict=True):
            line = TileLine(KIND_ROAD, int(cls[q.row]), FLAGS, 2 * q.half, q.xz[a : b + 1], q.h[a : b + 1])
            per_tile.setdefault((int(t[a][0]), int(t[a][1])), []).append(line)
            n += 1
    return n


class Walks:
    """Heights for the walkways that run over the ramps."""

    def __init__(self, slabs: list[Slab]):
        self.slabs = slabs
        self.geoms = np.array([shapely.LineString(q.xz) for q in slabs], dtype=object)
        self.tree = shapely.STRtree(self.geoms) if slabs else None

    def on(self, p: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """The walkway's points with a point each metre of a ramp, and their heights (DRAPE off a ramp)."""
        y = np.full(len(p), DRAPE, dtype=np.uint16)
        line = shapely.LineString(p)
        if self.tree is None or line.length < 0.5:
            return p, y
        hit = self.tree.query(line, predicate="dwithin", distance=ON_M)
        if not len(hit):
            return p, y
        cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        s = np.union1d(cum, np.arange(0.0, cum[-1], STEP_M))
        s = s[np.r_[True, np.diff(s) > 0.05]]
        s[-1] = cum[-1]
        q = np.column_stack([np.interp(s, cum, p[:, 0]), np.interp(s, cum, p[:, 1])])
        h = np.full(len(s), np.nan)
        pts = shapely.points(q)
        for k in hit.tolist():
            on = shapely.distance(self.geoms[k], pts) < ON_M
            if on.sum() < 2:
                continue
            sl = self.slabs[k]
            along = np.r_[0.0, np.cumsum(np.hypot(*np.diff(sl.xz, axis=0).T))]
            v = np.interp(shapely.line_locate_point(self.geoms[k], pts[on]), along, sl.h)
            h[on] = np.fmax(h[on], v)
        on = np.isfinite(h)
        if not on.any():
            return p, y
        own = np.isin(s, cum)
        near = on | np.r_[on[1:], False] | np.r_[False, on[:-1]]
        keep = own | near
        out = np.full(len(s), DRAPE, dtype=np.uint16)
        out[on] = to_u16(h[on] + WALK_LIFT_M)
        q[0], q[-1] = p[0], p[-1]
        return q[keep], out[keep]
