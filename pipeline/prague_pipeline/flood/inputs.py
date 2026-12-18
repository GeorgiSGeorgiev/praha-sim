"""Inputs of 12_flood: the fetched IPR layers, the Vltava centreline and its water polygons."""

from __future__ import annotations

from pathlib import Path

import geopandas as gpd
import numpy as np
import pyogrio
import shapely

from .. import osm
from ..boundaries import area_bbox
from ..context import Context
from ..crs import gdf_to_5514
from ..io import read_layer
from ..pack.water import WATER_CLASS

RIVER_NAME = "Vltava"
CHANNEL_MIN_M2 = 10_000.0  # the river's water polygon, not a pond beside it
CHANNEL_NEAR_M = 40.0
DEM_INSET_M = 30.0


def read_ipr(path: Path) -> gpd.GeoDataFrame:
    """A fetched IPR GeoJSON (WGS84) in EPSG:5514 with the project's datum shift (crs.py)."""
    df = pyogrio.read_dataframe(path)
    if not len(df):
        return gpd.GeoDataFrame(df, geometry="geometry", crs="EPSG:5514")
    return gdf_to_5514(df.set_crs("EPSG:4326", allow_override=True))


def zone_geometry(path: Path):
    """One (multi)polygon of a flood-zone layer, valid, EPSG:5514 (None when the layer is empty)."""
    df = read_ipr(path)
    if not len(df):
        return None
    return shapely.union_all(shapely.make_valid(df.geometry.to_numpy()))


def _longest(geom) -> shapely.LineString | None:
    parts = [p for p in shapely.get_parts(geom) if p.geom_type == "LineString" and p.length > 0]
    return max(parts, key=lambda p: p.length) if parts else None


def centreline(ctx: Context, osm_path: Path, dem_bounds: tuple[float, float, float, float]):
    """The Vltava's OSM `waterway=river` lines merged, cut to the terrain, the longest piece, oriented
    downstream (towards the north: the river flows south to north through the pilot area). Returns
    (line or None, info)."""
    rivers = osm.read(osm_path, "lines", area_bbox(ctx, 1500.0), where="waterway = 'river'")
    named = rivers[rivers["name"] == RIVER_NAME]
    info = {"river_ways": len(rivers), "named_ways": len(named)}
    use = named if len(named) else rivers
    if not len(use):
        return None, info
    merged = shapely.line_merge(shapely.union_all(use.geometry.to_numpy()))
    info["merged_pieces"] = len(shapely.get_parts(merged))
    w, s, e, n = dem_bounds
    cut = shapely.intersection(
        merged, shapely.box(w + DEM_INSET_M, s + DEM_INSET_M, e - DEM_INSET_M, n - DEM_INSET_M)
    )
    line = _longest(cut)
    if line is None:
        return None, info
    xy = np.array(line.coords)
    if xy[-1, 1] < xy[0, 1]:
        line = shapely.LineString(xy[::-1])
    info["pieces_in_dem"] = len(shapely.get_parts(cut))
    info["length_m"] = round(line.length)
    return line, info


def channel_polygons(ctx: Context, line) -> np.ndarray:
    """Water polygons (EPSG:5514) of the river: IPR land use + OSM water, merged, big and near the line."""
    gpkg = ctx.paths.build("07_landuse") / "landuse.gpkg"
    ipr = read_layer(gpkg, "landuse")
    osm_l = read_layer(gpkg, "osm_landuse")
    geoms = np.concatenate(
        [
            ipr.geometry.to_numpy()[
                (ipr["class_id"] == WATER_CLASS).to_numpy() & ipr["ground"].to_numpy(dtype=bool)
            ],
            osm_l.geometry.to_numpy()[(osm_l["class_id"] == WATER_CLASS).to_numpy()],
        ]
    )
    if not len(geoms):
        return np.empty(0, dtype=object)
    merged = shapely.union_all(shapely.make_valid(geoms))
    parts = shapely.get_parts(merged)
    parts = parts[shapely.area(parts) >= CHANNEL_MIN_M2]
    return parts[shapely.dwithin(parts, line, CHANNEL_NEAR_M)]
