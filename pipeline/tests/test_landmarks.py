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


def test_dancing_house_keeps_its_matched_building():
    x, z = wgs84_to_scene(LON, LAT)
    body = shapely.box(x - 12, z - 12, x + 12, z + 12)  # the IPR body, much larger than Fred's plan
    b = _frame([body], [25])
    body_part = {
        "name": "body",
        "role": "skip",
        "plan": "octagon",
        "plan_w_m": {"value": 20, "measured": "osm"},
    }
    fred = {"name": "Fred", "role": "fred", "plan": "octagon", "plan_w_m": {"value": 6, "measured": "osm"}}
    out, flags, owner = lm.build([_rec("dancing-house", [body_part, fred])], b, {"x": [0]})
    assert not flags[0] & lm.FLAG_LM_HIDE  # the IPR body stays; the model adds Fred and Ginger
    assert "dancing-house" not in lm.placement.REPLACE_KINDS
    assert out["landmarks"][0]["parts"]


def test_replace_kind_clips_the_larger_building_around_its_plan():
    # the Powder Tower stands inside a larger IPR building (the tower is not its own footprint): the
    # building is kept, but its faces inside the model's plan plus a margin are dropped from the ground up
    x, z = wgs84_to_scene(LON, LAT)
    big = shapely.box(x - 40, z - 30, x + 40, z + 30)
    b = _frame([big], [14])
    part = {
        "name": "tower",
        "plan": "rect",
        "plan_w_m": {"value": 14, "measured": "osm"},
        "plan_d_m": {"value": 12, "measured": "osm"},
    }
    out, flags, _ = lm.build([_rec("gate-tower", [part])], b, {}, roof_faces=None)
    assert not flags[0] & lm.FLAG_LM_HIDE and flags[0] & lm.FLAG_LM_CLIP
    clip = out["clips"]["1"][0]  # [x, z, r, base_y, half_w, half_d, az, sides, top_y]
    assert (
        clip[4] == 7 + lm.placement.REPLACE_CLIP_MARGIN_M
        and clip[5] == 6 + lm.placement.REPLACE_CLIP_MARGIN_M
    )
    assert clip[3] < 200.0  # from the ground (base_abs 200), not from the eave
    assert out["landmarks"][0]["parts"][0]["y0"] == 200.0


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


def test_tower_moves_onto_the_ipr_tower_beside_its_osm_point():
    x, z = wgs84_to_scene(LON, LAT)
    hall = shapely.box(x - 30, z - 10, x + 30, z + 10)
    b = _frame([hall], [18])
    # the IPR model: a flat roof and a pointed tower roof 3 m east of the OSM point
    cx, top = x + 3.0, 250.0
    flat = shapely.Polygon(
        [(x - 30, z - 10, 218), (x + 30, z - 10, 218), (x + 30, z + 10, 218), (x - 30, z + 10, 218)]
    )
    corners = [(cx - 3, z - 3), (cx + 3, z - 3), (cx + 3, z + 3), (cx - 3, z + 3)]
    pyr = [
        shapely.Polygon([(*corners[i], 240), (*corners[(i + 1) % 4], 240), (cx, z, top)]) for i in range(4)
    ]
    faces = np.array([flat, *pyr], dtype=object)
    part = {
        "name": "tower",
        "plan": "square",
        "plan_w_m": {"value": 7, "measured": "osm"},
        "body_top_m": {"value": 40, "measured": "osm"},
        "roof": "onion",
        "roof_top_m": {"value": 50, "measured": "osm"},
    }
    out, _, _ = lm.build([_rec("tower", [part])], b, {}, roof_faces=(faces, np.array([0, len(faces)])))
    p = out["landmarks"][0]["parts"][0]
    assert abs(p["x"] - cx) < 0.3 and abs(p["z"] - z) < 0.3
    assert not out["snappedToIpr"] and out["towerFits"][0][2] == 3.0


