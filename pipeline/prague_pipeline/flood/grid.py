"""The flood raster: a 5 m grid in the runtime (scene) frame, rasterising, labelling and flood fill.

The grid is axis-aligned in the scene frame (x east, z = -north) because the web reads it there; the
rest of the pipeline works in EPSG:5514, which is rotated against it by several degrees. Cell
(ix, iz) covers [x0 + ix * cell, x0 + (ix + 1) * cell) x [z0 + iz * cell, ...), index = iz * nx + ix.
"""

from __future__ import annotations

from dataclasses import dataclass

import igraph
import numpy as np
import shapely

CELL_M = 5.0


@dataclass(frozen=True)
class FloodGrid:
    x0: float
    z0: float
    nx: int
    nz: int
    cell: float = CELL_M

    @classmethod
    def covering(cls, bounds: tuple[float, float, float, float], margin: float, cell: float = CELL_M):
        minx, minz, maxx, maxz = bounds
        x0 = np.floor((minx - margin) / cell) * cell
        z0 = np.floor((minz - margin) / cell) * cell
        nx = int(np.ceil((maxx + margin - x0) / cell))
        nz = int(np.ceil((maxz + margin - z0) / cell))
        return cls(float(x0), float(z0), nx, nz, cell)

    @property
    def shape(self) -> tuple[int, int]:
        return (self.nz, self.nx)

    @property
    def size(self) -> int:
        return self.nx * self.nz

    def centres(self) -> tuple[np.ndarray, np.ndarray]:
        """Cell centres, flat arrays in index order."""
        ix = np.arange(self.nx)
        iz = np.arange(self.nz)
        x = self.x0 + (ix + 0.5) * self.cell
        z = self.z0 + (iz + 0.5) * self.cell
        return np.tile(x, self.nz), np.repeat(z, self.nx)

    def index_of(self, x: np.ndarray, z: np.ndarray) -> np.ndarray:
        """Flat cell index of scene points, -1 outside the grid."""
        ix = np.floor((np.asarray(x, dtype=float) - self.x0) / self.cell).astype(np.int64)
        iz = np.floor((np.asarray(z, dtype=float) - self.z0) / self.cell).astype(np.int64)
        ok = (ix >= 0) & (ix < self.nx) & (iz >= 0) & (iz < self.nz)
        return np.where(ok, iz * self.nx + ix, -1)


def rasterize_polygons(grid: FloodGrid, polys, band_rows: int = 64) -> np.ndarray:
    """Flat bool mask of the cells whose centre lies in any of `polys` (scene frame)."""
    mask = np.zeros(grid.size, dtype=bool)
    polys = [p for p in np.asarray(polys, dtype=object).ravel() if p is not None and not p.is_empty]
    if not polys:
        return mask
    merged = shapely.union_all(shapely.make_valid(np.array(polys, dtype=object)))
    xs = grid.x0 + (np.arange(grid.nx) + 0.5) * grid.cell
    for r0 in range(0, grid.nz, band_rows):
        r1 = min(r0 + band_rows, grid.nz)
        z_lo, z_hi = grid.z0 + r0 * grid.cell, grid.z0 + r1 * grid.cell
        band = shapely.intersection(merged, shapely.box(grid.x0, z_lo, grid.x0 + grid.nx * grid.cell, z_hi))
        if band.is_empty:
            continue
        zs = grid.z0 + (np.arange(r0, r1) + 0.5) * grid.cell
        gx, gz = np.tile(xs, r1 - r0), np.repeat(zs, grid.nx)
        mask[r0 * grid.nx : r1 * grid.nx] = shapely.contains_xy(band, gx, gz)
    return mask


