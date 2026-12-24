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
    like the renderer's cut cells (render/worker/terrain-steps.ts: each side keeps its corners). As there,
    a step cuts a cell along the straight chord from where it enters to where it leaves, and a cell has at
    most two chords (the sides were once told by the step's direction at the nearest point: where a wall
    jogs round a grid corner that put points on the wrong side, and ramps were built over bumps that nobody
    could see). `steps`: one list for every tile, or a dict of lists per tile (the packed tiles each carry
    their own clipped copies)."""

    def __init__(self, grids: dict[tuple[int, int], tuple[np.ndarray, int]], steps=None, cell: float = 0.0):
        self.grids = grids
        self.cell = cell or LOD_CELL[0]
        per_tile = steps if isinstance(steps, dict) else {None: steps if steps is not None else []}
        self.trees: dict = {}
        self.chords: dict = {}
        for key, lines in per_tile.items():
            geoms = np.asarray(lines, dtype=object)
            if len(geoms):
                self.trees[key] = (geoms, shapely.STRtree(geoms))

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
            steps = self.trees.get(key, self.trees.get(None))
            if steps is not None:
                if key not in self.chords:
                    self.chords[key] = _chords(key, n, self.cell, *steps)
                self._cut(c, u, v, *(q[j0, i0] for q in self.chords[key][0]), self.chords[key][1])
            w = np.stack([(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], axis=1)
            out[m] = (c * w).sum(axis=1)
        return out

    @staticmethod
    def _cut(c, u, v, k1: np.ndarray, k2: np.ndarray, chords: np.ndarray) -> None:
        """Corner heights `c` (n, 4) of the points' cells, in place: beyond the chords `k1`, `k2` (-1: none)
        of the cell, the mean of the corners on the point's side. `u, v`: the points in their cells (0..1)."""
        at = np.flatnonzero(k1 >= 0)
        if not len(at):
            return
        one = _same_side(chords[k1[at]], u[at], v[at])
        two = one & np.where((k2[at] >= 0)[:, None], _same_side(chords[k2[at]], u[at], v[at]), True)
        sm = np.where(two.any(axis=1)[:, None], two, one)
        ok = sm.any(axis=1) & ~sm.all(axis=1)
        at, sm = at[ok], sm[ok]
        cc = c[at]
        mean = (cc * sm).sum(axis=1) / sm.sum(axis=1)
        c[at] = np.where(sm, cc, mean[:, None])


CORNERS = np.array([[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1.0, 1.0]])


def _same_side(chord: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """(n, 4): is the cell's corner on the same side of its chord (ax, az, bx, bz) as the point (u, v)?"""
    ax, az, bx, bz = chord.T
    own = np.sign((bx - ax) * (v - az) - (bz - az) * (u - ax))
    dx, dz = (bx - ax)[:, None], (bz - az)[:, None]
    of = np.sign(dx * (CORNERS[:, 1] - az[:, None]) - dz * (CORNERS[:, 0] - ax[:, None]))
    return (of == own[:, None]) | (of == 0) | (own == 0)[:, None]


def _chords(key: tuple[int, int], n: int, cell: float, geoms: np.ndarray, tree: shapely.STRtree):
    """The chords of a tile's cells as the renderer records them (terrain-steps.ts `record`): two index
    grids (row, column of the bordered grid; -1 none) and the chords in cell units."""
    slots = np.full((2, n + 1, n + 1), -1, dtype=np.int64)
    x0, z0 = key[0] * TILE_SIZE - cell, key[1] * TILE_SIZE - cell
    j, i = (q.ravel() for q in np.mgrid[0 : n + 1, 0 : n + 1])
    ox, oz = x0 + i * cell, z0 + j * cell
    boxes = shapely.box(ox, oz, ox + cell, oz + cell)
    b, k = tree.query(boxes, predicate="intersects")
    o = np.lexsort((k, b))
    b, k = b[o], k[o]
    parts, of = shapely.get_parts(shapely.intersection(geoms[k], boxes[b]), return_index=True)
    line = shapely.get_type_id(parts) == 1
    parts, of = parts[line], of[line]
    ends = np.stack([shapely.get_coordinates(shapely.get_point(parts, e)) for e in (0, -1)], axis=1)
    s = np.stack(
        [shapely.line_locate_point(geoms[k[of]], shapely.points(ends[:, e])) for e in (0, 1)], axis=1
    )
    back = s[:, 0] > s[:, 1]
    ends[back], s[back] = ends[back][:, ::-1], s[back][:, ::-1]
    uv = (ends - np.stack([ox[b[of]], oz[b[of]]], axis=1)[:, None, :]) / cell
    edge = np.concatenate([np.abs(uv), np.abs(uv - 1)], axis=2) < 1e-6  # west, north, east, south
    whole = edge.any(axis=2).all(axis=1)  # a step that starts or ends inside a cell does not cut it
    chords: list[np.ndarray] = []
    for p in np.split(np.arange(len(of)), np.flatnonzero(np.diff(of)) + 1) if len(of) else []:
        p = p[whole[p]]
        if not len(p):
            continue
        a, z = p[np.argmin(s[p, 0])], p[np.argmax(s[p, 1])]
        if (edge[a, 0] & edge[z, 1]).any():
            continue  # in and out through one side: it only bulges into the cell
        row, col = j[b[of[a]]], i[b[of[a]]]
        free = np.flatnonzero(slots[:, row, col] < 0)
        if len(free):
            slots[free[0], row, col] = len(chords)
            chords.append(np.r_[uv[a, 0], uv[z, 1]])
    return slots, np.array(chords).reshape(-1, 4)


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
