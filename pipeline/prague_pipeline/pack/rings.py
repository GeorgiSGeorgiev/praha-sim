"""Vectorised polygon -> quantized ring tables, shared by the buildings and water sections."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import shapely

from .frame import quantize_h, quantize_xz


@dataclass
class RingTable:
    poly_rings: np.ndarray  # per polygon: ring count (exterior first, then holes)
    ring_verts: np.ndarray  # per ring: vertex count (open rings: no closing vertex)
    xz: np.ndarray  # (V, 2) uint16 lattice steps
    h: np.ndarray | None  # (V,) uint16 cm, only for 3D polygons


def polygons(geoms: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(Multi)Polygons -> single Polygons and the index of the geometry each came from."""
    parts, idx = shapely.get_parts(np.asarray(geoms, dtype=object), return_index=True)
    keep = (shapely.get_type_id(parts) == 3) & ~shapely.is_empty(parts)
    return parts[keep], idx[keep]


def ring_table(polys: np.ndarray, tx: int, tz: int, base: int | None = None) -> tuple[RingTable, np.ndarray]:
    """Quantize single Polygons. Consecutive duplicate vertices (after quantization) are removed,
    rings with < 3 vertices are dropped, and a polygon whose exterior is dropped is dropped whole.
    Returns the table and the indices (into `polys`) of the polygons kept, in order."""
    polys = np.asarray(polys, dtype=object)
    rings, ring_poly = shapely.get_rings(polys, return_index=True)
    three_d = base is not None
    coords, vidx = shapely.get_coordinates(rings, include_z=three_d, return_index=True)
    q = quantize_xz(coords[:, :2], tx, tz)
    if not len(vidx):
        empty = np.empty(0, np.uint16)
        table = RingTable(empty, empty, np.empty((0, 2), np.uint16), empty if three_d else None)
        return table, np.empty(0, int)
    last = np.r_[vidx[1:] != vidx[:-1], True]  # closing vertex of each ring
    dup = np.r_[False, (vidx[1:] == vidx[:-1]) & np.all(q[1:] == q[:-1], axis=1)]
    keep_v = ~last & ~dup
    # a ring whose last kept vertex equals its first one (closing duplicate after rounding)
    q, vidx, z = q[keep_v], vidx[keep_v], coords[keep_v, 2] if three_d else None
    n_rings = len(rings)
    if len(vidx):
        end = np.r_[vidx[1:] != vidx[:-1], True]
        start = np.r_[True, vidx[1:] != vidx[:-1]]
        same = np.all(q[end] == q[start], axis=1)
        drop_end = np.zeros(len(vidx), dtype=bool)
        drop_end[np.flatnonzero(end)[same]] = True
        q, vidx = q[~drop_end], vidx[~drop_end]
        if three_d:
            z = z[~drop_end]
    counts = np.bincount(vidx, minlength=n_rings)
    first_of_poly = np.r_[True, ring_poly[1:] != ring_poly[:-1]]
    ext_ok = np.zeros(len(polys), dtype=bool)
    ext_ok[ring_poly[first_of_poly]] = counts[first_of_poly] >= 3
    ring_ok = (counts >= 3) & ext_ok[ring_poly]
    keep_vert = ring_ok[vidx]
    kept_polys = np.flatnonzero(ext_ok)
    table = RingTable(
        poly_rings=np.bincount(ring_poly[ring_ok], minlength=len(polys))[kept_polys].astype(np.uint16),
        ring_verts=counts[ring_ok].astype(np.uint16),
        xz=q[keep_vert],
        h=quantize_h(z[keep_vert], base) if three_d else None,
    )
    return table, kept_polys
