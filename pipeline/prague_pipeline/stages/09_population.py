"""09_population: ČSÚ census 2021 usual residents -> buildings, exact per ZSJ and per complete MČ.

Weight per building is its RÚIAN flat count (household size is uniform inside a ZSJ, so it cancels).
A ZSJ with residents but no recorded flats falls back to residential floor area, then footprint x
floors of residential buildings, then of any building (`weight_source` says which). Algorithm:
population/allocate.py.
"""

from __future__ import annotations

import pandas as pd

from ..boundaries import layer
from ..context import Context, StageReport
from ..fetch.common import ensure
from ..fetch.sources import CSU_MOMC, CSU_ZSJ
from ..io import read_layer, write_csv
from ..population.allocate import allocate

STAGE = "09_population"
DEPENDS = ["01_boundaries", "03_buildings", "13_use"]
UKAZ_RESIDENTS = "3162"  # obvykle bydlící obyvatelstvo
UKAZ_FLATS = "2607"  # obydlené byty
CIS_ZSJ, CIS_MOMC = "47", "44"


def fetch(ctx: Context) -> tuple:
    return ensure(ctx, "csu", CSU_ZSJ), ensure(ctx, "csu", CSU_MOMC)


def _need(df: pd.DataFrame, cols: list[str], what: str) -> None:
    missing = [c for c in cols if c not in df.columns]
    if missing:
        raise RuntimeError(f"{what}: missing columns {missing}; columns are {list(df.columns)}")


def read_zsj_census(path) -> pd.DataFrame:
    """ZSJ code (6 digits) -> residents, occupied flats."""
    df = pd.read_csv(path, dtype=str, encoding="utf-8-sig")
    _need(df, ["hodnota", "ukaz_kod", "uzemi_cis", "uzemi_kod"], path.name)
    df = df[(df["uzemi_cis"] == CIS_ZSJ) & df["ukaz_kod"].isin([UKAZ_RESIDENTS, UKAZ_FLATS])]
    df = df.assign(kod=df["uzemi_kod"].str.zfill(6), v=pd.to_numeric(df["hodnota"]).fillna(0).astype(int))
    if df.duplicated(["kod", "ukaz_kod"]).any():
        raise RuntimeError(f"{path.name}: several rows per ZSJ and indicator")
    t = df.pivot(index="kod", columns="ukaz_kod", values="v").fillna(0).astype(int)
    return t.rename(columns={UKAZ_RESIDENTS: "residents", UKAZ_FLATS: "occupied_flats"})


def read_momc_census(path) -> pd.Series:
    """MČ code -> residents (rows of uzemi_cis 44 without a sex breakdown)."""
    df = pd.read_csv(path, dtype=str, encoding="utf-8-sig")
    _need(df, ["hodnota", "uzemi_cis", "uzemi_kod", "pohlavi_cis"], path.name)
    df = df[(df["uzemi_cis"] == CIS_MOMC) & df["pohlavi_cis"].isna()]
    if df["uzemi_kod"].duplicated().any():
        raise RuntimeError(f"{path.name}: several total rows per MČ")
    return pd.Series(pd.to_numeric(df["hodnota"]).astype(int).to_numpy(), index=df["uzemi_kod"].str.zfill(6))


