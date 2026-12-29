"""Fetching and reading the 03_buildings inputs. Readers return EPSG:5514 frames with snake_case columns."""

from __future__ import annotations

import io
import unicodedata
import zipfile
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
import shapely

from .. import osm
from ..context import Context
from ..fetch.common import ensure
from ..fetch.sheets import sheets_for_bbox
from ..fetch.sources import (
    IPR_FLOORS,
    RUIAN_CODE_LISTS,
    ipr_3d,
    ruian_code_list,
    ruian_vfr,
)
from ..geom import polygonal


def fold(s: object) -> str:
    """Lower-case ASCII folding ('Základová deska' -> 'zakladova deska'); '' for missing."""
    if s is None or (isinstance(s, float) and np.isnan(s)):
        return ""
    t = unicodedata.normalize("NFKD", str(s))
    return "".join(c for c in t if not unicodedata.combining(c)).strip().lower()


def _member(zip_path: Path, suffix: str) -> str:
    with zipfile.ZipFile(zip_path) as z:
        names = [n for n in z.namelist() if n.lower().endswith(suffix)]
    if len(names) != 1:
        raise RuntimeError(f"{zip_path.name}: expected one *{suffix}, found {names}")
    return f"/vsizip/{zip_path.as_posix()}/{names[0]}"


def _snake(df: pd.DataFrame) -> pd.DataFrame:
    return df.rename(columns={c: c.lower() for c in df.columns if c != "geometry"})


# --- fetch ---------------------------------------------------------------------------------------
def ipr3d_sheets(bbox: tuple[float, float, float, float], near: shapely.Geometry | None = None):
    """The sheets of the bbox that hold 3D data; with `near`, only those that touch it (the corners of the
    rectangle round the city hold none of its houses: 0.5 GB of 2.3 with ring 1)."""
    sheets = [s for s in sheets_for_bbox(bbox) if s.ipr3d_item]
    return sheets if near is None else [s for s in sheets if shapely.intersects(near, shapely.box(*s.bbox))]


def fetch(
    ctx: Context, bbox: tuple[float, float, float, float], near: shapely.Geometry | None = None
) -> dict[str, object]:
    return {
        "ipr_3d": [
            ensure(ctx, "ipr_3d", ipr_3d(s.name, s.ipr3d_item, s.ipr3d_bytes))
            for s in ipr3d_sheets(bbox, near)
        ],
        "ipr_floors": ensure(ctx, "ipr_floors", IPR_FLOORS),
        "ruian_vfr": ensure(ctx, "ruian_vfr", ruian_vfr()),
        "ruian_cis": {n: ensure(ctx, "ruian_cis", ruian_code_list(n)) for n in RUIAN_CODE_LISTS},
        "osm": osm.fetch(ctx),
    }


# --- IPR 3D faces --------------------------------------------------------------------------------
FACE_KIND = {"stena": "wall", "strecha": "roof", "zakladova deska": "base", "detail": "detail"}


def read_ipr3d_faces(paths: list[Path], bbox) -> gpd.GeoDataFrame:
    """All faces in bbox from every sheet; duplicate faces across sheets dropped."""
    frames = []
    for p in paths:
        df = pyogrio.read_dataframe(_member(p, ".shp"), bbox=bbox, columns=["TYP", "ID_BUD"])
        frames.append(_snake(df))
    faces = pd.concat(frames, ignore_index=True)
    faces["kind"] = faces["typ"].map(lambda v: FACE_KIND.get(fold(v), "other"))
    faces["id_bud"] = faces["id_bud"].astype(str).str.strip()
    wkb = shapely.to_wkb(faces.geometry.to_numpy(), output_dimension=3)
    faces = faces.loc[~pd.Series(wkb).duplicated(keep="first").to_numpy()]
    faces = gpd.GeoDataFrame(faces[["id_bud", "kind", "geometry"]], geometry="geometry", crs="EPSG:5514")
    return single(faces)


