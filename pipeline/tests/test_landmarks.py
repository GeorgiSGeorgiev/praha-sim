"""Landmark records -> landmarks.json parts and the hide/clip flags of the generic massing."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from prague_pipeline import landmarks as lm
from prague_pipeline.curated_types import check_landmark_models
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


def _latlon(dx: float, dz: float) -> dict:
    """WGS84 of a point (dx, dz) metres from the scene origin (inverse of wgs84_to_scene)."""
    from pyproj import Transformer

    from prague_pipeline.pack.frame import scene_to_krovak

    e, n = scene_to_krovak(np.array([dx]), np.array([dz]))
    lon, lat = Transformer.from_crs("EPSG:5514", "EPSG:4326", always_xy=True).transform(e[0], n[0])
    return {"lat": float(lat), "lon": float(lon)}


def test_facade_snaps_to_the_parallel_building_edge_and_faces_out():
    hall = shapely.box(-20, -10, 20, 10)  # south wall at z = 10 (scene z grows to the south)
    b = _frame([hall], [15])
    part = {
        "type": "facade",
        "from": _latlon(-15, 11.5),  # measured 1.5 m off the drawn wall
        "to": _latlon(15, 11.5),
        "faces_deg": {"value": 180, "measured": "osm"},
        "eave_m": {"value": 14, "estimate": True},
        "bays": {"value": 9, "estimate": True},
    }
    rec = _rec("palace", [part])
    out, flags, owner = lm.build([rec], b, {})
    p = out["landmarks"][0]["parts"][0]
    assert abs(p["z0"] - 10.15) < 0.02 and abs(p["z1"] - 10.15) < 0.02  # on the wall, 0.15 m proud
    assert p["nz"] > 0.99  # facing south (+z)
    assert p["y0"] == 200.0 and p["bays"] == 9
    assert flags[0] == 0 and owner == {1: "x"}  # a facade neither hides nor clips


def test_hall_hides_the_buildings_inside_it():
    nave = shapely.box(-5, -20, 5, 20)
    neighbour = shapely.box(30, -5, 40, 5)
    b = _frame([nave, neighbour], [12, 12])
    part = {
        "type": "hall",
        "plan_w_m": {"value": 12, "measured": "osm"},
        "plan_d_m": {"value": 44, "measured": "osm"},
        "roof": "gabled",
        "apse": {"diameter_m": {"value": 9, "estimate": True}},
    }
    out, flags, _ = lm.build([_rec("church", [part])], b, {})
    assert flags[0] & lm.FLAG_LM_HIDE and flags[1] == 0
    p = out["landmarks"][0]["parts"][0]
    assert p["type"] == "hall" and p["apse"][0] == 9


def test_statue_without_a_building_stands_on_the_terrain_and_picks_nothing():
    b = _frame([shapely.box(500, 500, 520, 520)], [10])
    part = {"type": "statue", "form": "equestrian", "plinth_h_m": {"value": 3, "estimate": True}}
    out, flags, _ = lm.build([_rec("monument", [part])], b, {}, ground_at=lambda x, z: 190.0)
    l0 = out["landmarks"][0]
    assert l0["ground"] == 190.0 and l0["parts"][0]["y0"] == 190.0
    assert l0["pick"][0] == -1 and flags[0] == 0


def test_parapet_statues_sit_on_their_side_and_face_the_walkway():
    b = _frame([shapely.box(500, 500, 520, 520)], [10])
    part = {
        "type": "parapet",
        "from": _latlon(-100, 0),
        "to": _latlon(100, 0),
        "width_m": {"value": 9.5, "source": 0},
        "statues": [
            {**_latlon(0, -6), "side": "north"},
            {**_latlon(20, 6), "side": "south"},
        ],
    }
    out, _, _ = lm.build(
        [_rec("bridge", [part])], b, {}, ground_at=lambda x, z: 180.0, deck_at=lambda x, z: 195.0
    )
    (n, s) = out["landmarks"][0]["parts"][0]["statues"]
    assert abs(n[1] + 5.05) < 0.1 and n[3] > 0.99  # north parapet (z < 0), facing south to the deck
    assert abs(s[1] - 5.05) < 0.1 and s[3] < -0.99
    assert n[4] == 195.0


def test_new_part_types_pass_the_record_check():
    rec = _rec(
        "theatre", [{"type": "facade", "from": _latlon(0, 0), "to": _latlon(10, 0), "ground": "arcade"}]
    )
    assert check_landmark_models(rec) == []
    rec["parts"][0]["ground"] = "moat"
    rec["parts"].append({"type": "statue"})
    msg = " ".join(check_landmark_models(rec))
    assert "ground" in msg and "needs 'form'" in msg