def test_deck_hall_roof_meets_the_forecourt_and_domes_sit_on_it():
    x, z = wgs84_to_scene(LON, LAT)
    box = shapely.box(x - 20, z - 40, x + 20, z + 40)  # the IPR body, 14 m from the park
    b = _frame([box], [14])
    hall = {
        "type": "hall",
        "plan": "rect",
        "plan_w_m": {"value": 42, "measured": "osm"},
        "plan_d_m": {"value": 82, "measured": "osm"},
        "deck": True,
    }
    dome = {
        "name": "dome",
        "plan": "circle",
        "diameter_m": {"value": 5, "measured": "osm"},
        "on_roof": True,
        "body_top_m": {"value": 0.8, "estimate": True},
        "roof": "dome",
        "roof_top_m": {"value": 3.3, "estimate": True},
    }
    out, flags, _ = lm.build([_rec("station", [hall, dome])], b, {}, ground_at=lambda _x, _z: 210.0)
    assert flags[0] & lm.FLAG_LM_HIDE
    h, d = out["landmarks"][0]["parts"]
    # under the forecourt ground and the roads drawn on it (it showed through them in patches)
    assert h["roof"] == "flat" and abs(200.0 + h["roofTop"] - 209.5) < 0.01
    assert abs(d["y0"] - 209.5) < 0.01 and abs(200.0 + d["roofTop"] - 212.8) < 0.01


def test_deck_hall_whose_ipr_body_starts_at_the_forecourt_stands_on_the_park():
    x, z = wgs84_to_scene(LON, LAT)
    b = _frame([shapely.box(x - 20, z - 40, x + 20, z + 40)], [3.3])
    b["base_abs"] = 210.0  # IPR models the body from the forecourt up
    hall = {
        "type": "hall",
        "plan": "rect",
        "plan_w_m": {"value": 42, "measured": "osm"},
        "plan_d_m": {"value": 82, "measured": "osm"},
        "deck": True,
    }
    dome = {"plan": "circle", "diameter_m": {"value": 5, "measured": "osm"}, "on_roof": True}
    dome |= {"body_top_m": {"value": 0.8, "estimate": True}, "roof": "dome"}
    dome["roof_top_m"] = {"value": 3.3, "estimate": True}
    stair = {"plan": "circle", "diameter_m": {"value": 6, "measured": "osm"}, "from_ground": True}
    stair |= {**_latlon(x - 30, z), "body_top_m": {"value": 11, "measured": "osm"}, "roof": "dome"}
    stair["roof_top_m"] = {"value": 14, "measured": "osm"}

    def ground_at(px: float, _pz: float) -> float:
        return 200.0 if px < x - 15 else 210.0  # the park west of the hall is 10 m lower

    out, _, _ = lm.build([_rec("station", [hall, dome, stair])], b, {}, ground_at=ground_at)
    h, d, s = out["landmarks"][0]["parts"]
    g = out["landmarks"][0]["ground"]
    assert h["y0"] == 200.0 and abs(g + h["roofTop"] - 209.5) < 0.01  # park floor, under the forecourt
    assert abs(d["y0"] - 209.5) < 0.01 and abs(g + d["roofTop"] - 212.8) < 0.01  # on the deck
    assert s["y0"] == 200.0 and abs(g + s["roofTop"] - 214.0) < 0.01  # from the park


def test_deck_hall_clips_a_larger_ipr_body_above_the_deck():
    x, z = wgs84_to_scene(LON, LAT)
    big = shapely.box(x - 20, z - 40, x + 60, z + 40)  # half of it reaches past the hall outline
    b = _frame([big], [14])
    hall = {
        "type": "hall",
        "plan": "rect",
        "plan_w_m": {"value": 42, "measured": "osm"},
        "plan_d_m": {"value": 82, "measured": "osm"},
        "deck": True,
    }
    out, flags, _ = lm.build([_rec("station", [hall])], b, {}, ground_at=lambda _x, _z: 210.0)
    assert not flags[0] & lm.FLAG_LM_HIDE and flags[0] & lm.FLAG_LM_CLIP
    (c,) = next(iter(out["clips"].values()))
    assert abs(c[3] - (209.5 - lm.CLIP_BELOW_M)) < 0.01 and c[8] > 260.0  # from the deck up
    assert [d[2:4] for d in out["decks"]] == [[0, 1]]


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
    from prague_pipeline.pack.frame import _tm

    lon, lat = _tm(True).transform(dx, -dz)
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


