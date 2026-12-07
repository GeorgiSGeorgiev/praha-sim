"""The LOD 0 drawn ground of every tile, and building wall bottoms settled onto it.

`03_buildings` and `bp.prepare` put a building's wall bottom 0.5 m under the lowest raw DEM at its
footprint corners, but the ground the renderer draws is the 5 m LOD 0 grid graded under roads and
rails, terraced beside retaining walls and carved under water. Where a road cutting or a terrace's
lower side passes a corner, the drawn ground lies below the raw DEM and the building floated (up to
9 m in the pilot; data check `tests/test_data_ground.py`). The LOD 0 grids are computed once here,
reused by the tile writer, and every wall bottom is lowered to the drawn ground under its corners
minus the skirt. Walls only grow downwards, out of sight under the ground.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..areas import TILE_SIZE
from .terrain_tiles import LOD_CELL


class DrawnGround:
    """Bordered LOD 0 height grids per tile (terrain_tiles.tile_terrain), sampled bilinearly; in a
    cell a terrain step crosses, the corners beyond the step take the mean of the point's own side,
    like the renderer's cut cells (render/worker/terrain-steps.ts: each side keeps its corners)."""

    def __init__(self, grids: dict[tuple[int, int], tuple[np.ndarray, int]], steps=None, cell: float = 0.0):
        self.grids = grids
        self.cell = cell or LOD_CELL[0]
        self.steps = np.asarray(steps if steps is not None else [], dtype=object)
        self.tree = shapely.STRtree(self.steps) if len(self.steps) else None

    def at(self, x: np.ndarray, z: np.ndarray) -> np.ndarray:
        """Heights at scene points (NaN outside the computed tiles)."""
        x, z = np.asarray(x, float), np.asarray(z, float)
        out = np.full(len(x), np.nan)
        tx = np.floor(x / TILE_SIZE).astype(np.int64)
        tz = np.floor(z / TILE_SIZE).astype(np.int64)
        for key in set(zip(tx.tolist(), tz.tolist(), strict=True)):
            if key not in self.grids:
                continue
            h, n = self.grids[key]
            g = h.reshape(n + 2, n + 2)
            m = (tx == key[0]) & (tz == key[1])
            fi = (x[m] - key[0] * TILE_SIZE) / self.cell + 1  # +1: the border row and column
            fj = (z[m] - key[1] * TILE_SIZE) / self.cell + 1
            i0 = np.clip(np.floor(fi).astype(np.int64), 0, n)
            j0 = np.clip(np.floor(fj).astype(np.int64), 0, n)
            u, v = fi - i0, fj - j0
            c = np.stack([g[j0, i0], g[j0, i0 + 1], g[j0 + 1, i0], g[j0 + 1, i0 + 1]], axis=1)
            if self.tree is not None:
                x0 = key[0] * TILE_SIZE + (i0 - 1) * self.cell
                z0 = key[1] * TILE_SIZE + (j0 - 1) * self.cell
                self._cut(c, x[m], z[m], x0, z0)
            w = np.stack([(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], axis=1)
            out[m] = (c * w).sum(axis=1)
        return out

    def _cut(self, c: np.ndarray, x: np.ndarray, z: np.ndarray, x0: np.ndarray, z0: np.ndarray) -> None:
        """Corner heights `c` (n, 4) of the points' cells, in place: beyond a step crossing the cell,
        the mean of the corners on the point's side."""
        cells = shapely.box(x0, z0, x0 + self.cell, z0 + self.cell)
        pi, si = self.tree.query(cells, predicate="crosses")
        if not len(pi):
            return
        pi, first = np.unique(pi, return_index=True)
        si = si[first]
        geoms = self.steps[si]
        pts = shapely.points(x[pi], z[pi])
        s = shapely.line_locate_point(geoms, pts)
        a = shapely.line_interpolate_point(geoms, np.maximum(s - 0.5, 0.0))
        b = shapely.line_interpolate_point(geoms, s + 0.5)
        ax, az, bx, bz = shapely.get_x(a), shapely.get_y(a), shapely.get_x(b), shapely.get_y(b)

        dx, dz = (bx - ax)[:, None], (bz - az)[:, None]
        own = np.sign(dx[:, 0] * (z[pi] - az) - dz[:, 0] * (x[pi] - ax))
        cx = np.stack([x0[pi], x0[pi] + self.cell, x0[pi], x0[pi] + self.cell], axis=1)
        cz = np.stack([z0[pi], z0[pi], z0[pi] + self.cell, z0[pi] + self.cell], axis=1)
        sc = np.sign(dx * (cz - az[:, None]) - dz * (cx - ax[:, None]))
        same = (sc == own[:, None]) | (sc == 0)
        ok = same.any(axis=1) & ~same.all(axis=1) & (own != 0)
        cc = c[pi[ok]]
        sm = same[ok]
        mean = (cc * sm).sum(axis=1) / sm.sum(axis=1)
        c[pi[ok]] = np.where(sm, cc, mean[:, None])


def settle(b: pd.DataFrame, ground: DrawnGround, skirt: float) -> dict:
    """Lower b['wall_bottom'] (in place) to the drawn ground under each footprint's corners minus
    `skirt`, sampling each edge every cell so a cutting between two corners counts too."""
    fp = b["fp"].to_numpy()
    seg = shapely.segmentize(fp, ground.cell)
    coords, idx = shapely.get_coordinates(seg, return_index=True)
    h = ground.at(coords[:, 0], coords[:, 1])
    low = pd.Series(h).groupby(idx).min().reindex(np.arange(len(b))).to_numpy()
    wall = b["wall_bottom"].to_numpy(dtype=float)
    new = np.fmin(wall, low - skirt)
    drop = wall - new
    b["wall_bottom"] = new
    lowered = np.flatnonzero(drop > 0.05)
    worst = lowered[np.argsort(-drop[lowered])[:8]]
    rp = shapely.point_on_surface(fp[worst]) if len(worst) else []
    return {
        "lowered": len(lowered),
        "lowered_over_1m": int((drop > 1.0).sum()),
        "largest_id_m_x_z": [
            [int(b["building_id"].iat[i]), round(float(drop[i]), 1), round(p.x), round(p.y)]
            for i, p in zip(worst, rp, strict=True)
        ],
    }
