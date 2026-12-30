"""The strips of path ground beside a drawn path (user 2026-12-29: jagged edges, a brown strip beside them).

IPR maps a park path as a polygon, the drawn one is OSM's line with its width. The two lie up to a few
metres apart, so a strip of the polygon showed along one side. Narrow path ground close to a drawn path
becomes what lies next to it; squares, wide places and paths that only IPR has stay.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..landuse import CLASS_ID
from .lines import KIND_ROAD

PATH = CLASS_ID["path"]
GREEN = [CLASS_ID[c] for c in ("park", "forest", "trees", "grass", "garden", "cemetery", "orchard_vineyard")]
GREEN += [CLASS_ID[c] for c in ("wetland", "meadow", "wood_floor", "farmland")]
NARROW_PX = 3  # a place that holds a square of 7 pixels (7 m) is no strip
BESIDE_M = 5.0  # a strip reaches at most this far from the drawn edge
INNER_M = 0.7  # the ground right under the drawn path keeps its class
PATH_CLASSES = range(10, 16)  # pedestrian street, footway, cycleway, path, steps, track (pack/lines.py)


def ribbons(lines: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    """(ground beside each drawn path with the path itself, the path's own ground); scene polygons."""
    at = (lines["kind"] == KIND_ROAD) & lines["cls"].isin(PATH_CLASSES) & ~lines["bridge"].astype(bool)
    geom = lines.loc[at, "geometry"].to_numpy()
    half = lines.loc[at, "width_m"].to_numpy(dtype=float) / 2
    return (
        shapely.buffer(geom, half + BESIDE_M, quad_segs=2, cap_style="flat"),
        shapely.buffer(geom, np.maximum(half - INNER_M, 0.2), quad_segs=2, cap_style="flat"),
    )


def _spread(m: np.ndarray, k: int, value: bool) -> np.ndarray:
    """`value` grows by k pixels in the square sense; beyond the raster is not `value`."""
    m = m if value else ~m
    for axis in (0, 1):
        n = m.shape[axis]
        c = np.concatenate([np.zeros_like(m.take([0], axis), int), m.cumsum(axis=axis, dtype=int)], axis=axis)
        i = np.arange(n)
        m = c.take(np.minimum(i + k + 1, n), axis) > c.take(np.maximum(i - k, 0), axis)
    return m if value else ~m


def clean(canvas: np.ndarray, beside: np.ndarray, under: np.ndarray) -> int:
    """Strips of path ground in `beside`, not in `under`, take the nearest green ground; how many pixels."""
    path = canvas == PATH
    core = _spread(path, NARROW_PX, False)
    wide = _spread(core, NARROW_PX + 1, True)
    left = path & ~wide & beside & ~under
    done = 0
    green = np.isin(canvas, GREEN)
    for _ in range(int(BESIDE_M) + 2):
        for dr, dc in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            r, c = np.nonzero(left)
            if not len(r):
                return done
            q, s = r + dr, c + dc
            ok = (q >= 0) & (q < canvas.shape[0]) & (s >= 0) & (s < canvas.shape[1])
            r, c, q, s = r[ok], c[ok], q[ok], s[ok]
            g = green[q, s]
            canvas[r[g], c[g]] = canvas[q[g], s[g]]
            left[r[g], c[g]] = False
            green[r[g], c[g]] = True
            done += int(g.sum())
    return done