def test_shed_hides_the_mapped_shed_and_keeps_its_arch_numbers():
    shed = shapely.box(-20, -100, 20, 100)
    b = _frame([shed], [18])
    part = {
        "type": "shed",
        "plan": "rect",
        "plan_w_m": {"value": 34, "measured": "osm"},
        "plan_d_m": {"value": 200, "measured": "osm"},
        "body_top_m": {"value": 8, "estimate": True},
        "roof_top_m": {"value": 18, "source": 0},
        "bay_m": {"value": 10, "estimate": True},
        "glazed_share": {"value": 0.6, "estimate": True},
    }
    out, flags, _ = lm.build([_rec("station", [part])], b, {})
    assert flags[0] & lm.FLAG_LM_HIDE
    p = out["landmarks"][0]["parts"][0]
    assert p["type"] == "shed" and p["roof"] == "arch" and p["roofTop"] == 18
    assert p["extra"] == {"bay": 10, "glazed": 0.6}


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
    assert abs(n[1] + 4.35) < 0.1 and n[3] > 0.99  # north parapet (z < 0), facing south to the deck
    assert abs(s[1] - 4.35) < 0.1 and s[3] < -0.99
    assert n[4] == 195.0


def test_parapet_statues_the_deck_snap_cannot_place_keep_their_position_and_get_a_height():
    # no deck near any statue (the snap returns None): the statues keep the parapet positions of the
    # record and take the deck or ground height (this raised IndexError on q[4] in the fixture area)
    b = _frame([shapely.box(500, 500, 520, 520)], [10])
    part = {
        "type": "parapet",
        "from": _latlon(-100, 0),
        "to": _latlon(100, 0),
        "width_m": {"value": 9.5, "source": 0},
        "statues": [{**_latlon(0, -6), "side": "north"}],
    }
    out, _, _ = lm.build(
        [_rec("bridge", [part])],
        b,
        {},
        ground_at=lambda x, z: 180.0,
        deck_snap=lambda x, z: None,
    )
    p = out["landmarks"][0]["parts"][0]
    assert len(p["statues"]) == 1 and len(p["statues"][0]) == 5 and p["statues"][0][4] == 180.0
    assert p["y0"] == 180.0


def test_new_part_types_pass_the_record_check():
    rec = _rec(
        "theatre", [{"type": "facade", "from": _latlon(0, 0), "to": _latlon(10, 0), "ground": "arcade"}]
    )
    assert check_landmark_models(rec) == []
    rec["parts"][0]["ground"] = "moat"
    rec["parts"].append({"type": "statue"})
    msg = " ".join(check_landmark_models(rec))
    assert "ground" in msg and "needs 'form'" in msg


def test_keep_heights_clips_the_taller_ipr_body_instead_of_stretching_the_model():
    x, z = wgs84_to_scene(LON, LAT)
    hall = shapely.box(x - 30, z - 10, x + 30, z + 10)
    b = _frame([hall], [18])
    # the IPR body inside the tower's outline peaks at 250 (50 m), the sourced tower is 40 m
    flat = shapely.Polygon(
        [(x - 30, z - 10, 218), (x + 30, z - 10, 218), (x + 30, z + 10, 218), (x - 30, z + 10, 218)]
    )
    corners = [(x - 3, z - 3), (x + 3, z - 3), (x + 3, z + 3), (x - 3, z + 3)]
    pyr = [shapely.Polygon([(*corners[i], 240), (*corners[(i + 1) % 4], 240), (x, z, 250)]) for i in range(4)]
    faces = (np.array([flat, *pyr], dtype=object), np.array([0, 5]))
    part = {
        "name": "tower",
        "plan": "square",
        "plan_w_m": {"value": 7, "measured": "osm"},
        "body_top_m": {"value": 34, "measured": "osm"},
        "roof": "flat",
        "roof_top_m": {"value": 40, "measured": "osm"},
    }
    # without keep_heights the model is stretched up to the IPR peak
    out, _, _ = lm.build([_rec("tower", [dict(part)])], b, {}, roof_faces=faces)
    assert out["landmarks"][0]["parts"][0]["roofTop"] > 45
    # with it the sourced heights stand and the IPR faces in the plan are clipped up to the peak
    rec = _rec("tower", [dict(part)])
    rec["keep_heights"] = True
    out, _, _ = lm.build([rec], b, {}, roof_faces=faces)
    p = out["landmarks"][0]["parts"][0]
    assert p["roofTop"] == 40 and p["bodyTop"] == 34
    assert out["keptHeights"] and out["keptHeights"][0][3] == 250.0
    ceilings = [c[-1] for cs in out["clips"].values() for c in cs]
    assert ceilings and max(ceilings) >= 250.0


