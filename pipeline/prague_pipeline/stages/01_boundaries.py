"""01_boundaries: municipal districts (MČ), cadastral areas (KÚ), ZSJ and the area polygon.

Source: ČÚZK RÚIAN Shapefile for obec Praha (EPSG:5514). The area polygon is a union of whole
ZSJ (rules in areas.Area), so census ZSJ totals stay exact inside every area. ZSJ nest in KÚ, not in
MČ, so the ZSJ x MČ overlap table is written instead of assuming nesting.
"""

from __future__ import annotations

import zipfile
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
import shapely

from ..boundaries import GPKG, select_zsj
from ..context import Context, StageReport
from ..fetch.common import ensure
from ..fetch.sources import RUIAN_SHP
from ..geom import overlap_table, polygonal
from ..io import write_csv, write_layer

STAGE = "01_boundaries"
DEPENDS: list[str] = []
LAYERS = {"momc": "MOMC_P", "ku": "KATUZE_P", "zsj": "ZSJ_P", "sop": "SOP_P"}
STRADDLE_SHARE = 0.01  # a ZSJ "straddles" when >= 1 % of its area lies in a second MČ


def fetch(ctx: Context) -> Path:
    return ensure(ctx, "ruian_shp", RUIAN_SHP)


def _read_shp(zip_path: Path, stem: str, encoding: str | None = None) -> gpd.GeoDataFrame:
    with zipfile.ZipFile(zip_path) as z:
        members = [n for n in z.namelist() if n.replace("\\", "/").split("/")[-1].upper() == f"{stem}.SHP"]
    if len(members) != 1:
        raise RuntimeError(f"{zip_path.name}: expected one {stem}.shp, found {members}")
    kw = {"encoding": encoding} if encoding else {}
    gdf = pyogrio.read_dataframe(f"/vsizip/{zip_path.as_posix()}/{members[0]}", **kw)
    gdf = gdf.rename(columns={c: c.lower() for c in gdf.columns if c != gdf.geometry.name})
    return gdf.set_crs("EPSG:5514", allow_override=True)


def _code(values: pd.Series, width: int) -> pd.Series:
    return values.astype("int64").astype(str).str.zfill(width)


def read_ruian_shp(zip_path: Path) -> dict[str, gpd.GeoDataFrame]:
    layers = {k: _read_shp(zip_path, v) for k, v in LAYERS.items()}
    if "Praha 1" not in set(layers["momc"].get("nazev", [])):  # no .cpg: the DBF is cp1250
        layers = {k: _read_shp(zip_path, v, "cp1250") for k, v in LAYERS.items()}
    out: dict[str, gpd.GeoDataFrame] = {}
    for k, g in layers.items():
        g = g.copy()
        g["kod"] = _code(g["kod"], 6 if k != "sop" else 4)
        cols = ["kod"] + [c for c in ("nazev",) if c in g.columns]
        if k == "zsj":
            g["ku_kod"] = _code(g["katuze_kod"], 6)
            cols.append("ku_kod")
        g = gpd.GeoDataFrame(g[cols], geometry=polygonal(g.geometry.to_numpy()), crs="EPSG:5514")
        out[k] = g.sort_values("kod", kind="stable").reset_index(drop=True)
    return out


def zsj_momc_overlaps(zsj: gpd.GeoDataFrame, momc: gpd.GeoDataFrame) -> pd.DataFrame:
    li, rj, area = overlap_table(zsj.geometry.to_numpy(), momc.geometry.to_numpy())
    t = pd.DataFrame(
        {"zsj": zsj["kod"].to_numpy()[li], "momc": momc["kod"].to_numpy()[rj], "overlap_m2": area.round(1)}
    )
    t["share"] = (t["overlap_m2"] / zsj.geometry.area.to_numpy()[li]).round(5)
    t = t[(t["overlap_m2"] >= 1.0) & (t["share"] >= 1e-4)]
    return t.sort_values(["zsj", "share", "momc"], ascending=[True, False, True]).reset_index(drop=True)


def attach_majority_momc(zsj: gpd.GeoDataFrame, table: pd.DataFrame) -> gpd.GeoDataFrame:
    best = table.drop_duplicates("zsj")  # sorted by share descending within each ZSJ
    n = table[table["share"] >= STRADDLE_SHARE].groupby("zsj").size()
    zsj = zsj.copy()
    zsj["momc_kod"] = zsj["kod"].map(best.set_index("zsj")["momc"])
    zsj["momc_share"] = zsj["kod"].map(best.set_index("zsj")["share"])
    zsj["n_momc"] = zsj["kod"].map(n).fillna(1).astype("int64")
    return zsj


def _share_inside(geoms: np.ndarray, poly) -> np.ndarray:
    return shapely.area(shapely.intersection(geoms, poly)) / shapely.area(geoms)


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    layers = read_ruian_shp(fetch(ctx))
    momc, ku, zsj, sop = layers["momc"], layers["ku"], layers["zsj"], layers["sop"]
    table = zsj_momc_overlaps(zsj, momc)
    zsj = attach_majority_momc(zsj, table)
    if zsj["momc_kod"].isna().any():
        ctx.warn(f"{int(zsj['momc_kod'].isna().sum())} ZSJ overlap no MČ")

    zsj["in_area"] = select_zsj(zsj, momc, ctx.area)
    area_poly = polygonal(np.array([shapely.union_all(zsj.geometry[zsj["in_area"]].to_numpy())]))[0]
    momc_share = _share_inside(momc.geometry.to_numpy(), area_poly)
    momc["in_area"] = momc_share > 1e-3
    momc["complete"] = momc_share >= 0.999
    ku["in_area"] = _share_inside(ku.geometry.to_numpy(), area_poly) > 1e-3
    area = gpd.GeoDataFrame(
        {"name": [ctx.area.name], "n_zsj": [int(zsj["in_area"].sum())]}, geometry=[area_poly], crs="EPSG:5514"
    )

    gpkg = out / GPKG
    rep = StageReport()
    for name, g in (("momc", momc), ("ku", ku), ("zsj", zsj), ("sop", sop), ("area", area)):
        rep.outputs[f"{GPKG}:{name}"] = write_layer(g, gpkg, name)
    rep.outputs["zsj_momc.csv"] = write_csv(table, out / "zsj_momc.csv")

    straddle = zsj["n_momc"] > 1
    rep.counts = {
        "momc": len(momc),
        "ku": len(ku),
        "zsj": len(zsj),
        "sop": len(sop),
        "area_zsj": int(zsj["in_area"].sum()),
        "area_km2": round(area_poly.area / 1e6, 3),
        "area_bounds_5514": [round(v) for v in area_poly.bounds],
        "momc_complete": sorted(momc.loc[momc["complete"], "nazev"].tolist()),
        "momc_partial": sorted(momc.loc[momc["in_area"] & ~momc["complete"], "nazev"].tolist()),
        "straddling_zsj_city": int(straddle.sum()),
        "straddling_zsj_area": int((straddle & zsj["in_area"]).sum()),
    }
    return rep
