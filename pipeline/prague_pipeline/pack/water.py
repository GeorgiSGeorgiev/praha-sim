"""Water bodies for rendering: IPR + OSM water polygons, dissolved, split per tile, one level each.

DMR 4G interpolates across the river, so the DEM over water is not the water surface. Each
(body ∩ tile) piece takes a low percentile of the DEM sampled inside it as its level. Weirs
therefore show up as small steps at tile edges at most. This is a documented M2 approximation; a
proper water-surface model comes with the M6 flood work.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..areas import TILE_SIZE
from ..terrain import Grid
from .terrain_tiles import sample_dem

MIN_M2 = 20.0
LEVEL_PERCENTILE = 10
SAMPLE_STEP = 5.0
WATER_CLASS = 14


def bodies(ipr_geoms: np.ndarray, osm_geoms: np.ndarray) -> np.ndarray:
    """Dissolved water polygons (scene frame), exploded into single polygons >= MIN_M2."""
    allg = np.concatenate([np.asarray(ipr_geoms, dtype=object), np.asarray(osm_geoms, dtype=object)])
    if not len(allg):
        return np.empty(0, dtype=object)
    merged = shapely.union_all(shapely.make_valid(allg))
    parts = shapely.get_parts(merged)
    parts = parts[np.isin(shapely.get_type_id(parts), [3])]  # polygons only
    return parts[shapely.area(parts) >= MIN_M2]


def piece_level(dem: Grid, piece) -> float:
    minx, minz, maxx, maxz = shapely.bounds(piece)
    xs = np.arange(minx + SAMPLE_STEP / 2, maxx, SAMPLE_STEP)
    zs = np.arange(minz + SAMPLE_STEP / 2, maxz, SAMPLE_STEP)
    if len(xs) and len(zs):
        gx, gz = np.meshgrid(xs, zs)
        gx, gz = gx.ravel(), gz.ravel()
        inside = shapely.contains_xy(piece, gx, gz)
        if inside.sum() >= 4:
            return float(np.percentile(sample_dem(dem, gx[inside], gz[inside]), LEVEL_PERCENTILE))
    p = shapely.point_on_surface(piece)
    return float(sample_dem(dem, np.array([p.x]), np.array([p.y]))[0])


def split_by_tiles(geoms: np.ndarray, dem: Grid) -> dict[tuple[int, int], list[tuple[object, float]]]:
    """{(tx, tz): [(polygon piece, level m Bpv)]}, pieces clipped to the tile squares."""
    out: dict[tuple[int, int], list[tuple[object, float]]] = {}
    for g in geoms:
        minx, minz, maxx, maxz = shapely.bounds(g)
        for tx in range(int(np.floor(minx / TILE_SIZE)), int(np.floor(maxx / TILE_SIZE)) + 1):
            for tz in range(int(np.floor(minz / TILE_SIZE)), int(np.floor(maxz / TILE_SIZE)) + 1):
                sq = shapely.box(tx * TILE_SIZE, tz * TILE_SIZE, (tx + 1) * TILE_SIZE, (tz + 1) * TILE_SIZE)
                cut = shapely.intersection(g, sq)
                for piece in shapely.get_parts(cut):
                    if piece.geom_type == "Polygon" and piece.area >= MIN_M2:
                        out.setdefault((tx, tz), []).append((piece, piece_level(dem, piece)))
    return out
