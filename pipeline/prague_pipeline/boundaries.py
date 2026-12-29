"""Shared access to 01_boundaries outputs (area polygon, ZSJ/MČ layers) for later stages."""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import shapely
from shapely.geometry import Point, box

from .areas import Area
from .context import Context
from .crs import wgs84_to_5514
from .io import read_layer

STAGE = "01_boundaries"
GPKG = "boundaries.gpkg"


def _to_5514():
    return wgs84_to_5514()  # the project's S-JTSK datum shift (crs.py)


def wgs84_bbox_to_5514(bbox: tuple[float, float, float, float]):
    """WGS84 bbox -> polygon in EPSG:5514 (densified, since Krovak is rotated against lon/lat)."""
    t = _to_5514()
    poly = shapely.segmentize(box(*bbox), 0.001)
    return shapely.transform(poly, lambda xy: np.column_stack(t.transform(xy[:, 0], xy[:, 1])))


def layer(ctx: Context, name: str) -> gpd.GeoDataFrame:
    return read_layer(ctx.paths.build(STAGE) / GPKG, name)


def area_polygon(ctx: Context):
    return layer(ctx, "area").geometry.iloc[0]


def area_bbox(ctx: Context, margin: float = 0.0) -> tuple[float, float, float, float]:
    """Area bounds in EPSG:5514; before 01 is built, falls back to the configured WGS84 bbox."""
    if (ctx.paths.build(STAGE) / GPKG).exists():
        e0, n0, e1, n1 = area_polygon(ctx).bounds
    else:
        e0, n0, e1, n1 = wgs84_bbox_to_5514(ctx.area.bbox).bounds
    return (e0 - margin, n0 - margin, e1 + margin, n1 + margin)


def select_zsj(zsj: gpd.GeoDataFrame, momc: gpd.GeoDataFrame, area: Area) -> np.ndarray:
    """Boolean mask of the ZSJ in `area` (whole ZSJ only; rules in the Area docstring).

    `zsj` needs columns kod, momc_kod (majority MČ), ku_kod; `momc` needs kod, nazev.
    """
    if not area.districts and not area.corridor and not area.cadastres:
        return np.ones(len(zsj), dtype=bool)
    names = dict(zip(momc["nazev"], momc["kod"], strict=True))
    missing = [n for n in (*area.districts, *area.corridor) if n != "*" and n not in names]
    if missing:
        raise RuntimeError(f"area {area.name}: unknown MČ name(s) {missing}")
    core = zsj["momc_kod"].isin([names[n] for n in area.districts]).to_numpy()
    rep = shapely.point_on_surface(zsj.geometry.to_numpy())
    in_box = shapely.within(rep, wgs84_bbox_to_5514(area.bbox))
    if "*" in area.corridor:
        corridor = in_box
    else:
        corridor = zsj["momc_kod"].isin([names[n] for n in area.corridor]).to_numpy() & in_box
    mask = core | corridor
    if area.cadastres:
        gone = set(area.cadastres) - set(zsj["ku_kod"])
        if gone:
            raise RuntimeError(f"area {area.name}: unknown cadastre(s) {sorted(gone)}")
        mask |= zsj["ku_kod"].isin(area.cadastres).to_numpy()
    if not mask.any():  # bbox inside one large ZSJ: take the ZSJ under the bbox centre
        lon, lat = (area.bbox[0] + area.bbox[2]) / 2, (area.bbox[1] + area.bbox[3]) / 2
        centre = Point(_to_5514().transform(lon, lat))
        mask = shapely.contains(zsj.geometry.to_numpy(), centre)
    return mask
