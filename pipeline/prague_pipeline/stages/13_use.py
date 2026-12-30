"""13_use: what each building is (home, technical, outbuilding, other, uncertain), how sure and why.

Writes use.csv (one row per building) and sites.gpkg (technical objects and sites in OpenStreetMap). The rules
are in usage/rules.py, corrections by hand in data/curated/building_use.yaml: they always win.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from ..context import Context, StageReport
from ..io import read_layer, write_csv, write_json, write_layer
from ..pack.frame import krovak_to_scene
from ..usage import audit, corrections, evidence, sites
from ..usage import rules as R

STAGE = "13_use"
DEPENDS = ["03_buildings", "04_era_classify", "07_landuse", "08_pois"]


def load(ctx: Context):
    b = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings")
    b = b.sort_values("building_id").reset_index(drop=True)
    land = read_layer(
        ctx.paths.build("07_landuse") / "landuse.gpkg", "landuse", columns=["ipr_code", "ground", "kind"]
    )
    land = land[land["ground"].astype(bool)]
    pois = read_layer(
        ctx.paths.build("08_pois") / "pois.gpkg",
        "pois",
        columns=["building_id", "category"],
        read_geometry=False,
    )
    return b, land, pois


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    b, land, pois = load(ctx)
    things = sites.read(ctx)
    fx = evidence.fixed(b, things, land)
    e = evidence.frame(b, fx, pois)
    use = R.decide(e)
    use.insert(0, "building_id", b["building_id"].to_numpy())
    x, z = krovak_to_scene(fx["xy"][:, 0], fx["xy"][:, 1])
    use["x"], use["z"] = np.round(x, 1), np.round(z, 1)
    fixed = corrections.apply(use, b)
    era = ctx.paths.build("04_era_classify") / "era.csv"
    rep = StageReport()
    rep.outputs["use.csv"] = write_csv(use, out / "use.csv")
    rep.outputs["sites.gpkg:things"] = write_layer(things, out / "sites.gpkg", "things")
    test = audit.hidden(b, fx, pois)
    rep.outputs["test1.json"] = write_json(test, out / "test1.json")
    open_ = e["recorded"].to_numpy() < 0
    rep.counts = {
        "buildings": len(use),
        "without_recorded_use": int(open_.sum()),
        "by_class_confidence": use.groupby(["class", "confidence"]).size().rename(str).to_dict().__repr__(),
        "of_those_without_a_record": use[open_].groupby(["class", "confidence"]).size().to_dict().__repr__(),
        "technical_kinds_estimated": use.loc[open_ & (use["class_id"] == R.TECHNICAL), "kind"]
        .value_counts()
        .to_dict(),
        "look": use["look"].value_counts().to_dict(),
        "look_by_kind": use[use["look"] != ""]
        .groupby(["look", "class", "kind", "estimated"])
        .size()
        .to_dict()
        .__repr__(),
        "corrected_by_hand": fixed,
        "test1": test["summary"],
        "sites": things.groupby(["role", "kind"]).size().to_dict().__repr__(),
    }
    if era.exists():
        eras = pd.read_csv(era, usecols=["building_id", "era"]).set_index("building_id")["era"]
        of = eras.reindex(use["building_id"]).to_numpy()[open_]
        rep.counts["eras_of_those_without_a_record"] = pd.Series(of).value_counts().sort_index().to_dict()
        rep.counts["house_eras_among_them"] = int(np.sum(of != "E15"))
    return rep
