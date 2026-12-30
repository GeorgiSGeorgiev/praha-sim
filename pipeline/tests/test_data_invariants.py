"""Invariants on built data (prague-data skill). Run after a build: `uv run python -m pytest -m data`.

Areas are taken from PP_AREAS (comma-separated) or every area with 09_population built; tests skip
when nothing is built, so the plain unit-test run in CI stays offline.
"""

import importlib
import json
import os
import shutil

import numpy as np
import pandas as pd
import pyogrio
import pytest
import shapely

from prague_pipeline.areas import AREAS, DATA_BUILD, DATA_RAW
from prague_pipeline.context import Context
from prague_pipeline.runner import run_stage

pytestmark = pytest.mark.data
p09 = importlib.import_module("prague_pipeline.stages.09_population")


def _built_areas() -> list[str]:
    names = os.environ.get("PP_AREAS", "").split(",") if os.environ.get("PP_AREAS") else sorted(AREAS)
    return [a for a in names if (DATA_BUILD / a / "09_population" / "report.json").exists()]


AREAS_BUILT = _built_areas()
area_param = pytest.mark.parametrize(
    "area", AREAS_BUILT or [pytest.param(None, marks=pytest.mark.skip("no data built"))]
)


@area_param
def test_population_equals_census_per_zsj_and_complete_momc(area):
    d = DATA_BUILD / area
    pop = pd.read_csv(d / "09_population" / "population.csv", dtype={"zsj_kod": str, "momc_kod": str})
    census = p09.read_zsj_census(next((DATA_RAW / "csu").glob("sldb2021_obyv_byt_cob_zsj*.csv")))
    zsj = pyogrio.read_dataframe(d / "01_boundaries" / "boundaries.gpkg", layer="zsj", read_geometry=False)
    area_zsj = sorted(zsj.loc[zsj["in_area"].astype(bool), "kod"])
    got = pop.groupby("zsj_kod")["population"].sum().reindex(area_zsj).fillna(0).astype(int)
    want = census["residents"].reindex(area_zsj).fillna(0).astype(int)
    assert (got == want).all(), got[got != want].head()
    assert pop["population"].min() >= 0
    mc = pd.read_csv(d / "09_population" / "momc_check.csv")
    complete = mc[mc["complete"].astype(bool)]
    assert (complete["allocated"] == complete["census"]).all(), complete


@area_param
def test_buildings_have_valid_geometry_heights_and_unique_ids(area):
    path = DATA_BUILD / area / "03_buildings" / "buildings.gpkg"
    b = pyogrio.read_dataframe(path, layer="buildings")
    assert len(b) > 0
    assert (b["ridge_h"] > 0).all() and (b["eave_h"] > 0).all() and (b["eave_h"] <= b["ridge_h"] + 1e-6).all()
    assert b["building_id"].is_unique and b["building_id"].between(1, 2**32 - 1).all()
    geoms = b.geometry.to_numpy()
    assert shapely.is_valid(geoms).all()
    assert np.isin(shapely.get_type_id(geoms), [3, 6]).all()  # Polygon / MultiPolygon only


@area_param
def test_population_rebuild_is_identical(area, tmp_path):
    src = DATA_BUILD / area
    if not (src / "13_use").exists():
        pytest.skip("needs 13_use")
    for dep in ("01_boundaries", "03_buildings", "13_use"):
        shutil.copytree(src / dep, tmp_path / area / dep)
    ctx = Context.for_area(area, raw_root=DATA_RAW, build_root=tmp_path)
    run_stage(ctx, "09_population", p09)
    old = json.loads((src / "09_population" / "report.json").read_text(encoding="utf-8"))["outputs"]
    new = json.loads((tmp_path / area / "09_population" / "report.json").read_text(encoding="utf-8"))[
        "outputs"
    ]
    assert new == old