def weights(b: pd.DataFrame) -> pd.DataFrame:
    """Weight and its source per building, chosen per ZSJ (first rule with a positive ZSJ sum)."""
    vol = b["footprint_m2"].fillna(0) * b["floors"].fillna(1).clip(lower=1)
    every = vol
    if "no_home" in b:  # tanks, halls, garages: nobody lives there, whatever the fallback
        vol = vol.where(~b["no_home"], 0.0)
    res = b["residential"].fillna(False).astype(bool)
    rules = (
        ("flats", b["flats"].fillna(0).astype(float)),
        ("floor_area", b["floor_area"].fillna(0).where(res, 0.0)),
        ("residential_volume", vol.where(res, 0.0)),
        ("any_volume", vol),
        ("any_volume", every),  # (a unit of nothing else: the census is kept)
    )
    w = pd.Series(0.0, index=b.index)
    src = pd.Series("none", index=b.index, dtype=object)
    for _zsj, idx in b.groupby("zsj_kod").groups.items():
        for name, vals in rules:
            v = vals.loc[idx]
            if v.sum() > 0:
                w.loc[idx], src.loc[idx] = v, name
                break
    return pd.DataFrame({"weight": w, "weight_source": src})


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    zsj_path, momc_path = fetch(ctx)
    census = read_zsj_census(zsj_path)
    momc_census = read_momc_census(momc_path)
    zsj = layer(ctx, "zsj")
    momc = layer(ctx, "momc")
    area_zsj = sorted(zsj.loc[zsj["in_area"], "kod"])
    missing = [z for z in area_zsj if z not in census.index]
    if missing:
        ctx.warn(f"{len(missing)} area ZSJ have no census row (taken as 0): {missing[:5]}")
    targets = {z: int(census["residents"].get(z, 0)) for z in area_zsj}
    complete = momc.loc[momc["complete"], ["kod", "nazev"]]
    momc_targets = {k: int(momc_census[k]) for k in complete["kod"] if k in momc_census.index}

    cols = [
        "building_id",
        "zsj_kod",
        "momc_kod",
        "flats",
        "floor_area",
        "footprint_m2",
        "floors",
        "residential",
    ]
    b = read_layer(
        ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings", columns=cols, read_geometry=False
    )
    no_zsj = b["zsj_kod"].isna()
    if no_zsj.any():
        ctx.warn(f"{int(no_zsj.sum())} buildings outside every ZSJ get no population")
    b = b[~no_zsj].reset_index(drop=True)
    use = pd.read_csv(ctx.paths.build("13_use") / "use.csv", usecols=["building_id", "class"])
    nobody = use.loc[use["class"].isin(["technical", "outbuilding"]), "building_id"]
    b["no_home"] = b["building_id"].isin(nobody) & ~(b["flats"].fillna(0) > 0)
    b = pd.concat([b, weights(b)], axis=1)
    b["momc_kod"] = b["momc_kod"].fillna("unknown")
    alloc = allocate(
        b[["building_id", "zsj_kod", "momc_kod", "weight"]].rename(
            columns={"zsj_kod": "zsj", "momc_kod": "momc"}
        ),
        targets,
        momc_targets,
    )
    for w in alloc.warnings:
        ctx.warn(w)
    b["population"] = b["building_id"].map(alloc.population).fillna(0).astype(int)

    pop = b[["building_id", "population", "zsj_kod", "momc_kod", "weight_source"]].sort_values("building_id")
    zc = pd.DataFrame({"zsj": area_zsj, "census": [targets[z] for z in area_zsj]})
    zc["allocated"] = zc["zsj"].map(b.groupby("zsj_kod")["population"].sum()).fillna(0).astype(int)
    zc["diff"] = zc["allocated"] - zc["census"]
    zc["buildings"] = zc["zsj"].map(b.groupby("zsj_kod").size()).fillna(0).astype(int)
    zc["weight_source"] = zc["zsj"].map(b.groupby("zsj_kod")["weight_source"].first()).fillna("none")
    in_area = momc[momc["in_area"]]
    mc = pd.DataFrame({"momc": in_area["kod"], "name": in_area["nazev"], "complete": in_area["complete"]})
    mc["census"] = mc["momc"].map(momc_census).astype("Int64")
    mc["allocated"] = mc["momc"].map(b.groupby("momc_kod")["population"].sum()).fillna(0).astype(int)
    mc["diff"] = (mc["allocated"] - mc["census"]).where(mc["complete"])
    rep = StageReport()
    rep.outputs["population.csv"] = write_csv(pop, out / "population.csv")
    rep.outputs["zsj_check.csv"] = write_csv(zc, out / "zsj_check.csv")
    rep.outputs["momc_check.csv"] = write_csv(mc.sort_values("momc"), out / "momc_check.csv")
    flats = int(b["flats"].fillna(0).sum())
    occupied = int(census["occupied_flats"].reindex(area_zsj).fillna(0).sum())
    rep.counts = {
        "census_total": int(zc["census"].sum()),
        "allocated_total": int(zc["allocated"].sum()),
        "zsj": len(zc),
        "zsj_mismatched": int((zc["diff"] != 0).sum()),
        "momc_complete_mismatched": int((mc["diff"].fillna(0) != 0).sum()),
        "buildings_with_population": int((b["population"] > 0).sum()),
        "residents_in_technical_or_outbuildings": int(b.loc[b["no_home"], "population"].sum()),
        "buildings_estimated_weight": int(
            (b["weight_source"].isin(["floor_area", "residential_volume", "any_volume"])).sum()
        ),
        "zsj_by_weight_source": zc["weight_source"].value_counts().sort_index().to_dict(),
        "cells_straddling": int((alloc.cells.groupby("zsj").size() > 1).sum()),
        "ipf_iterations": alloc.ipf_iterations,
        "persons_per_occupied_flat_census": round(int(zc["census"].sum()) / occupied, 3)
        if occupied
        else None,
        "persons_per_ruian_flat": round(int(b["population"].sum()) / flats, 3) if flats else None,
    }
    return rep


def stats(ctx: Context) -> list[str]:
    d = ctx.paths.build(STAGE)
    zc, mc = pd.read_csv(d / "zsj_check.csv"), pd.read_csv(d / "momc_check.csv")
    bad = int((zc["diff"] != 0).sum())
    lines = [
        f"POPULATION CHECK  ZSJ: census {zc['census'].sum():,} vs allocated {zc['allocated'].sum():,}; "
        f"{bad} of {len(zc)} ZSJ mismatched -> {'EXACT' if bad == 0 else 'MISMATCH'}"
    ]
    for r in mc.itertuples():
        state = "complete" if r.complete else "partial "
        ok = ("EXACT" if r.diff == 0 else f"diff {int(r.diff):+d}") if r.complete else "(not enforced)"
        census = f"{int(r.census):,}" if pd.notna(r.census) else "n/a"
        lines.append(f"  MČ {r.name:<10} {state} census {census:>8} allocated {r.allocated:>8,}  {ok}")
    return lines
