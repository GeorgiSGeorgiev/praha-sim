"""Overgrown slopes: steep unbuilt ground that the land-use map counts to a building's plot.

IPR's map gives a whole plot the use of its building: the garden slope under the Castle ramp is "SLR,
restaurants" (the cafe on its edge) and got the colour of paving, in streaks where the hill is steep
(user 2026-12-23). A slope is no yard. Unbuilt ground of the built-up classes whose DEM climbs more than
STEEP over SPAN_M, in patches of PATCH_M2 and more, is painted as a garden; and because nobody mows
such a slope and the city's tree survey stops at private gardens, bushes and small trees are set on it
(an estimate, and flagged so), clear of houses, ways, walls and mapped trees.
"""

from __future__ import annotations

import numpy as np
import shapely

from .. import tree_kinds
from ..landuse import CLASS_ID
from ..terrain import Grid
from .grading_base import sample_dem

BUILT_UP = ("residential", "commercial", "civic", "education", "health", "industrial", "utility", "transport")
CELL_M = 5.0
SPAN_M = 12.0  # the slope is measured over this
STEEP = 0.27  # rise over run: about 15 degrees
PATCH_M2 = 220.0
HOUSE_M = 1.5
BUSH_GRID_M = 5.5
BUSH_SHARE = 0.55
BUSH_HOUSE_M = 3.0
BUSH_WAY_M = 1.5
BUSH_TREE_M = 3.5
BUSH_H_M = (2.2, 6.5)
BUSH = tree_kinds.ID["shrub"] | tree_kinds.ESTIMATED  # tree flags


def steep(dem: Grid, x: np.ndarray, z: np.ndarray) -> np.ndarray:
    d = SPAN_M / 2
    gx = (sample_dem(dem, x + d, z) - sample_dem(dem, x - d, z)) / SPAN_M
    gz = (sample_dem(dem, x, z + d) - sample_dem(dem, x, z - d)) / SPAN_M
    return np.hypot(gx, gz) > STEEP


def patches(geoms: np.ndarray, classes: np.ndarray, dem: Grid, footprints: np.ndarray) -> np.ndarray:
    """The overgrown slopes among the land-use polygons (scene frame)."""
    built = np.isin(classes, [CLASS_ID[c] for c in BUILT_UP])
    tree = shapely.STRtree(footprints)
    out = []
    for g in geoms[built & (shapely.area(geoms) >= PATCH_M2)]:
        x0, z0, x1, z1 = shapely.bounds(g)
        x, z = np.meshgrid(np.arange(x0, x1 + CELL_M, CELL_M), np.arange(z0, z1 + CELL_M, CELL_M))
        x, z = x.ravel(), z.ravel()
        hit = steep(dem, x, z)
        if hit.sum() * CELL_M**2 < PATCH_M2:
            continue
        spots = shapely.union_all(shapely.buffer(shapely.points(x[hit], z[hit]), CELL_M * 0.9))
        spots = shapely.buffer(shapely.buffer(spots, CELL_M), -CELL_M)  # small gaps closed
        inside = footprints[tree.query(g, predicate="intersects")]
        rest = shapely.intersection(spots, g)
        if len(inside):
            rest = shapely.difference(rest, shapely.buffer(shapely.union_all(inside), HOUSE_M))
        rest = shapely.buffer(shapely.buffer(rest, -2.0), 2.0)
        out += [p for p in shapely.get_parts(rest) if p.geom_type == "Polygon" and p.area >= PATCH_M2]
    return np.array(out, dtype=object)


def bushes(slopes: np.ndarray, footprints: np.ndarray, ways: np.ndarray, trees: np.ndarray) -> np.ndarray:
    """(n, 5) tree rows x, z, height, flags, crown on the slopes; the same ones on every build."""
    rows = []
    lo, hi = BUSH_H_M
    for p in slopes:
        x0, z0, x1, z1 = shapely.bounds(p)
        i, j = np.meshgrid(
            np.arange(np.floor(x0 / BUSH_GRID_M), x1 / BUSH_GRID_M),
            np.arange(np.floor(z0 / BUSH_GRID_M), z1 / BUSH_GRID_M),
        )
        i, j = i.ravel(), j.ravel()

        def noise(a: float, b: float, i=i, j=j) -> np.ndarray:
            return np.modf(np.abs(np.sin(i * a + j * b) * 43758.5453))[0]

        x = (i + 0.15 + 0.7 * noise(12.9898, 78.233)) * BUSH_GRID_M
        z = (j + 0.15 + 0.7 * noise(39.346, 11.135)) * BUSH_GRID_M
        ok = (noise(73.156, 52.235) < BUSH_SHARE) & shapely.contains_xy(p, x, z)
        h = lo + (hi - lo) * noise(26.651, 94.673) ** 2
        rows.append(np.column_stack([x, z, h, np.full(len(x), BUSH), 1.25 * h])[ok])
    if not rows:
        return np.empty((0, 5))
    out = np.concatenate(rows)
    pts = shapely.points(out[:, 0], out[:, 1])
    keep = np.ones(len(out), dtype=bool)
    for geoms, clear in ((footprints, BUSH_HOUSE_M), (ways, BUSH_WAY_M), (trees, BUSH_TREE_M)):
        if len(geoms):
            near, _ = shapely.STRtree(geoms).query(pts, predicate="dwithin", distance=clear)
            keep[near] = False
    return np.round(out[keep], 2)
