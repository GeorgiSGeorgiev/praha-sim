"""No tree stands in the water that is drawn.

The trees are found on what IPR calls land, the drawn water is IPR's and OSM's together (water.bodies). Where
only OSM has water, trees stood in it. Trees that grow close together there are an islet or a bank OSM draws
too wide: that ground stays land. Single ones go: a trunk by the shore steps onto it, one farther out is left out.
"""

from __future__ import annotations

import numpy as np
import shapely

SHORE_M = 4.0  # a trunk this near the shore steps onto the land
STEP_M = 0.6  # that far from the water's edge
ISLE_TREES = 4  # this many trees whose crowns meet are an islet
ISLE_M2 = 60.0


def islets(wb: np.ndarray, land: np.ndarray, xz: np.ndarray, crown: np.ndarray) -> np.ndarray:
    """Ground inside the water that IPR has as land and where trees stand close: polygons to keep dry."""
    if not len(wb) or not len(xz):
        return np.empty(0, dtype=object)
    wet = np.unique(shapely.STRtree(wb).query(shapely.points(xz), predicate="within")[0])
    if not len(wet):
        return np.empty(0, dtype=object)
    crowns = shapely.buffer(shapely.points(xz[wet]), np.maximum(crown[wet] / 2, 2.0) + 0.5, quad_segs=3)
    groups = shapely.get_parts(shapely.union_all(crowns))
    of = shapely.STRtree(groups).query(shapely.points(xz[wet]), predicate="within")[1]
    n = np.bincount(of, minlength=len(groups))
    groups = groups[n >= ISLE_TREES]
    if not len(groups):
        return groups
    hit = np.unique(shapely.STRtree(land).query(groups, predicate="intersects")[1])
    dry = shapely.intersection(shapely.union_all(groups), shapely.union_all(land[hit]))
    parts = shapely.get_parts(shapely.buffer(shapely.buffer(dry, -1.0), 1.0))
    parts = parts[(shapely.get_type_id(parts) == 3) & (shapely.area(parts) >= ISLE_M2)]
    return shapely.simplify(parts, 0.4)


def with_islets(wb: np.ndarray, isles: np.ndarray, min_m2: float) -> np.ndarray:
    if not len(isles):
        return wb
    left = shapely.get_parts(shapely.make_valid(shapely.difference(wb, shapely.union_all(isles))))
    left = left[shapely.get_type_id(left) == 3]
    return left[shapely.area(left) >= min_m2]


def clear(arr: np.ndarray, wb: np.ndarray) -> tuple[np.ndarray, dict]:
    """`arr` (rows x, z, …) without trunks in the water; and the counts."""
    if not len(arr) or not len(wb):
        return arr, {"moved": 0, "left_out": 0}
    p = shapely.points(arr[:, 0], arr[:, 1])
    at, body = shapely.STRtree(wb).query(p, predicate="within")
    keep = np.ones(len(arr), bool)
    arr = arr.copy()
    moved = 0
    for i, b in zip(at, body, strict=True):
        edge = shapely.boundary(wb[b])
        d = shapely.distance(p[i], edge)
        if d > SHORE_M:
            keep[i] = False
            continue
        q = shapely.get_point(shapely.shortest_line(p[i], edge), 1)
        ux, uz = q.x - arr[i, 0], q.y - arr[i, 1]
        k = (d + STEP_M) / max(d, 1e-6) if d > 1e-3 else 1.0
        x, z = arr[i, 0] + ux * k, arr[i, 1] + uz * k
        if shapely.intersects_xy(wb[b], x, z):
            keep[i] = False
            continue
        arr[i, :2] = x, z
        moved += 1
    return arr[keep], {"moved": moved, "left_out": int((~keep).sum())}
