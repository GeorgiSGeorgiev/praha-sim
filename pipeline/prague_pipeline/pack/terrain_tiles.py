"""Per-tile terrain grids in the scene frame, sampled from the 5 m DEM, with water carving.

A LOD with cell size `cell` has n = 1000 / cell + 1 vertices per tile side. The packed grid has a
one-cell border: (n + 2)² samples for i, j in [-1, n] at x = 1000 tx + i·cell, z = 1000 tz + j·cell,
row-major over j (z) then i (x). Neighbouring tiles therefore share identical edge heights.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..areas import TILE_SIZE
from ..terrain import Grid
from .frame import scene_to_krovak

LOD_CELL = {0: 10.0, 1: 20.0, 2: 50.0}
CARVE_M = 1.0  # terrain under water sits this far below the water surface


def grid_xz(tx: int, tz: int, cell: float) -> tuple[np.ndarray, np.ndarray, int]:
    n = int(round(TILE_SIZE / cell)) + 1
    idx = np.arange(-1, n + 1, dtype=float)
    xs = tx * TILE_SIZE + idx * cell
    zs = tz * TILE_SIZE + idx * cell
    x, z = np.meshgrid(xs, zs)  # rows = z
    return x.ravel(), z.ravel(), n


def sample_dem(dem: Grid, x: np.ndarray, z: np.ndarray) -> np.ndarray:
    """Bilinear DEM elevation at scene points; points beyond the DEM take its nearest edge value."""
    e, n = scene_to_krovak(x, z)
    w, s, ea, no = dem.bounds
    half = dem.cell / 2
    e = np.clip(e, w + half, ea - half)
    n = np.clip(n, s + half, no - half)
    return dem.sample(e, n)


def carve(h: np.ndarray, x: np.ndarray, z: np.ndarray, pieces: list[tuple[object, float]]) -> int:
    """Lower terrain inside each water piece (scene polygon, level m) to level - CARVE_M."""
    carved = 0
    for geom, level in pieces:
        minx, minz, maxx, maxz = shapely.bounds(geom)
        cand = np.flatnonzero((x >= minx) & (x <= maxx) & (z >= minz) & (z <= maxz))
        if not len(cand):
            continue
        inside = cand[shapely.contains_xy(geom, x[cand], z[cand])]
        lower = inside[h[inside] > level - CARVE_M]
        h[lower] = level - CARVE_M
        carved += len(lower)
    return carved


def tile_terrain(
    dem: Grid, tx: int, tz: int, lod: int, pieces: list[tuple[object, float]]
) -> tuple[np.ndarray, int]:
    """Heights (m Bpv, float) of the bordered grid and n (vertices per side, without border)."""
    x, z, n = grid_xz(tx, tz, LOD_CELL[lod])
    h = sample_dem(dem, x, z)
    carve(h, x, z, pieces)
    return h, n
