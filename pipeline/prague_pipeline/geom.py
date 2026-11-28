"""Small vectorised geometry helpers (shapely 2)."""

from __future__ import annotations

import numpy as np
import shapely
from shapely.geometry import MultiPolygon


def polygonal(geoms: np.ndarray) -> np.ndarray:
    """make_valid, then keep only the (multi)polygon parts; empty where nothing polygonal is left."""
    valid = shapely.make_valid(np.asarray(geoms, dtype=object))
    out = np.empty(len(valid), dtype=object)
    for i, g in enumerate(valid):
        if g is None or g.is_empty:
            out[i] = MultiPolygon()
        elif g.geom_type in ("Polygon", "MultiPolygon"):
            out[i] = g
        else:
            parts = [p for p in shapely.get_parts(g) if p.geom_type in ("Polygon", "MultiPolygon")]
            out[i] = shapely.union_all(parts) if parts else MultiPolygon()
    return out


def overlap_table(left: np.ndarray, right: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """All (i, j) pairs of intersecting polygons with their intersection area (STRtree query)."""
    tree = shapely.STRtree(right)
    li, rj = tree.query(left, predicate="intersects")
    areas = shapely.area(shapely.intersection(left[li], right[rj]))
    keep = areas > 0
    return li[keep], rj[keep], areas[keep]
