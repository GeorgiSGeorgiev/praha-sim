"""Technical objects and sites from OpenStreetMap: tanks, chimneys, plants, depots, industrial land."""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd

from .. import osm
from ..boundaries import area_bbox
from ..context import Context
from ..geom import polygonal

CONF = osm.OSMCONF.with_name("osmconf_use.ini")
MARGIN_M = 100.0
OBJECT = {
    "storage_tank": "tank", "gasometer": "tank", "digester": "tank", "reservoir_covered": "tank",
    "silo": "silo", "chimney": "chimney", "stack": "chimney", "water_tower": "tower",
    "cooling_tower": "tower", "transformer_tower": "tower", "communications_tower": "tower",
    "pumping_station": "structure", "ventilation_shaft": "structure", "substation": "substation",
}  # fmt: skip
PLANT = {
    "man_made": {"wastewater_plant", "water_works", "works", "pumping_station"},
    "power": {"plant", "substation"},
    "industrial": {"depot", "concrete_plant", "factory", "power", "water_works", "port", "scrap_yard"},
}
WORKS_LAND = {"industrial", "railway", "port", "depot", "landfill"}


def _col(df: pd.DataFrame, c: str) -> pd.Series:
    return df[c].astype("string").fillna("") if c in df else pd.Series("", index=df.index, dtype="string")


def object_kind(df: pd.DataFrame) -> np.ndarray:
    """What technical object an OSM feature is itself ('' none): a substation's yard is a site, not one."""
    out = np.full(len(df), "", dtype=object)
    for c in ("man_made", "building", "power"):
        k = _col(df, c).map(OBJECT).fillna("").to_numpy(dtype=object)
        if c == "power":  # (only a substation that is a building)
            k = np.where((_col(df, "building") != "").to_numpy(), k, "")
        out = np.where(out == "", k, out)
    return out


def site_kind(df: pd.DataFrame) -> np.ndarray:
    out = np.where(_col(df, "landuse").isin(WORKS_LAND), "works", "").astype(object)
    for c, vals in PLANT.items():
        out[_col(df, c).isin(vals).to_numpy()] = "plant"
    return out


def read(ctx: Context) -> gpd.GeoDataFrame:
    """Objects and sites in one frame: osm_id, name, role (object, site), kind, geometry (EPSG:5514)."""
    path = osm.fetch(ctx)
    box = area_bbox(ctx, MARGIN_M)
    where = "man_made IS NOT NULL OR power IS NOT NULL"
    a = osm.read(path, "multipolygons", box, conf=CONF)
    p = osm.read(path, "points", box, where=where, conf=CONF)
    a["geometry"] = polygonal(a.geometry.to_numpy())
    a = a[~a.geometry.is_empty]
    parts = []
    for df, area in ((a, True), (p, False)):
        kind = object_kind(df) if area else _col(df, "man_made").map(OBJECT).fillna("").to_numpy(dtype=object)
        parts.append(df.assign(role="object", kind=kind)[kind != ""])
        if area:
            site = site_kind(df)
            parts.append(df.assign(role="site", kind=site)[site != ""])
    out = pd.concat(parts, ignore_index=True)
    cols = ["osm_id", "name", "role", "kind", "geometry"]
    return gpd.GeoDataFrame(out[cols], crs="EPSG:5514").sort_values(["role", "osm_id"]).reset_index(drop=True)
