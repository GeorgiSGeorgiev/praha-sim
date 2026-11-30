"""08_pois: OSM points of interest by category, de-duplicated, with stable ids and their building.

Sources: OSM nodes and tagged polygons (representative point). Categories and merge rules: pois.py.
Curated landmarks, services and companies (M3) will reference these by `poi_id` / `osm_id`.
"""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from .. import osm
from ..boundaries import area_bbox, area_polygon
from ..buildings.merge import spatial_keys
from ..context import Context, StageReport
from ..ids import stable_ids
from ..io import read_layer, write_layer
from ..pois import CATEGORY_ID, WHERE, classify, dedupe

FACADE_SNAP_M = 6.0
STAGE = "08_pois"
DEPENDS = ["01_boundaries", "03_buildings"]
GPKG = "pois.gpkg"
KEEP = ["name", "wikidata", "operator", "access"]


def fetch(ctx: Context):
    return osm.fetch(ctx)


def collect(points: gpd.GeoDataFrame, polys: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """Classify nodes and polygons into one frame of candidate POIs (EPSG:5514 points)."""
    frames = []
    for df, kind in ((points, "point"), (polys, "polygon")):
        cat, sub = classify(df)
        hit = cat != ""
        d = df[hit]
        g = d.geometry.to_numpy()
        frames.append(
            pd.DataFrame(
                {
                    "osm_id": d["osm_id"].to_numpy(),
                    "category": cat[hit],
                    "subtype": sub[hit],
                    **{c: (d[c].to_numpy() if c in d else None) for c in KEEP},
                    "source_geom": kind,
                    "area_m2": shapely.area(g).round(1) if kind == "polygon" else np.nan,
                    "poly": g if kind == "polygon" else None,
                    "geometry": shapely.point_on_surface(g) if kind == "polygon" else g,
                }
            )
        )
    c = pd.concat(frames, ignore_index=True)
    return gpd.GeoDataFrame(c, geometry="geometry", crs="EPSG:5514")


def merge_duplicates(c: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    rep = dedupe(
        c.geometry.to_numpy(),
        c["poly"].to_numpy(),
        c["category"].to_numpy(),
        c["name"].to_numpy(),
        c["osm_id"].to_numpy(),
    )
    c = c.assign(rep=rep)
    merged = c.groupby("rep")["osm_id"].agg(lambda s: ";".join(sorted(s)))
    first_name = c[c["name"].notna()].groupby("rep")["name"].first()
    first_wd = c[c["wikidata"].notna()].groupby("rep")["wikidata"].first()
    keep = c.loc[sorted(set(rep))].copy()
    keep["merged_osm_ids"] = keep.index.map(merged)
    keep["name"] = keep["name"].where(keep["name"].notna(), keep.index.map(first_name))
    keep["wikidata"] = keep["wikidata"].where(keep["wikidata"].notna(), keep.index.map(first_wd))
    return keep.drop(columns=["poly", "rep"])


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    path = fetch(ctx)
    bbox = area_bbox(ctx, 100.0)
    poly = area_polygon(ctx)
    pts = osm.read(path, "points", bbox, where=WHERE)
    pls = osm.read(path, "multipolygons", bbox, where=WHERE)
    cand = collect(pts, pls)
    cand = cand[shapely.within(cand.geometry.to_numpy(), poly)].reset_index(drop=True)
    pois = merge_duplicates(cand)
    pois["category_id"] = pois["category"].map(CATEGORY_ID).astype(int)
    pois["poi_id"] = stable_ids(pois["osm_id"])
    b = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings", columns=["building_id"])
    b = b.rename(columns={"building_id": "kod"})
    pois = pois.reset_index(drop=True)
    pois["building_id"] = pd.array(spatial_keys(pois.geometry.to_numpy(), b), dtype="Int64")
    # shop and entrance nodes are often mapped on or just outside the facade line: give a place
    # without a building the nearest one within FACADE_SNAP_M (not stops, which stand in the street)
    loose = pois["building_id"].isna().to_numpy() & (pois["category"] != "pt_stop").to_numpy()
    snapped = 0
    if loose.any() and len(b):
        tree = shapely.STRtree(b.geometry.to_numpy())
        pi, bi = tree.query_nearest(
            pois.geometry.to_numpy()[loose], max_distance=FACADE_SNAP_M, all_matches=False
        )
        rows = np.flatnonzero(loose)[pi]
        pois.loc[rows, "building_id"] = b["kod"].to_numpy()[bi]
        snapped = len(rows)
    cols = [
        "poi_id",
        "category_id",
        "category",
        "subtype",
        "name",
        "osm_id",
        "merged_osm_ids",
        "wikidata",
        "operator",
        "access",
        "source_geom",
        "area_m2",
        "building_id",
        "geometry",
    ]
    pois = gpd.GeoDataFrame(pois[cols], geometry="geometry", crs="EPSG:5514").sort_values("poi_id")
    pois = pois.reset_index(drop=True)

    rep = StageReport()
    rep.outputs[f"{GPKG}:pois"] = write_layer(pois, out / GPKG, "pois")
    rep.counts = {
        "candidates": len(cand),
        "pois": len(pois),
        "merged_away": len(cand) - len(pois),
        "by_category": pois["category"].value_counts().sort_index().to_dict(),
        "named_share": round(float(pois["name"].notna().mean()), 3) if len(pois) else 0.0,
        "snapped_to_facade": snapped,
        "in_building_share": round(float(pois["building_id"].notna().mean()), 3) if len(pois) else 0.0,
        "from_polygons": int((pois["source_geom"] == "polygon").sum()),
    }
    return rep
