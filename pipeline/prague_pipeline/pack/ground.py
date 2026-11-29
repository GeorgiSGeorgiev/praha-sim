"""Per-tile land-use class raster (u8, class ids from landuse.CLASSES; 255 = no data / outside).

IPR ground-level polygons are painted first (largest first, so small features win where the
partition overlaps), then OSM polygons fill pixels that are still unknown or outside IPR coverage.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..areas import TILE_SIZE
from .raster import fill

LOD_RASTER = {0: 1024, 1: 256, 2: 64}
OUTSIDE = 255
UNKNOWN = 0


class Layer:
    """Polygons with a class id, indexed for per-tile queries, in painting order (largest first)."""

    def __init__(self, geoms: np.ndarray, classes: np.ndarray):
        geoms = np.asarray(geoms, dtype=object)
        order = np.argsort(-shapely.area(geoms), kind="stable")
        self.geoms = geoms[order]
        self.classes = np.asarray(classes, dtype=np.uint8)[order]
        self.tree = shapely.STRtree(self.geoms)

    def in_box(self, box) -> np.ndarray:
        return np.sort(self.tree.query(box, predicate="intersects"))


def tile_raster(tx: int, tz: int, lod: int, ipr: Layer, osm: Layer) -> np.ndarray:
    size = LOD_RASTER[lod]
    res = TILE_SIZE / size
    x0, z0 = tx * TILE_SIZE, tz * TILE_SIZE
    box = shapely.box(x0, z0, x0 + TILE_SIZE, z0 + TILE_SIZE)
    canvas = np.full((size, size), OUTSIDE, dtype=np.uint8)
    for i in ipr.in_box(box):
        fill(canvas, shapely.intersection(ipr.geoms[i], box), int(ipr.classes[i]), x0, z0, res)
    open_px = (canvas == OUTSIDE) | (canvas == UNKNOWN)
    if open_px.any():
        for i in osm.in_box(box):
            fill(canvas, shapely.intersection(osm.geoms[i], box), int(osm.classes[i]), x0, z0, res, open_px)
    return canvas
