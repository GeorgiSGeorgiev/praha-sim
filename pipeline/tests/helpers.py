"""Shared helpers for synthetic test geometry (EPSG:5514 near Prague)."""

from __future__ import annotations

from pyproj import Transformer
from shapely.geometry import box

_T = Transformer.from_crs("EPSG:4326", "EPSG:5514", always_xy=True)


def krovak(lon: float, lat: float) -> tuple[float, float]:
    return _T.transform(lon, lat)


def square(e: float, n: float, size: float):
    return box(e, n, e + size, n + size)
