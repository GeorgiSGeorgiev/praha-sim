"""07_landuse: IPR current land use (complete coverage) + OSM land use (names, finer detail).

`landuse` is IPR "Současný stav využití území": every square metre has a class. Polygons with a
`forma` (bridge, tunnel, underground level...) are overlays, so the ground layer is `overlay` IS NULL.
`osm_landuse` keeps OSM parks, water, pitches, pedestrian squares... with names. Classes: landuse.py.
"""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
import shapely

from .. import osm, trees
from ..boundaries import area_bbox, area_polygon
from ..context import Context, StageReport
from ..crs import gdf_to_5514
from ..fetch.arcgis import paged_transport
from ..fetch.common import ensure
from ..fetch.sources import ipr_landuse, ipr_trees
from ..geom import polygonal
from ..io import read_json, write_layer
from ..landuse import CLASS_ID, OSM_WHERE, ipr_class, osm_classes

STAGE = "07_landuse"
DEPENDS = ["01_boundaries", "03_buildings", "06_roads"]
BRIDGE_RAIL_W = 8.0  # m: rail bridge deck width (OSM rarely tags it)
GPKG = "landuse.gpkg"
CLIP_BUFFER = 100.0
ACCESS = {
    1: "public",
    2: "public_restricted",
    3: "closed",
    4: "purpose",
    5: "unknown",
    6: "private",
    99: "unknown",
}


def fetch(ctx: Context) -> dict:
    query, meta = ipr_landuse(area_bbox(ctx, CLIP_BUFFER))
    return {
        "ipr": ensure(ctx, "ipr_landuse", query, transport=paged_transport),
        "ipr_meta": ensure(ctx, "ipr_landuse", meta),
        "osm": osm.fetch(ctx),
        "ipr_trees": ensure(
            ctx, "ipr_trees", ipr_trees(area_bbox(ctx, CLIP_BUFFER)), transport=paged_transport
        ),
    }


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


def _clip(gdf: gpd.GeoDataFrame, poly) -> gpd.GeoDataFrame:
    geoms = gdf.geometry.to_numpy()
    hit = shapely.intersects(geoms, poly)
    gdf = gdf[hit].copy()
    inside = shapely.within(geoms[hit], poly)
    clipped = np.where(inside, geoms[hit], shapely.intersection(geoms[hit], poly))
    gdf["geometry"] = polygonal(clipped)
    return gdf[~gdf.geometry.is_empty]


