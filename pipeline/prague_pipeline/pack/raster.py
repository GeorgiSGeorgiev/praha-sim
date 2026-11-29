"""Polygon rasterisation on pixel centres (scanline, even-odd), numpy only.

Pixel (r, c) of a tile raster covers scene x in [x0 + c·res, x0 + (c+1)·res) and z likewise; it
gets a polygon's value when its centre lies inside the polygon (even-odd over all rings, so holes
work). Rows run along +z, i.e. row 0 is the northern edge of the tile.
"""

from __future__ import annotations

import numpy as np
import shapely


def _ring_arrays(geom) -> list[np.ndarray]:
    rings = []
    for poly in shapely.get_parts(geom):
        if poly.is_empty or poly.geom_type != "Polygon":
            continue
        rings.append(np.asarray(poly.exterior.coords)[:, :2])
        rings.extend(np.asarray(r.coords)[:, :2] for r in poly.interiors)
    return rings


def fill(
    canvas: np.ndarray,
    geom,
    value: int,
    x0: float,
    z0: float,
    res: float,
    only: np.ndarray | None = None,
) -> int:
    """Paint `value` into `canvas` (H, W) where pixel centres fall inside `geom`.

    `only`: optional boolean mask (H, W); pixels outside it are left untouched. Returns the number
    of pixels painted.
    """
    h, w = canvas.shape
    rings = _ring_arrays(geom)
    if not rings:
        return 0
    a = np.concatenate([r[:-1] for r in rings if len(r) > 1])
    b = np.concatenate([r[1:] for r in rings if len(r) > 1])
    ax, az = (a[:, 0] - x0) / res - 0.5, (a[:, 1] - z0) / res - 0.5
    bx, bz = (b[:, 0] - x0) / res - 0.5, (b[:, 1] - z0) / res - 0.5
    keep = az != bz
    ax, az, bx, bz = ax[keep], az[keep], bx[keep], bz[keep]
    lo, hi = np.minimum(az, bz), np.maximum(az, bz)
    rlo = np.clip(np.ceil(lo), 0, h).astype(np.int64)
    rhi = np.clip(np.ceil(hi), 0, h).astype(np.int64)  # exclusive: rows r with lo <= r < hi
    cnt = rhi - rlo
    sel = cnt > 0
    if not sel.any():
        return 0
    ax, az, bx, bz, rlo, cnt = ax[sel], az[sel], bx[sel], bz[sel], rlo[sel], cnt[sel]
    edge = np.repeat(np.arange(len(cnt)), cnt)
    start = np.repeat(np.cumsum(cnt) - cnt, cnt)
    rows = rlo[edge] + (np.arange(len(edge)) - start)
    xs = ax[edge] + (rows - az[edge]) * (bx[edge] - ax[edge]) / (bz[edge] - az[edge])
    order = np.lexsort((xs, rows))
    rows, xs = rows[order], xs[order]
    # Rows that are entirely inside the tile range get an even number of crossings; rows clipped
    # by the canvas never appear (crossings are only generated for rows inside it).
    if len(rows) % 2:
        raise ValueError("odd number of scanline crossings (unclosed ring?)")
    r = rows[0::2]
    if not np.array_equal(r, rows[1::2]):
        raise ValueError("scanline crossings do not pair up per row")
    c0 = np.clip(np.ceil(xs[0::2]), 0, w).astype(np.int64)
    c1 = np.clip(np.ceil(xs[1::2]), 0, w).astype(np.int64)
    span = c1 > c0
    r, c0, c1 = r[span], c0[span], c1[span]
    if not len(r):
        return 0
    rmin, rmax = int(r.min()), int(r.max())
    diff = np.zeros((rmax - rmin + 1, w + 1), dtype=np.int32)
    np.add.at(diff, (r - rmin, c0), 1)
    np.add.at(diff, (r - rmin, c1), -1)
    mask = np.cumsum(diff, axis=1)[:, :w] > 0
    if only is not None:
        mask &= only[rmin : rmax + 1]
    canvas[rmin : rmax + 1][mask] = value
    return int(mask.sum())
