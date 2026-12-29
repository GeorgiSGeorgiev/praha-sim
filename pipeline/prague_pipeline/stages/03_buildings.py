"""03_buildings: IPR 3D geometry + RÚIAN SO attributes + IPR floors + OSM tags, one row per building.

Canonical unit: the IPR "Budovy 3D" building (ID_BUD, 2020 model). RÚIAN stavební objekty attach
to the building holding most of their polygon; SO without such a building (mostly built after 2020)
become buildings of their own with estimated heights (`estimate` = true). Roof faces are kept as a
separate layer for the M2 LOD2 roofs. Columns: docs/schemas.md ("Pipeline intermediates").
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..boundaries import area_bbox, area_polygon, layer
from ..buildings import inputs, ipr3d, merge, split
from ..buildings.roofs import ROOF_ID, ROOF_SHAPES
from ..context import Context, StageReport
from ..io import write_csv, write_layer
from ..terrain import load_dem

STAGE = "03_buildings"
DEPENDS = ["01_boundaries", "02_terrain"]
GPKG = "buildings.gpkg"
READ_MARGIN = 250.0  # read faces beyond the area so edge buildings are complete
OSM_ROOF = {
    "flat": "flat",
    "gabled": "gabled",
    "hipped": "hipped",
    "pyramidal": "pyramidal",
    "mansard": "mansard",
    "skillion": "shed",
    "dome": "dome",
    "onion": "dome",
}
IPR_ROOF = {3: "flat", 1: "gabled", 4: "complex", 5: "dome"}  # Podlažnosti `strecha` codes


def fetch(ctx: Context) -> dict:
    return inputs.fetch(ctx, area_bbox(ctx, READ_MARGIN), area_polygon(ctx).buffer(READ_MARGIN))


def _codes(paths: dict) -> pd.DataFrame:
    frames = []
    for name, p in sorted(paths.items()):
        df = inputs.read_code_list(p)
        df.insert(0, "list", name)
        frames.append(df)
    return pd.concat(frames, ignore_index=True)


def _residential_uses(codes: pd.DataFrame) -> set[int]:
    uses = codes[codes["list"] == "CE_ZPUSOB_VYUZITI_OBJEKTU"]
    hit = uses["nazev"].map(inputs.fold).str.contains("bytovy dum|rodinny dum|k bydleni", regex=True)
    return set(pd.to_numeric(uses.loc[hit, "kod"], errors="coerce").dropna().astype(int))


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    bbox = area_bbox(ctx, READ_MARGIN)
    got = fetch(ctx)

    faces = inputs.read_ipr3d_faces(got["ipr_3d"], bbox)
    faces, split_done = split.apply(faces)  # wings held as one body (data/curated/building_splits.yaml)
    bld, roof_faces = ipr3d.assemble(faces)
    bld["source"] = "ipr3d"
    n_ipr = len(bld)

    so = inputs.read_ruian_so(got["ruian_vfr"], bbox)
    m = merge.match_so(so, bld)
    new = np.flatnonzero((m["b"].to_numpy() < 0) & so["has_polygon"].to_numpy())
    newb = so.iloc[new][["geometry"]].copy()
    newb["id_bud"], newb["source"], newb["footprint_from"] = None, "ruian", "ruian"
    bld = pd.concat([bld, newb], ignore_index=True)
    m.loc[new, "b"] = np.arange(n_ipr, n_ipr + len(new))
    unmatched_so = int((m["b"] < 0).sum())
    bld = bld.join(merge.aggregate_so(so, m, len(bld)))

    floors = inputs.read_floors(got["ipr_floors"], bbox)
    fi = merge.best_overlap(bld, floors)
    for col in ("floors", "floors_total", "roof_code", "new_building"):
        vals = floors[col].to_numpy() if col in floors else np.full(len(floors), np.nan)
        picked = np.where(fi >= 0, vals[np.maximum(fi, 0)], np.nan) if len(floors) else np.nan
        bld[f"{col}_ipr"] = pd.Series(picked, index=bld.index, dtype=float).round().astype("Int64")

    osm = inputs.read_osm_buildings(got["osm"], bbox)
    so_to_b = dict(zip(so["kod"].astype(int), m["b"].to_numpy(), strict=True))
    oi = merge.osm_match(bld, osm, so_to_b)
    for col in ("osm_id", *inputs.OSM_TAGS):
        if col in osm and len(osm):
            v = osm[col].to_numpy(dtype=object)
            bld[
                col
                if col in ("osm_id", "name", "wikidata", "heritage", "architect", "start_date")
                else f"osm_{col}"
            ] = np.where(oi >= 0, v[np.maximum(oi, 0)], None)

    # heights ------------------------------------------------------------------------------------
    rep = shapely.point_on_surface(bld.geometry.to_numpy())
    dem_z = load_dem(ctx, "dem2").sample(shapely.get_x(rep), shapely.get_y(rep))
    ipr = bld["source"].to_numpy() == "ipr3d"
    base = bld["base_elev"].to_numpy(dtype=float)
    base_from_dem = ~np.isfinite(base)
    base = np.where(base_from_dem, dem_z, base)
    osm_lv = pd.to_numeric(bld.get("osm_building_levels"), errors="coerce").to_numpy()
    fl_est = (
        bld["floors_ruian"]
        .astype("Float64")
        .fillna(bld["floors_ipr"].astype("Float64"))
        .fillna(pd.Series(osm_lv, index=bld.index))
        .to_numpy(dtype=float, na_value=np.nan)
    )
    roof_ipr = bld["roof_code_ipr"].astype("Float64").to_numpy(dtype=float, na_value=np.nan)
    raw_roof = bld["osm_roof_shape"] if "osm_roof_shape" in bld else [None] * len(bld)
    osm_roof = [OSM_ROOF.get(v.strip().lower()) if isinstance(v, str) else None for v in raw_roof]
    est_shape = [
        osm_roof[i] or IPR_ROOF.get(int(roof_ipr[i]) if np.isfinite(roof_ipr[i]) else -1)
        for i in range(len(bld))
    ]
    est_eave = np.where(np.isfinite(fl_est), np.maximum(fl_est, 1), 3) * merge.STOREY_M
    pitched = np.array([s not in (None, "flat") for s in est_shape])
    est_ridge = est_eave + np.where(pitched, merge.PITCH_M, 0.0)
    ridge = np.where(ipr, bld["ridge_z"].to_numpy(dtype=float) - base, est_ridge)
    eave = np.where(ipr, bld["eave_z"].to_numpy(dtype=float) - base, est_eave)
    eave = np.clip(eave, np.minimum(ridge, 2.0), ridge)
    bld["base_elev"], bld["eave_h"], bld["ridge_h"] = base.round(2), eave.round(2), ridge.round(2)
    bld["estimate"] = ~ipr
    bld["height_source"] = np.where(ipr, "ipr3d", np.where(np.isfinite(fl_est), "floors", "default"))

    shape = np.where(ipr, bld["roof_shape"].fillna(0).to_numpy(dtype=float), 0).astype(int)
    shape_src = np.where(ipr, "ipr3d", "none").astype(object)
    dome = roof_ipr == 5
    shape[dome], shape_src[dome] = ROOF_ID["dome"], "podlaznosti"
    for i in np.flatnonzero(~ipr):
        if est_shape[i]:
            shape[i] = ROOF_ID[est_shape[i]]
            shape_src[i] = "osm" if osm_roof[i] else "podlaznosti"
    bld["roof_shape"], bld["roof_shape_name"] = shape, [ROOF_SHAPES[s] for s in shape]
    bld["roof_source"] = shape_src
    fl = np.where(np.isfinite(fl_est), fl_est, np.maximum(np.round(eave / merge.STOREY_M), 1))
    bld["floors"] = fl.astype(int)

    # ids, clip, keys ----------------------------------------------------------------------------
    first_so = bld["so_kods"].fillna("").str.split(";").str[0]
    bld["building_id"] = merge.stable_ids(bld["id_bud"], first_so)
    valid = ridge > 0.5
    inside = shapely.within(rep, area_polygon(ctx))
    # RÚIAN objects missing from both the 2020 3D model and OSM, with no flats, are mostly underground
    # structures and bridge parts (a 415 m² "jiná stavba" box stood on Charles Bridge): not drawn
    flats = pd.to_numeric(bld["flats"], errors="coerce").fillna(0).to_numpy()
    phantom = (~ipr) & bld["osm_id"].isna().to_numpy() & (flats <= 0) if "osm_id" in bld else ~ipr & False
    keep = valid & inside & ~phantom
    dropped_invalid = int((~valid & inside).sum())
    dropped_phantom = int((phantom & valid & inside).sum())
    bld, rep, base_from_dem, dem_z = bld[keep].copy(), rep[keep], base_from_dem[keep], dem_z[keep]
    # datum check (IPR slab vs DEM), computed while rows still line up with dem_z (bld is re-sorted below)
    slab = (bld["source"].to_numpy() == "ipr3d") & ~base_from_dem
    dem_diff = np.abs(bld["base_elev"].to_numpy(dtype=float)[slab] - dem_z[slab])
    for name, col in (("zsj", "zsj_kod"), ("ku", "ku_kod"), ("momc", "momc_spatial")):
        bld[col] = merge.spatial_keys(rep, layer(ctx, name))
    bld["momc_kod"] = bld["momc_ruian"].where(bld["momc_ruian"].notna(), bld["momc_spatial"])
    codes = _codes(got["ruian_cis"])
    res = _residential_uses(codes)
    bld["residential"] = bld["use_code"].isin(res).fillna(False).to_numpy(dtype=bool) | (bld["flats"] > 0)
    bld["footprint_m2"] = bld.geometry.area.round(1)
    bld["ipr_id"] = bld["id_bud"]

    cols = [
        "building_id",
        "source",
        "ipr_id",
        "footprint_from",
        "base_elev",
        "eave_h",
        "ridge_h",
        "height_source",
        "estimate",
        "roof_shape",
        "roof_shape_name",
        "roof_source",
        "floors",
        "floors_ruian",
        "floors_ipr",
        "floors_total_ipr",
        "roof_code_ipr",
        "new_building_ipr",
        "flats",
        "floor_area",
        "built_area",
        "completion_year",
        "construction_code",
        "use_code",
        "heating_code",
        "elevator_code",
        "so_type_code",
        "residential",
        "so_count",
        "so_kods",
        "primary_so",
        "momc_kod",
        "zsj_kod",
        "ku_kod",
        "osm_id",
        "name",
        "wikidata",
        "osm_building",
        "start_date",
        "heritage",
        "architect",
        "osm_roof_shape",
        "osm_building_levels",
        "osm_height",
        "footprint_m2",
        "geometry",
    ]
    bld = bld[[c for c in cols if c in bld.columns]].sort_values("building_id").reset_index(drop=True)
    id_map = dict(zip(bld["ipr_id"].dropna(), bld.loc[bld["ipr_id"].notna(), "building_id"], strict=True))
    roof_faces["building_id"] = roof_faces["id_bud"].map(id_map)
    roof_faces = roof_faces[roof_faces["building_id"].notna()].drop(columns=["id_bud"])
    roof_faces["building_id"] = roof_faces["building_id"].astype("int64")
    roof_faces = roof_faces.sort_values(["building_id", "area_m2"], kind="stable").reset_index(drop=True)

    report = StageReport()
    report.outputs[f"{GPKG}:buildings"] = write_layer(bld, out / GPKG, "buildings")
    report.outputs[f"{GPKG}:roof_faces"] = write_layer(roof_faces, out / GPKG, "roof_faces")
    report.outputs["codes.csv"] = write_csv(codes, out / "codes.csv")
    if bld["building_id"].duplicated().any():
        raise RuntimeError("building ids are not unique")
    report.counts = {
        "buildings": len(bld),
        **split_done,
        "by_source": bld["source"].value_counts().sort_index().to_dict(),
        "so_in_bbox": len(so),
        "so_matched_pct": round(100 * float((m["b"] >= 0).mean()), 1) if len(m) else 0.0,
        "so_unmatched": unmatched_so,
        "estimated_heights": int(bld["estimate"].sum()),
        "dropped_zero_height": dropped_invalid,
        "dropped_without_model_or_osm": dropped_phantom,
        "with_osm": int(bld["osm_id"].notna().sum()) if "osm_id" in bld else 0,
        "with_floors_ipr": int(bld["floors_ipr"].notna().sum()),
        "flats": int(bld["flats"].sum()),
        "roof_shapes": bld["roof_shape_name"].value_counts().sort_index().to_dict(),
        "ridge_h_p50_p95_max": [round(float(np.percentile(bld["ridge_h"], q)), 1) for q in (50, 95, 100)],
        "base_minus_dem_median_abs_m": round(float(np.nanmedian(dem_diff)), 2) if len(dem_diff) else None,
        "base_minus_dem_p95_abs_m": round(float(np.nanpercentile(dem_diff, 95)), 2)
        if len(dem_diff)
        else None,
        "roof_faces": len(roof_faces),
    }
    return report