def single(faces: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """One polygon a row. A few faces of the sheets have several pieces, and one of those is enough for a
    GeoPackage to hand back every face of its layer as a multi-polygon."""
    if (shapely.get_type_id(faces.geometry.to_numpy()) == shapely.GeometryType.POLYGON).all():
        return faces.reset_index(drop=True)
    return faces.explode(index_parts=False).reset_index(drop=True)


# --- IPR floors (Podlažnosti) --------------------------------------------------------------------
FLOOR_FIELDS = {  # Shapefile names are truncated to 10 characters
    "POCET_PODL": "floors",
    "PODLAZ_CEL": "floors_total",
    "USTUP_STRE": "setback_floors",
    "STRECHA": "roof_code",  # 1 pitched, 3 flat, 4 atypical, 5 dome
    "NOVA_BUDOV": "new_building",
    "VE_SVAHU": "on_slope",
}


def read_floors(path: Path, bbox) -> gpd.GeoDataFrame:
    df = pyogrio.read_dataframe(_member(path, ".shp"), bbox=bbox, columns=list(FLOOR_FIELDS))
    df = df.rename(columns=FLOOR_FIELDS)
    keep = [c for c in FLOOR_FIELDS.values() if c in df]
    out = gpd.GeoDataFrame(df[keep], geometry=polygonal(df.geometry.to_numpy()), crs="EPSG:5514")
    return out[~out.geometry.is_empty].reset_index(drop=True)


# --- RÚIAN stavební objekty (VFR via GDAL's GML driver) -------------------------------------------
SO_FIELDS = (
    "Kod",
    "MomcKod",
    "TypStavebnihoObjektuKod",
    "ZpusobVyuzitiKod",
    "Dokonceni",
    "DruhKonstrukceKod",
    "PocetBytu",
    "PocetPodlazi",
    "PodlahovaPlocha",
    "ZastavenaPlocha",
    "ObestavenyProstor",
    "ZpusobVytapeniKod",
    "VybaveniVytahemKod",
    "IsknBudovaId",
)


def read_ruian_so(path: Path, bbox) -> gpd.GeoDataFrame:
    """Stavební objekty with polygon (OriginalniHranice) and definition point, clipped to bbox."""
    src = _member(path, ".xml")
    cols = ", ".join(SO_FIELDS)
    poly = pyogrio.read_dataframe(src, sql=f"SELECT {cols}, OriginalniHranice FROM StavebniObjekty")
    pts = pyogrio.read_dataframe(src, sql="SELECT Kod, DefinicniBod FROM StavebniObjekty")
    poly, pts = _snake(poly), _snake(pts)
    pt = dict(zip(pts["kod"].astype("int64"), pts.geometry.to_numpy(), strict=True))
    poly["kod"] = poly["kod"].astype("int64")
    poly["point"] = poly["kod"].map(pt)
    geom = polygonal(poly.geometry.to_numpy())
    missing = np.array([g.is_empty for g in geom])
    rep = np.where(missing, poly["point"].to_numpy(), shapely.point_on_surface(geom))
    poly["point"] = poly["point"].where(poly["point"].notna(), pd.Series(rep, index=poly.index))
    so = gpd.GeoDataFrame(poly.drop(columns=["geometry"]), geometry=geom, crs="EPSG:5514")
    e0, n0, e1, n1 = bbox
    pts_arr = np.asarray(so["point"].to_numpy(), dtype=object)
    x, y = shapely.get_x(pts_arr), shapely.get_y(pts_arr)  # NaN for SO without any geometry
    inside = (x >= e0) & (x <= e1) & (y >= n0) & (y <= n1)
    so = so.loc[inside].copy()
    so["has_polygon"] = ~so.geometry.is_empty
    return so.sort_values("kod").reset_index(drop=True)


def read_code_list(path: Path) -> pd.DataFrame:
    """ČÚZK code list (CSV in zip, cp1250, ';'): kod, nazev, plati_od, plati_do."""
    with zipfile.ZipFile(path) as z:
        name = [n for n in z.namelist() if n.lower().endswith(".csv")][0]
        raw = z.read(name)
    df = pd.read_csv(io.BytesIO(raw), sep=";", encoding="cp1250", dtype=str)
    df.columns = [fold(c).replace(" ", "_") for c in df.columns]
    return df


# --- OSM buildings ---------------------------------------------------------------------------------
OSM_TAGS = (
    "name",
    "building",
    "building_levels",
    "building_min_level",
    "roof_shape",
    "roof_levels",
    "height",
    "min_height",
    "wikidata",
    "start_date",
    "heritage",
    "architect",
    "ref_ruian_building",
)


def read_osm_buildings(path: Path, bbox) -> gpd.GeoDataFrame:
    """OSM building polygons in the EPSG:5514 bbox (shared OSM config, see osm.py)."""
    df = osm.read(path, "multipolygons", bbox, where="building IS NOT NULL")
    keep = ["osm_id", *[c for c in OSM_TAGS if c in df.columns]]
    out = gpd.GeoDataFrame(df[keep], geometry=polygonal(df.geometry.to_numpy()), crs="EPSG:5514")
    return out[~out.geometry.is_empty].sort_values("osm_id").reset_index(drop=True)
