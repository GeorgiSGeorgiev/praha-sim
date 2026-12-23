"""14_pack glue for the wall gates and entrances products (pack/wall_gates.py, pack/entrances.py)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from .. import osm
from ..boundaries import area_bbox
from ..context import Context
from ..io import read_layer
from . import entrances as en
from . import peds_spots as ps
from . import wall_gates as wg
from .frame import krovak_to_scene
from .terrain_tiles import sample_dem

SHOP_CATEGORIES = {"shop", "shop_food", "food_drink", "bank", "pharmacy"}
SHOP_NEAR_M = 8.0
FOOT_WAYS = {"footway", "pedestrian", "path", "steps", "cycleway", "track", "bridleway"}
BUFFER_M = 300.0


def walls(
    wl: pd.DataFrame, foot: np.ndarray, ways: pd.DataFrame, dem, rail: pd.DataFrame | None = None
) -> tuple[pd.DataFrame, dict, dict]:
    """Walls cut at buildings and gated at ways and rail lines: (walls, wallGates.json content, counters)."""
    wl, c1 = wg.cut_buildings(wl, foot)
    wl, gates, c2 = wg.cut_gates(wl, ways, dem, rail)
    doc = {"version": 1, "fields": wg.FIELDS, "gates": gates}
    return wl, doc, {**c1, **c2}


def entrances(
    ctx: Context, foot: np.ndarray, ways: pd.DataFrame, dem, openings: np.ndarray | None = None
) -> tuple[dict, dict]:
    """entrances.json content and counters; doors in a passage opening (`openings`,
    pack/passages.openings) are dropped: the wall they would stand on is open there."""
    outlines = en.Outlines(foot)
    pts = osm.read(osm.fetch(ctx), "points", area_bbox(ctx, BUFFER_M), "entrance IS NOT NULL")
    tag = [str(v) for v in pts["entrance"]]
    osm_xz = np.zeros((0, 2))
    shop_near = np.zeros(len(pts), dtype=bool)
    if len(pts):
        c = shapely.get_coordinates(pts.geometry.to_numpy())
        sx, sz = krovak_to_scene(c[:, 0], c[:, 1])
        osm_xz = np.column_stack([sx, sz])
        pois = read_layer(ctx.paths.build("08_pois") / "pois.gpkg", "pois", columns=["category"])
        pois = pois[pois["category"].isin(SHOP_CATEGORIES)]
        if len(pois):
            pc = shapely.get_coordinates(pois.geometry.to_numpy())
            px, pz = krovak_to_scene(pc[:, 0], pc[:, 1])
            tree = shapely.STRtree(shapely.points(np.column_stack([px, pz])))
            hit, _ = tree.query(shapely.points(osm_xz), predicate="dwithin", distance=SHOP_NEAR_M)
            shop_near[np.unique(hit)] = True
    width = pts["width"].tolist() if "width" in pts else [None] * len(pts)

    hw = ways["highway"].to_numpy()
    ok = (
        np.isin(hw, list(FOOT_WAYS) + ["service"])
        & ~ways["bridge"].fillna(False).astype(bool).to_numpy()
        & ~ways["tunnel"].fillna(False).astype(bool).to_numpy()
        & ~ways["passage"].fillna(False).astype(bool).to_numpy()  # it ends in the arch, not at a door
    )
    sel = ways[ok]
    geoms = sel["geometry"].to_numpy()
    ends = en.way_ends(geoms)
    # `way_ends` lists the first ends, then the last ends, over the LineString parts
    parts, src = shapely.get_parts(geoms, return_index=True)
    is_line = shapely.get_type_id(parts) == 1
    service = (
        np.tile(sel["highway"].to_numpy()[src[is_line]] == "service", 2) if len(sel) else np.zeros(0, bool)
    )

    spots = ps.collect(ctx)
    keep = np.isin(spots.kind, [ps.FOOD, ps.SHOP, ps.SCHOOL, ps.OFFICE, ps.CHURCH, ps.STOP])
    rows, counts = en.build(
        outlines,
        osm_xz,
        tag,
        width,
        shop_near,
        ends,
        service,
        spots.xz[keep],
        spots.kind[keep],
        lambda xz: sample_dem(dem, xz[:, 0], xz[:, 1]),
    )
    rows, counts["in_passage"] = en.outside(rows, openings)
    counts["entrances"] = len(rows)  # (by_kind and by_source count before the passages)
    doc = {"version": 1, "fields": ["x", "z", "y", "a", "w", "k"], "entrances": rows}
    return doc, counts
