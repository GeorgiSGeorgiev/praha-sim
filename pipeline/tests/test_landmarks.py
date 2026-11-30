"""Landmark records -> landmarks.json parts and the hide/clip flags of the generic massing."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.curated_types import check_landmark_models
from prague_pipeline.pack import landmarks as lm
from prague_pipeline.pack.frame import wgs84_to_scene

LAT, LON = 50.0875, 14.4212  # the scene origin


def _frame(polys: list[shapely.Polygon], eave: list[float]) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "building_id": np.arange(1, len(polys) + 1),
            "tx": 0,
            "tz": 0,
            "fp": np.array(polys, dtype=object),
            "base_abs": 200.0,
            "eave_abs": 200.0 + np.array(eave),
        }
    )


def _rec(kind: str, parts: list[dict]) -> dict:
    return {
        "id": "x",
        "kind": kind,
        "location": {"lat": LAT, "lon": LON},
        "height_m": {"value": 60, "source": 0},
        "parts": parts,
    }


def test_replace_kind_hides_matched_and_contained_buildings():
    x, z = wgs84_to_scene(LON, LAT)
    tower = shapely.box(x - 4, z - 4, x + 4, z + 4)
    pavilion = shapely.box(x + 5, z - 3, x + 9, z + 3)
    neighbour = shapely.box(x + 30, z - 10, x + 60, z + 10)
    b = _frame([tower, pavilion, neighbour], [50, 5, 15])
    part = {"name": "tower", "plan": "octagon", "plan_w_m": {"value": 16, "measured": "osm"}}
    out, flags, owner = lm.build([_rec("lattice-tower", [part])], b, {"x": [0]})
    assert flags[0] & lm.FLAG_LM_HIDE and flags[1] & lm.FLAG_LM_HIDE
    assert flags[2] == 0
    assert owner == {1: "x", 2: "x"}
    p = out["landmarks"][0]["parts"][0]
    assert p["y0"] == 200.0 and p["w"] == 16
    assert out["clips"] == {}


def test_augment_part_clips_the_host_from_its_eave():
    x, z = wgs84_to_scene(LON, LAT)
    hall = shapely.box(x - 30, z - 10, x + 30, z + 10)  # the tower stands inside a larger building
    b = _frame([hall], [18])
    part = {
        "name": "tower",
        "plan": "square",
        "plan_w_m": {"value": 10, "measured": "osm"},
        "roof": "pyramid",
    }
    out, flags, _ = lm.build([_rec("town-hall-tower", [part])], b, {"x": [0]})
    assert flags[0] & lm.FLAG_LM_CLIP and not flags[0] & lm.FLAG_LM_HIDE
    p = out["landmarks"][0]["parts"][0]
    assert p["y0"] == 218.0
    (circle,) = out["clips"]["1"]
    assert circle[2] > 7 and circle[3] == 218.0 - lm.CLIP_BELOW_M


def test_landmark_record_check():
    good = _rec(
        "gate-tower", [{"plan": "square", "plan_w_m": {"value": 10, "measured": "osm"}, "roof": "pyramid"}]
    )
    assert check_landmark_models(good) == []
    bad = _rec("castle", [{"plan": "blob", "roof_top_m": 40}])
    bad["parts"][0]["body_top_m"] = {"value": 30}
    problems = " ".join(check_landmark_models(bad))
    assert "kind" in problems and "plan" in problems and "body_top_m" in problems
