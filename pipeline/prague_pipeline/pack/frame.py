"""EPSG:5514 -> runtime scene frame, tile assignment and lattice quantization.

Scene coordinates: x = east, z = -north (metres, LOCAL_PROJ), y = elevation in metres Bpv.
Geometries returned by `to_scene` carry (x, z) as their planar coordinates (and the elevation as
their third coordinate), so orientation flips: a ring that is counter-clockwise in (east, north)
is clockwise in (x, z). Consumers must not rely on ring orientation.

Quantization: a tile (tx, tz) owns x in [1000 tx, 1000 (tx + 1)) and z likewise. Positions are u16
steps of 1/32 m from the tile's box origin (1000 tx - 500, 1000 tz - 500), so the box spans 2000 m
(64,000 steps) and every tile shares one global lattice. Heights are u16 centimetres above the
tile's integer-metre base elevation.
"""

from __future__ import annotations

from functools import lru_cache

import numpy as np
import shapely
from pyproj import Transformer

from ..areas import LOCAL_PROJ, TILE_SIZE
from ..crs import s5514_to_wgs84, wgs84_to_5514

QSCALE = 32  # steps per metre
QMARGIN = 500.0  # metres of box margin around the tile square
QMAX = 65535


@lru_cache(maxsize=2)
def _tm(inverse: bool) -> Transformer:
    """WGS84 <-> LOCAL_PROJ: a plain projection (the frame is on the WGS84 datum)."""
    src, dst = (LOCAL_PROJ, "EPSG:4326") if inverse else ("EPSG:4326", LOCAL_PROJ)
    return Transformer.from_crs(src, dst, always_xy=True)


def krovak_to_scene(e: np.ndarray, n: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """EPSG:5514 -> scene, through WGS84 with the project's S-JTSK datum shift (crs.py)."""
    lon, lat = s5514_to_wgs84().transform(np.asarray(e, dtype=float), np.asarray(n, dtype=float))
    x, north = _tm(False).transform(lon, lat)
    return np.asarray(x), -np.asarray(north)


def scene_to_krovak(x: np.ndarray, z: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    lon, lat = _tm(True).transform(np.asarray(x, dtype=float), -np.asarray(z, dtype=float))
    e, n = wgs84_to_5514().transform(lon, lat)
    return np.asarray(e), np.asarray(n)


def to_scene(geoms: np.ndarray, three_d: bool = False) -> np.ndarray:
    """Transform EPSG:5514 geometries to the scene frame (keeps Z as elevation when three_d)."""

    def f(c: np.ndarray) -> np.ndarray:
        x, z = krovak_to_scene(c[:, 0], c[:, 1])
        out = c.copy()
        out[:, 0], out[:, 1] = x, z
        return out

    return shapely.transform(np.asarray(geoms, dtype=object), f, include_z=three_d)


def tile_of(x: np.ndarray, z: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    return (
        np.floor(np.asarray(x) / TILE_SIZE).astype(int),
        np.floor(np.asarray(z) / TILE_SIZE).astype(int),
    )


def box_origin(tx: int, tz: int) -> tuple[float, float]:
    return tx * TILE_SIZE - QMARGIN, tz * TILE_SIZE - QMARGIN


def quantize_xz(xz: np.ndarray, tx: int, tz: int) -> np.ndarray:
    """(n, 2) scene x, z -> (n, 2) uint16 lattice steps inside the tile box (raises if outside)."""
    ox, oz = box_origin(tx, tz)
    q = np.rint((np.asarray(xz, dtype=float) - (ox, oz)) * QSCALE)
    if len(q) and (q.min() < 0 or q.max() > QMAX):
        raise ValueError(f"tile {tx},{tz}: geometry extends beyond the {QMARGIN:.0f} m quantization margin")
    return q.astype(np.uint16)


def dequantize_xz(q: np.ndarray, tx: int, tz: int) -> np.ndarray:
    ox, oz = box_origin(tx, tz)
    return np.asarray(q, dtype=float) / QSCALE + (ox, oz)


def quantize_h(y: np.ndarray, base: int) -> np.ndarray:
    """Elevations (m) -> uint16 centimetres above the integer base elevation (raises if out of range)."""
    q = np.rint((np.asarray(y, dtype=float) - base) * 100)
    if len(q) and (np.isnan(q).any() or q.min() < 0 or q.max() > QMAX):
        raise ValueError(f"heights out of range for base {base} m: {np.nanmin(y)}..{np.nanmax(y)}")
    return q.astype(np.uint16)


def base_elev(values: np.ndarray) -> int:
    """Integer-metre base for a tile: 1 m below the lowest elevation it stores."""
    return int(np.floor(np.nanmin(values))) - 1


def wgs84_to_scene(lon: float, lat: float) -> tuple[float, float]:
    """A WGS84 point in the scene frame. The frame is WGS84-local and EPSG:5514 data comes in with
    the project's datum shift (crs.py), so this is the same as going through EPSG:5514."""
    x, north = _tm(False).transform(lon, lat)
    return float(x), float(-north)


def scene_to_wgs84(x: np.ndarray, z: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(lon, lat) of scene points."""
    lon, lat = _tm(True).transform(np.asarray(x, dtype=float), -np.asarray(z, dtype=float))
    return np.asarray(lon), np.asarray(lat)
