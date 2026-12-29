"""All trees of an area put together (stage 07_landuse): the surveys, the surface model, their kinds."""

from __future__ import annotations

from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
import shapely

from . import osm, tree_kinds, tree_special, trees
from .context import Context
from .crs import gdf_to_5514
from .landuse import CLASS_ID

TREECONF = Path(__file__).with_name("osmconf_trees.ini")
BRIDGE_RAIL_W = 8.0  # m: rail bridge deck width (OSM rarely tags it)


def bridge_decks(ctx: Context) -> np.ndarray:
    """Polygons of road and rail bridge decks from 06_roads (lines buffered by half their width)."""
    g = ctx.paths.build("06_roads") / "roads.gpkg"
    ways = pyogrio.read_dataframe(g, layer="ways", columns=["bridge", "width_m"])
    ways = ways[ways["bridge"].fillna(False).astype(bool)]
    rail = pyogrio.read_dataframe(g, layer="rail", columns=["bridge"])
    rail = rail[rail["bridge"].fillna(False).astype(bool)]
    road_w = pd.to_numeric(ways["width_m"], errors="coerce").fillna(6.0).to_numpy()
    w = np.concatenate([road_w, np.full(len(rail), BRIDGE_RAIL_W)])
    lines = np.concatenate([ways.geometry.to_numpy(), rail.geometry.to_numpy()])
    return shapely.buffer(lines, w / 2.0, cap_style="flat") if len(lines) else np.empty(0, dtype=object)


def surveyed(osm_path: Path, ipr_path: Path, clip) -> pd.DataFrame:
    """Trees that IPR or OSM has as points or rows."""
    bbox = clip.bounds
    pts = osm.read(osm_path, "points", bbox, where="natural = 'tree'", conf=TREECONF)
    pts = pts[shapely.within(pts.geometry.to_numpy(), clip)]
    rows = osm.read(osm_path, "lines", bbox, where="natural = 'tree_row'", conf=TREECONF)
    rows = rows[shapely.intersects(rows.geometry.to_numpy(), clip)]
    rows = rows.assign(geometry=shapely.intersection(rows.geometry.to_numpy(), clip))
    ipr = gpd.read_file(ipr_path)
    if len(ipr):
        ipr = gdf_to_5514(ipr.set_crs("EPSG:4326", allow_override=True))
        ipr = ipr.assign(geometry=shapely.centroid(ipr.geometry.to_numpy()))
        ipr = ipr[shapely.within(ipr.geometry.to_numpy(), clip)]
    return trees.merge_ipr(trees.from_ipr(ipr), trees.from_osm(pts, rows))


def wood_leaf(osm_path: Path, clip, df: pd.DataFrame) -> np.ndarray:
    """Leaf type of each tree: its own, or that of the mapped wood it stands in."""
    where = "natural = 'wood' OR landuse = 'forest'"
    w = osm.read(osm_path, "multipolygons", clip.bounds, where=where, conf=TREECONF)
    w = w[w["leaf_type"].isin(list(trees.KIND))]
    leaf = df["leaf"].to_numpy(dtype=object).copy()
    if len(w):
        pts = shapely.points(df["x"].to_numpy(), df["y"].to_numpy())
        hit = shapely.STRtree(w.geometry.to_numpy()).query(pts, predicate="within")
        theirs = np.full(len(df), None, dtype=object)
        theirs[hit[0]] = w["leaf_type"].to_numpy(dtype=object)[hit[1]]
        leaf = np.where(pd.isna(leaf), theirs, leaf)
    return leaf


def collect(ctx: Context, osm_path: Path, ipr_path: Path, ground: gpd.GeoDataFrame, clip) -> tuple:
    """(layer `trees`, counts). `ground`: IPR's ground polygons with class_id, EPSG:5514."""
    mapped = surveyed(osm_path, ipr_path, clip)
    houses = pyogrio.read_dataframe(
        ctx.paths.build("03_buildings") / "buildings.gpkg", layer="buildings", columns=[]
    ).geometry.to_numpy()
    # bridge decks count as obstacles too: trees on islands and banks stood through Charles and
    # Hlávka Bridge (decks: road and rail bridge lines buffered by half their width)
    solid = np.concatenate([houses, bridge_decks(ctx)])
    water = ground.geometry.to_numpy()[ground["class_id"].to_numpy() == CLASS_ID["water"]]
    df, counts = trees.measure(ctx, clip, mapped, solid, water)
    place, cls = trees.place_of(df, ground, water)
    # lorries, buses and trains the plane caught are no trees, nor are the roofs over platforms
    high = df["height_m"].to_numpy()
    vehicle = (df["source"].to_numpy() == "surface") & (
        (np.isin(cls, trees.VEHICLE_CLASSES) & (high < trees.VEHICLE_M))
        | (np.isin(cls, trees.ROOF_CLASSES) & (high < trees.ROOF_M))
    )
    df, place = df[~vehicle].reset_index(drop=True), place[~vehicle]
    counts["vehicles_left_out"] = int(vehicle.sum())
    df = df.assign(leaf=wood_leaf(osm_path, clip, df), place=place)
    df, named = tree_special.give(df, tree_special.named(ctx), place)
    mixes = tree_special.mixes(df["x"].to_numpy(), df["y"].to_numpy())
    df = trees.name_kinds(df, place, [m[1:] for m in mixes])
    counts["in_parks_with_a_mix"] = {name: int(at.sum()) for name, at, _ in mixes}
    df, walls = trees.clear_buildings(df, solid)
    names = np.array(tree_kinds.KINDS)[df["kind"].to_numpy(dtype=int)]
    counts |= (
        walls
        | named
        | {
            "by_source": df["source"].value_counts().sort_index().to_dict(),
            "by_place": df["place"].value_counts().to_dict(),
            "by_kind": pd.Series(names).value_counts().to_dict(),
            "kind_known": int(df["kind_known"].sum()),
            "height_m_p5_p50_p95": np.percentile(df["height_m"], [5, 50, 95]).round(1).tolist(),
            "crown_m_p5_p50_p95": np.percentile(df["crown_m"], [5, 50, 95]).round(1).tolist(),
        }
    )
    return trees.to_frame(df), counts
