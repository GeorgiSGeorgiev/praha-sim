"""16_plots: the technical map (DTM) and the cadastral plots of the area, in scene metres.

Reading them takes minutes and depends on nothing but the area, so the rules of 17_gardens can be tried again
without it. No owners: the cadastral file has none.
"""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from ..boundaries import area_bbox, area_polygon
from ..context import Context, StageReport
from ..gardens import sources
from ..io import write_layer
from ..pack.frame import to_scene

STAGE = "16_plots"
DEPENDS = ["01_boundaries"]


def fetch(ctx: Context) -> list:
    return sources.fetch(ctx)


def run(ctx: Context) -> StageReport:
    rep = StageReport()
    files = fetch(ctx)
    area = to_scene(np.array([area_polygon(ctx)], dtype=object))[0]
    shapely.prepare(area)
    path = ctx.out(STAGE) / "plots.gpkg"

    def put(name: str, d: pd.DataFrame, geoms: np.ndarray, keep: np.ndarray) -> None:
        out = gpd.GeoDataFrame(d[keep].reset_index(drop=True), geometry=geoms[keep])
        rep.outputs[f"plots.gpkg:{name}"] = write_layer(out, path, name)
        rep.counts[name] = int(keep.sum())
        ctx.log.info("plots: %d %s", keep.sum(), name)

    for name in ("lines", "areas"):
        d = sources.read_dtm(files, name)
        g = sources.scene(d.geometry)
        put(name, d[["kind", "sub"]], g, shapely.intersects(area, g) & ~shapely.is_empty(g))
    d = sources.read_plots(ctx, area_bbox(ctx))
    g = sources.scene(d.geometry)
    inside = ~shapely.is_empty(g)
    inside[inside] = shapely.within(shapely.point_on_surface(g[inside]), area)
    put("plots", d[["id", "land"]], g, inside)
    return rep
