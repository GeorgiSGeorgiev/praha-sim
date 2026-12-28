"""Shared OpenStreetMap access (Geofabrik `praha` extract) through pyogrio's GDAL OSM driver.

Every stage that reads OSM uses `read()` with the committed osmconf.ini, so the tag columns are the
same everywhere. OSM-derived outputs are ODbL (LICENSES.md).
"""

from __future__ import annotations

from pathlib import Path

import geopandas as gpd
import numpy as np
import pyogrio

from .context import Context
from .crs import gdf_to_5514, s5514_to_wgs84
from .fetch.common import ensure
from .fetch.sources import osm as osm_remotes

OSMCONF = Path(__file__).with_name("osmconf.ini")
# the tags of benches, bins, lamps and stairs, which nobody else needs
STREETCONF = Path(__file__).with_name("osmconf_street.ini")


def fetch(ctx: Context) -> Path:
    return ensure(ctx, "osm", osm_remotes())


def wgs84_bbox(bbox_5514: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
    """EPSG:5514 bbox -> enclosing WGS84 bbox (corners transformed; fine for a read filter)."""
    t = s5514_to_wgs84()
    e0, n0, e1, n1 = bbox_5514
    lon, lat = t.transform([e0, e0, e1, e1], [n0, n1, n0, n1])
    return (min(lon), min(lat), max(lon), max(lat))


def read(
    path: Path,
    layer: str,
    bbox_5514: tuple[float, float, float, float],
    where: str | None = None,
    to_5514: bool = True,
    conf: Path = OSMCONF,
) -> gpd.GeoDataFrame:
    """One OSM layer (points/lines/multipolygons) inside the bbox, with a stable `osm_id` string:
    'n<id>' for nodes, 'w<id>' for ways, 'r<id>' for relations."""
    pyogrio.set_gdal_config_options({"OSM_CONFIG_FILE": str(conf), "OGR_INTERLEAVED_READING": "YES"})
    df = pyogrio.read_dataframe(path, layer=layer, bbox=wgs84_bbox(bbox_5514), where=where)
    df = df.set_crs("EPSG:4326", allow_override=True)
    raw = df["osm_id"].astype(str)
    if layer == "multipolygons":
        way = df["osm_way_id"]
        df["osm_id"] = np.where(way.notna(), "w" + way.astype(str), "r" + raw)
    else:
        df["osm_id"] = ("n" if layer == "points" else "w") + raw
    df = df.drop(columns=[c for c in ("osm_way_id",) if c in df.columns])
    return gdf_to_5514(df) if to_5514 else df
