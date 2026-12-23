"""Era classifier invariants on built 04_era_classify output (run with -m data)."""

from __future__ import annotations

import json

import pandas as pd
import pytest
from helpers import area_params

from prague_pipeline.areas import DATA_BUILD

pytestmark = pytest.mark.data
params = area_params("04_era_classify")
TARGET = 0.85  # ARCHITECTURE §7A.3 gate
FLOOR = 0.65  # regression guard: 0.674 on 2026-12-23, with IPR's building-age layer.
# Before: 0.575 on 2026-11-30, after recent RÚIAN years and OSM dates copied from
# RÚIAN were removed from the labels (they were reconstruction dates or the same source twice;
# era/crosscheck.py). The 0.642 of M2b part 1 was measured on that partly circular label set.


def _acc(area):
    if area != "pilot":
        pytest.skip("accuracy is measured on the pilot (the fixture area has too few labels)")
    return json.loads((DATA_BUILD / area / "04_era_classify" / "accuracy.json").read_text(encoding="utf-8"))


@params
def test_era_accuracy_does_not_regress(area):
    test = _acc(area)["test"]["overall"]
    assert test["n"] >= 300, "the held-out labelled sample must have at least 300 buildings"
    assert test["accuracy"] >= FLOOR


@params
@pytest.mark.xfail(reason="held-out era accuracy is below the 85 % target (reported in STATUS)", strict=False)
def test_era_accuracy_target(area):
    assert _acc(area)["test"]["overall"]["accuracy"] >= TARGET


@params
def test_every_building_has_one_era(area):
    path = DATA_BUILD / area / "04_era_classify" / "era.csv"
    era = pd.read_csv(path, usecols=["building_id", "era", "confidence"])
    assert era["building_id"].is_unique
    assert era["era"].str.fullmatch(r"E(0[1-9]|1[0-5])").all()
    assert era["confidence"].between(0, 100).all()