def rasterize_lines(grid: FloodGrid, lines, step: float = 1.0) -> np.ndarray:
    """Flat bool mask of the cells the lines pass through, closed over diagonals: no 4-connected path
    of other cells crosses the result (a wall must not leak between two cells touching at a corner)."""
    mask = np.zeros(grid.size, dtype=bool)
    for line in np.asarray(lines, dtype=object).ravel():
        if line is None or line.is_empty:
            continue
        for part in shapely.get_parts(shapely.segmentize(line, step)):
            xy = shapely.get_coordinates(part)
            if len(xy) < 2:
                continue
            ix = np.floor((xy[:, 0] - grid.x0) / grid.cell).astype(np.int64)
            iz = np.floor((xy[:, 1] - grid.z0) / grid.cell).astype(np.int64)
            for a in range(len(ix) - 1):
                _mark(mask, grid, ix[a], iz[a])
                dx, dz = ix[a + 1] - ix[a], iz[a + 1] - iz[a]
                if dx and dz:  # diagonal step: take one of the two cells in between
                    _mark(mask, grid, ix[a] + dx, iz[a])
            _mark(mask, grid, ix[-1], iz[-1])
    return mask


def _mark(mask: np.ndarray, grid: FloodGrid, ix: int, iz: int) -> None:
    if 0 <= ix < grid.nx and 0 <= iz < grid.nz:
        mask[iz * grid.nx + ix] = True


def propagate_labels(grid: FloodGrid, labels: np.ndarray, max_iter: int = 1200) -> np.ndarray:
    """Spread cell labels (>= 0; -1 = none) to every cell by growing outwards, alternating 4- and 8-
    neighbour steps (an octagonal distance): each cell takes the label of its nearest labelled cell."""
    lab = labels.reshape(grid.shape).copy()
    for it in range(max_iter):
        empty = lab < 0
        if not empty.any():
            break
        src = lab.copy()
        shifts = [(0, 1), (0, -1), (1, 0), (-1, 0)]
        if it % 2:
            shifts += [(1, 1), (1, -1), (-1, 1), (-1, -1)]
        got = np.full(lab.shape, -1, dtype=lab.dtype)
        for dz, dx in shifts:
            sh = np.full(lab.shape, -1, dtype=lab.dtype)
            zs = slice(max(dz, 0), grid.nz + min(dz, 0))
            zd = slice(max(-dz, 0), grid.nz + min(-dz, 0))
            xs = slice(max(dx, 0), grid.nx + min(dx, 0))
            xd = slice(max(-dx, 0), grid.nx + min(-dx, 0))
            sh[zd, xd] = src[zs, xs]
            got = np.where(got < 0, sh, got)
        lab = np.where(empty, got, lab)
        if (got[empty] < 0).all():
            break
    return lab.reshape(-1)


def connected_to_seeds(grid: FloodGrid, candidate: np.ndarray, seeds: np.ndarray) -> np.ndarray:
    """Flat bool mask: cells of `candidate` (bool) joined to a cell of `seeds` through 4-neighbours of
    `candidate`. Seeds count as candidates."""
    cand = (candidate | seeds).reshape(grid.shape)
    ids = np.flatnonzero(cand.reshape(-1))
    if not len(ids):
        return np.zeros(grid.size, dtype=bool)
    pos = np.full(grid.size, -1, dtype=np.int64)
    pos[ids] = np.arange(len(ids))
    pairs = []
    right = ids[(ids % grid.nx) < grid.nx - 1]
    right = right[cand.reshape(-1)[right + 1]]
    pairs.append(np.column_stack([pos[right], pos[right + 1]]))
    down = ids[ids < grid.size - grid.nx]
    down = down[cand.reshape(-1)[down + grid.nx]]
    pairs.append(np.column_stack([pos[down], pos[down + grid.nx]]))
    seed_pos = pos[np.flatnonzero(seeds)]
    root = len(ids)  # a virtual node tied to every seed
    pairs.append(np.column_stack([np.full(len(seed_pos), root), seed_pos]))
    edges = np.vstack(pairs)
    g = igraph.Graph(n=root + 1, edges=edges.tolist())
    comp = np.array(g.connected_components().membership)
    keep = comp[:root] == comp[root]
    out = np.zeros(grid.size, dtype=bool)
    out[ids[keep]] = True
    return out
