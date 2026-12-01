"""The one WGS84 <-> EPSG:5514 (S-JTSK / Krovak East North) transformation of the project.

PROJ offers several S-JTSK -> WGS 84 datum shifts for Prague that differ by up to ~10 m. The
project pins "S-JTSK to WGS 84 (5)" (PROJ's own first choice): with it, OSM buildings and roads
(WGS84) land on the IPR 3D buildings and the ČÚZK data (native EPSG:5514 files). Data that comes
as WGS84 must be converted here, never by a server or by `to_crs` choosing its own shift: the IPR
ArcGIS layers (land use, trees) are stored in Web Mercator, and asking the server for EPSG:5514
gave them ArcGIS's shift, ~11 m off the rest (the "shifted ground" of round 8; 14_pack
`ground_alignment` measures it). The scene frame (pack/frame.py) goes through WGS84 with this
shift too, and is true WGS84-local because LOCAL_PROJ carries +towgs84=0.
"""

from __future__ import annotations

from functools import lru_cache

import numpy as np
import shapely
from pyproj import Transformer
from pyproj.transformer import TransformerGroup

SJTSK_SHIFT = "S-JTSK to WGS 84 (5)"


@lru_cache(maxsize=2)
def _pick(src: str, dst: str) -> Transformer:
    for t in TransformerGroup(src, dst, always_xy=True).transformers:
        if SJTSK_SHIFT in t.description:
            return t
    raise RuntimeError(f"PROJ has no '{SJTSK_SHIFT}' operation for {src} -> {dst}")


def wgs84_to_5514() -> Transformer:
    """lon, lat -> east, north (EPSG:5514) with the project's datum shift."""
    return _pick("EPSG:4326", "EPSG:5514")


def s5514_to_wgs84() -> Transformer:
    """east, north (EPSG:5514) -> lon, lat with the project's datum shift."""
    return _pick("EPSG:5514", "EPSG:4326")


def geoms_to_5514(geoms) -> np.ndarray:
    """WGS84 geometries (lon, lat) to EPSG:5514."""
    t = wgs84_to_5514()

    def f(c: np.ndarray) -> np.ndarray:
        e, n = t.transform(c[:, 0], c[:, 1])
        return np.column_stack([e, n])

    return shapely.transform(np.asarray(geoms, dtype=object), f)


def gdf_to_5514(df):
    """A GeoDataFrame in WGS84 to EPSG:5514 (instead of `to_crs`, which lets PROJ pick the shift)."""
    import geopandas as gpd

    out = df.copy()
    out[df.geometry.name] = gpd.GeoSeries(geoms_to_5514(df.geometry.to_numpy()), index=df.index)
    return out.set_crs("EPSG:5514", allow_override=True)
