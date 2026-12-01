"""Alignment check between the ground raster (IPR land use) and the drawn lines (OSM roads, rail).

Both should sit in one frame: IPR polygons are native EPSG:5514, OSM lines come in as WGS84 and are
projected to EPSG:5514. A datum or transformation slip would show as a constant offset between the
two. For a few tiles, points along the road (rail) centrelines are tested against the raster's road
(railway) class at shifts of up to MAX_SHIFT_M; the shift with the most hits is reported for the stage
log (`ground_alignment`): [best dx, best dz, hit share at best, hit share at 0].
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..areas import TILE_SIZE
from .ground import LOD_RASTER, Layer, tile_raster

MAX_SHIFT_M = 12
STEP_M = 2.0
ROAD_CLASSES = (10, 13)  # road, parking (carriageways are often mapped as parking at the kerb)
RAIL_CLASSES = (9,)


def _points(geoms: np.ndarray, box) -> np.ndarray:
    g = geoms[shapely.intersects(geoms, box)]
    if not len(g):
        return np.empty((0, 2))
    g = shapely.intersection(g, box)
    g = shapely.segmentize(g, STEP_M)
    pts = shapely.get_coordinates(g)
    return pts


def offsets(
    tiles: list[tuple[int, int]], ipr: Layer, osm: Layer, lines: pd.DataFrame
) -> dict[str, list[float]]:
    """{kind: [dx, dz, best share, share at zero]} over `tiles` (LOD 0 rasters)."""
    size = LOD_RASTER[0]
    res = TILE_SIZE / size
    shifts = np.arange(-MAX_SHIFT_M, MAX_SHIFT_M + 1, 1.0)
    out: dict[str, list[float]] = {}
    kinds = {
        "road": (lines[(lines["kind"] == 0) & (lines["cls"] <= 7) & ~lines["bridge"]], ROAD_CLASSES),
        "rail": (lines[(lines["kind"] == 1) & (lines["cls"] == 1) & ~lines["bridge"]], RAIL_CLASSES),
    }
    hits = {k: np.zeros((len(shifts), len(shifts))) for k in kinds}
    total = dict.fromkeys(kinds, 0)
    for tx, tz in tiles:
        canvas = tile_raster(tx, tz, 0, ipr, osm)
        x0, z0 = tx * TILE_SIZE, tz * TILE_SIZE
        box = shapely.box(
            x0 + MAX_SHIFT_M, z0 + MAX_SHIFT_M, x0 + TILE_SIZE - MAX_SHIFT_M, z0 + TILE_SIZE - MAX_SHIFT_M
        )
        for k, (sub, classes) in kinds.items():
            pts = _points(sub["geometry"].to_numpy(), box)
            if not len(pts):
                continue
            mask = np.isin(canvas, classes)
            total[k] += len(pts)
            for a, dx in enumerate(shifts):
                c = ((pts[:, 0] + dx - x0) / res).astype(int).clip(0, size - 1)
                for b, dz in enumerate(shifts):
                    r = ((pts[:, 1] + dz - z0) / res).astype(int).clip(0, size - 1)
                    hits[k][a, b] += mask[r, c].sum()
    for k in kinds:
        if not total[k]:
            continue
        h = hits[k] / total[k]
        a, b = np.unravel_index(np.argmax(h), h.shape)
        zero = int(np.flatnonzero(shifts == 0)[0])
        out[k] = [
            float(shifts[a]),
            float(shifts[b]),
            round(float(h[a, b]), 3),
            round(float(h[zero, zero]), 3),
        ]
    return out