def test_fit_ipr_moves_a_round_part_onto_the_ipr_cylinder_and_takes_its_size():
    # Dancing House: the OSM outline of Fred (9.5 m) is 3 m off the IPR cylinder (11 m), whose flat
    # roof sits beside a taller body; the part (and Medusa on it) moves onto the cylinder
    x, z = wgs84_to_scene(LON, LAT)
    body = shapely.box(x - 20, z - 15, x + 20, z + 15)
    b = _frame([body], [24])
    cx, cz = x - 1.5, z + 2.7
    ring = [(cx + 5.5 * np.cos(a), cz + 5.5 * np.sin(a), 223.6) for a in np.linspace(0, 2 * np.pi, 24)[:-1]]
    disc = shapely.Polygon(ring)
    tall = shapely.Polygon(
        [(x + 6, z - 8, 227.7), (x + 16, z - 8, 227.7), (x + 16, z + 8, 236), (x + 6, z + 8, 236)]
    )
    faces = (np.array([disc, tall], dtype=object), np.array([0, 2]))
    fred = {
        "name": "Fred",
        "plan": "circle",
        "plan_w_m": {"value": 9.5, "measured": "osm"},
        "body_top_m": {"value": 26, "measured": "osm"},
        "from_ground": True,
        "fit_ipr": True,
        "role": "fred",
    }
    medusa = {"name": "Medusa", "plan": "circle", "plan_w_m": 6, "bottom_m": 26, "roof_top_m": 30}
    rec = _rec("dancing-house", [fred, medusa])
    rec["keep_heights"] = True
    out, flags, _ = lm.build([rec], b, {}, roof_faces=faces)
    f, m = out["landmarks"][0]["parts"]
    assert abs(f["x"] - cx) < 0.2 and abs(f["z"] - cz) < 0.2
    assert 10.9 <= f["w"] == f["d"] <= 11.2 and f["bodyTop"] == 26
    assert abs(m["x"] - f["x"]) < 0.2 and abs(m["z"] - f["z"]) < 0.2 and m["w"] == 6
    assert out["fittedToIpr"] and out["fittedToIpr"][0][4] == 9.5
    assert not out["snappedToIpr"]
    # the IPR walls and roof disc inside the fitted plan are clipped up to the IPR top
    assert flags[0] & lm.FLAG_LM_CLIP and not flags[0] & lm.FLAG_LM_HIDE
    clip = out["clips"][str(int(b["building_id"].iat[0]))][0]
    assert clip[4] == clip[5] == f["w"] / 2 and clip[-1] >= 223.6
    # without the flag the part stays on its OSM point
    rec["parts"][0] = {k: v for k, v in fred.items() if k != "fit_ipr"}
    out, _, _ = lm.build([rec], b, {}, roof_faces=faces)
    assert out["landmarks"][0]["parts"][0]["w"] == 9.5 and not out["fittedToIpr"]


def test_a_fitted_part_rises_to_its_own_ipr_roof_and_carries_the_part_set_on_it():
    # Dancing House 2026-12-04: Fred's IPR roof is 31.5 m up, the block beside it 36 m; Fred (26 m)
    # goes to its own roof, not the block, and the Medusa dome on it rises with it
    x, z = wgs84_to_scene(LON, LAT)
    b = _frame([shapely.box(x - 20, z - 15, x + 20, z + 15)], [24])
    ring = [(x + 5.5 * np.cos(a), z + 5.5 * np.sin(a), 231.5) for a in np.linspace(0, 2 * np.pi, 24)[:-1]]
    tall = shapely.Polygon(
        [(x + 4, z - 8, 236), (x + 16, z - 8, 236), (x + 16, z + 8, 236), (x + 4, z + 8, 236)]
    )
    faces = (np.array([shapely.Polygon(ring), tall], dtype=object), np.array([0, 2]))
    fred = {
        "name": "Fred",
        "plan": "circle",
        "plan_w_m": {"value": 9.5, "measured": "osm"},
        "body_top_m": {"value": 26, "measured": "osm"},
        "from_ground": True,
        "fit_ipr": True,
        "role": "fred",
    }
    medusa = {"name": "Medusa", "plan": "circle", "plan_w_m": 6, "bottom_m": 26, "roof_top_m": 30}
    out, _, _ = lm.build([_rec("dancing-house", [fred, medusa])], b, {}, roof_faces=faces)
    f, m = out["landmarks"][0]["parts"]
    assert abs(f["bodyTop"] - 31.5) < 0.05
    assert abs(m["y0"] - 231.5) < 0.05 and abs(m["roofTop"] - 35.5) < 0.05
    clip = out["clips"][str(int(b["building_id"].iat[0]))][0]
    assert clip[-1] < 233  # the block beside it stays above Fred's top