def code_names(meta: dict) -> dict[str, str]:
    for f in meta.get("fields", []):
        if f["name"] == "kod" and f.get("domain"):
            return {c["code"]: c["name"] for c in f["domain"]["codedValues"]}
    return {}


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    got = fetch(ctx)
    poly = area_polygon(ctx)
    clip = poly.buffer(CLIP_BUFFER)

    raw = gdf_to_5514(pyogrio.read_dataframe(got["ipr"]).set_crs("EPSG:4326", allow_override=True))
    names = code_names(read_json(got["ipr_meta"]))
    code = raw["kod"].where(raw["kod"].notna(), raw["zastupna_funkce"]).astype("string")
    ipr = gpd.GeoDataFrame(
        {
            "ipr_id": raw["objectid"].astype("int64"),
            "kind": [ipr_class(c) for c in code],
            "ipr_code": code,
            "ipr_name": code.map(lambda c: names.get(c, "") if isinstance(c, str) else ""),
            "access": raw["verej_pristup"].map(
                lambda v: ACCESS.get(int(v), "unknown") if v == v else "unknown"
            ),
            "overlay": raw["forma"].astype("string"),
        },
        geometry=raw.geometry,
        crs="EPSG:5514",
    )
    ipr = _clip(ipr, clip)
    ipr["class_id"] = ipr["kind"].map(CLASS_ID).astype(int)
    ipr["ground"] = ipr["overlay"].isna()
    ipr["area_m2"] = ipr.geometry.area.round(1)
    ipr = ipr.sort_values("ipr_id").reset_index(drop=True)

    o = osm.read(got["osm"], "multipolygons", area_bbox(ctx, CLIP_BUFFER), where=OSM_WHERE)
    cls, tag = osm_classes(o)
    o = o[cls != ""].assign(kind=cls[cls != ""], tag=tag[cls != ""])
    o = gpd.GeoDataFrame(
        o[["osm_id", "kind", "tag", "name", "wikidata", "access"]],
        geometry=polygonal(o.geometry.to_numpy()),
        crs="EPSG:5514",
    )
    o = _clip(o[~o.geometry.is_empty], clip)
    o["class_id"] = o["kind"].map(CLASS_ID).astype(int)
    o["area_m2"] = o.geometry.area.round(1)
    o = o.sort_values("osm_id").reset_index(drop=True)

    bbox = area_bbox(ctx, CLIP_BUFFER)
    pts = osm.read(got["osm"], "points", bbox, where="natural = 'tree'")
    pts = pts[shapely.within(pts.geometry.to_numpy(), clip)]
    rows = osm.read(got["osm"], "lines", bbox, where="natural = 'tree_row'")
    rows = rows[shapely.intersects(rows.geometry.to_numpy(), clip)]
    rows = rows.assign(geometry=shapely.intersection(rows.geometry.to_numpy(), clip))
    ipr_pts = gpd.read_file(got["ipr_trees"]) if got.get("ipr_trees") else gpd.GeoDataFrame()
    if len(ipr_pts):
        ipr_pts = gdf_to_5514(ipr_pts.set_crs("EPSG:4326", allow_override=True))
        ipr_pts = ipr_pts.assign(geometry=shapely.centroid(ipr_pts.geometry.to_numpy()))
        ipr_pts = ipr_pts[shapely.within(ipr_pts.geometry.to_numpy(), clip)]
    mapped = trees.merge_ipr(trees.from_ipr(ipr_pts), trees.from_osm(pts, rows))
    ground_ipr = ipr[ipr["ground"] & ipr["class_id"].isin(trees.WOOD_CLASSES)]
    taken = mapped[["x", "y"]].to_numpy() if len(mapped) else np.empty((0, 2))
    fill = trees.wood_fill(shapely.get_parts(ground_ipr.geometry.to_numpy()), taken)
    # parks mapped as leisure=park in OSM only: IPR's park class also covers paved squares (Old Town
    # Square got a grove), while OSM parks are the green ones, including district parks the tree
    # inventory misses (Mahlerovy sady by the TV tower)
    parks = shapely.get_parts(o.loc[o["tag"] == "leisure=park"].geometry.to_numpy())
    graves = shapely.get_parts(o.loc[o["tag"].isin(["landuse=cemetery"])].geometry.to_numpy())
    parks = np.concatenate([parks, graves[shapely.area(graves) >= trees.CEMETERY_MIN_HA * 1e4]])
    taken_all = np.vstack([taken, fill[["x", "y"]].to_numpy()]) if len(fill) else taken
    pfill = trees.park_fill(parks, taken_all)
    named = o[(o["class_id"] == trees.PARK_CLASS) & o["name"].notna()]
    hits = shapely.STRtree(named.geometry.to_numpy()).query(
        shapely.points(pfill[["x", "y"]].to_numpy()) if len(pfill) else np.empty(0, dtype=object),
        predicate="within",
    )
    park_fill_named = named["name"].iloc[hits[1]].value_counts().head(15).to_dict() if len(pfill) else {}
    fill = pd.concat([fill, pfill], ignore_index=True) if len(pfill) else fill
    fp = pyogrio.read_dataframe(
        ctx.paths.build("03_buildings") / "buildings.gpkg", layer="buildings", columns=[]
    ).geometry.to_numpy()
    # bridge decks count as obstacles too: trees on islands and banks stood through Charles and
    # Hlávka Bridge (decks: road and rail bridge lines buffered by half their width)
    decks = bridge_decks(ctx)
    cleared, clear_counts = trees.clear_buildings(
        pd.concat([mapped, fill], ignore_index=True), np.concatenate([fp, decks])
    )
    tr = trees.to_frame(cleared)

    rep = StageReport()
    rep.outputs[f"{GPKG}:trees"] = write_layer(tr, out / GPKG, "trees")
    rep.outputs[f"{GPKG}:landuse"] = write_layer(ipr, out / GPKG, "landuse")
    rep.outputs[f"{GPKG}:osm_landuse"] = write_layer(o, out / GPKG, "osm_landuse")
    ground = ipr[ipr["ground"]]
    covered = shapely.area(shapely.intersection(shapely.union_all(ground.geometry.to_numpy()), poly))
    by_class = ground.assign(km2=ground.geometry.area / 1e6).groupby("kind")["km2"].sum().sort_values()
    rep.counts = {
        "trees_clear_of_buildings": clear_counts,
        "park_fill_named_parks": park_fill_named,
        "ipr_polygons": len(ipr),
        "ipr_overlay_polygons": int((~ipr["ground"]).sum()),
        "ipr_unknown_class": int((ipr["kind"] == "unknown").sum()),
        "ipr_ground_coverage_of_area": round(float(covered / poly.area), 4),
        "ipr_km2_top_classes": {k: round(float(v), 2) for k, v in by_class.iloc[::-1].head(10).items()},
        "osm_polygons": len(o),
        "osm_by_class": o["kind"].value_counts().sort_index().to_dict(),
        "osm_named": int(o["name"].notna().sum()),
        "trees_by_source": tr["source"].value_counts().sort_index().to_dict(),
        "trees_estimated_height_share": round(float(tr["estimate"].mean()), 3) if len(tr) else 0.0,
    }
    return rep
