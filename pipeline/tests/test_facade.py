"""Unit tests for 05_facade_params pieces: edge roles, floors and bays, palettes."""

from __future__ import annotations

import numpy as np
import shapely

from prague_pipeline.facade import edges as E
from prague_pipeline.facade import params as F
from prague_pipeline.facade.palettes import Palettes


def _row_of_two():
    """Two 10 x 12 m houses sharing the wall x = 10, with a street south of them (y < 0)."""
    a = shapely.box(0, 0, 10, 12)
    b = shapely.box(10, 0, 20, 12)
    street = shapely.box(-50, -20, 70, -1)
    return np.array([a, b], dtype=object), street


def test_shared_wall_is_party_and_street_side_is_street():
    fp, street = _row_of_two()
    seg = E.segments(fp)
    role = E.roles(seg, fp, street)
    for b in (0, 1):
        s = seg[seg["row"] == b]
        r = role[s.index]
        south = s[(s["y0"] == 0) & (s["y1"] == 0)].index
        shared = s[(s["x0"] == 10) & (s["x1"] == 10)].index
        assert (role[south] == E.STREET).all()
        assert (role[shared] == E.PARTY).all()
        assert E.PARTY in r and E.STREET in r


def test_courtyard_inside_a_closed_block():
    ring = shapely.box(0, 0, 40, 40).difference(shapely.box(10, 10, 30, 30))
    fp = np.array([ring], dtype=object)
    seg = E.segments(fp)
    role = E.roles(seg, fp, shapely.box(-30, -30, 70, -2))
    inner = seg[(seg["x0"].between(10, 30)) & (seg["y0"].between(10, 30)) & (seg["x1"].between(10, 30))].index
    assert len(inner) == 4
    assert (role[inner] == E.COURTYARD).all()


def test_outward_normals_point_away_from_the_building():
    fp = np.array([shapely.box(0, 0, 10, 10)], dtype=object)
    seg = E.segments(fp)
    mx = (seg["x0"] + seg["x1"]) / 2 + seg["nx"]
    my = (seg["y0"] + seg["y1"]) / 2 + seg["ny"]
    assert not shapely.contains_xy(fp[0], mx.to_numpy(), my.to_numpy()).any()


def _row(**kw):
    base = {
        "building_id": 1,
        "era": "E05",
        "typology": "",
        "floors": 5.0,
        "eave_h": 19.0,
        "roof_shape": "hipped",
        "residential": True,
        "shops": 0,
        "street_m": 20.0,
        "street_corners": 0,
        "arc": False,
        "chamfer": False,
    }
    return base | kw


E05 = {
    "storey_h": [3.2, 3.8],
    "ground_h": [3.8, 4.8],
    "bay_w": [2.4, 3.2],
    "ornament": [1, 6],
    "window": {"shape": "rect"},
    "roof": {"material": "tile", "dormers": "few"},
    "ground_floor": ["shopfront", "portal", "plain"],
    "corner": ["oriel", "turret", "chamfer"],
}


def test_storeys_follow_the_real_eave_height():
    p = F.building(_row(), E05, "rich", False, None)
    assert p["floors"] == 5
    assert abs(p["ground_h"] + 4 * p["storey_h"] - 19.0) < 0.05
    assert 2.4 <= p["bay_w"] <= 3.2


def test_a_low_wing_floor_count_on_a_tall_body_is_replaced_by_storeys_from_the_body():
    # 1 floor and a 7.3 m eave (a courtyard wing of a complex LOD2 roof) under a 25.9 m hipped ridge
    p = F.building(_row(floors=1.0, eave_h=7.3, ridge_h=25.9), E05, "mixed", False, None)
    assert p["floors_raised"] and 5 <= p["floors"] <= 7
    assert 3.0 <= p["storey_h"] <= 4.5
    # consistent data stays as it is
    q = F.building(_row(ridge_h=24.0), E05, "mixed", False, None)
    assert q["floors"] == 5 and not q["floors_raised"]


def test_churches_are_tall_halls_not_storey_grids():
    t01 = E05 | {"storey_h": [8.0, 14.0], "ground_h": [8.0, 14.0], "bay_w": [4.0, 6.0]}
    t01["window"] = {"shape": "arched"}
    p = F.building(_row(era="E01", typology="T01", floors=5.0, eave_h=18.0), t01, "mixed", False, None)
    assert p["floors"] <= 2 and p["storey_h"] >= 8.0
    assert p["window"] == "lancet"
    q = F.building(_row(era="E03", typology="T01", floors=5.0, eave_h=18.0), t01, "mixed", False, None)
    assert q["window"] == "arched"


def test_typology_dimensions_win_over_era_variants():
    params = {
        "E03": {"storey_h": [3.2, 4.0], "variant_params": {"high": {"storey_h": [3.6, 4.6]}}},
        "T01": {"storey_h": [8.0, 14.0]},
    }
    assert F.era_record(params, "E03", "T01", "high")["storey_h"] == [8.0, 14.0]
    assert F.era_record(params, "E03", "", "high")["storey_h"] == [3.6, 4.6]


def test_shops_make_a_shopfront_and_a_long_tenement_front_a_portal():
    assert F.building(_row(shops=2), E05, "mixed", False, None)["ground_floor"] == "shopfront"
    assert F.building(_row(), E05, "mixed", False, None)["ground_floor"] == "portal"
    assert F.building(_row(street_m=6.0), E05, "mixed", False, None)["ground_floor"] != "portal"


def test_ornament_stays_inside_the_era_range():
    for w in ("rich", "mixed", "plain"):
        for bid in range(50):
            o = F.building(_row(building_id=bid), E05, w, True, None)["ornament"]
            assert 1 <= o <= 6


def test_flat_roof_never_gets_tiles():
    p = F.building(_row(roof_shape="flat"), E05, "mixed", False, None)
    assert p["roof_material"] == "bitumen" and p["dormers"] == 0


def test_narrow_palettes_give_one_colour_per_block():
    pal = Palettes(
        [{"code": "E12", "part": "wall", "colors": ["#E0C060", "#80A0C0", "#C08080"], "variation": "narrow"}]
    )
    cols = {pal.pick("E12", "wall", "1", None, b, block=7) for b in range(20)}
    hues = {tuple(round(c / 16) for c in col) for col in cols}
    assert len(hues) == 1  # one base colour (lightness jitter only)


def test_slender_tall_non_residential_buildings_are_towers():
    # a 116 m² gate tower 44 m high gets sparse tower openings and no shopfront or portal
    p = F.building(
        _row(residential=False, eave_h=27.4, ridge_h=44.0, footprint_m2=116.0, shops=1),
        E05,
        "mixed",
        False,
        None,
    )
    assert p["window"] == "tower" and p["ground_floor"] == "plain"
    # a technical tower (the TV tower) gets none; a tall slim tenement stays a tenement
    t = F.building(
        _row(residential=False, typology="T08", ridge_h=216.0, footprint_m2=500.0), E05, "mixed", False, None
    )
    assert t["window"] == "none"
    q = F.building(_row(residential=True, ridge_h=40.0, footprint_m2=200.0), E05, "mixed", False, None)
    assert q["window"] == "rect"
    assert not F.is_tower({"ridge_h": 25.0, "eave_h": 20.0, "footprint_m2": 600.0, "residential": False})


def test_a_strong_tile_red_is_calmed_and_a_measured_one_stays():
    from prague_pipeline.facade.palettes import TILE_SAT, calm_tile

    r, g, b = calm_tile((0xB1, 0x5C, 0x38))
    assert r == 0xB1 and abs((r - b) / r - TILE_SAT) < 0.01 and r > g > b
    assert calm_tile((0x80, 0x61, 0x50)) == (0x80, 0x61, 0x50)


def test_ribbon_windows_only_under_the_flat_roofs_of_functionalism():
    p = {"window": {"shape": "ribbon"}, "roof": {"material": "bitumen"}, "details": ["balcony_continuous"]}
    flat = [
        F.building(_row(building_id=k, era="E08", roof_shape="flat"), p, "mixed", False, None)
        for k in range(60)
    ]
    hip = [
        F.building(_row(building_id=k, era="E08", roof_shape="hipped"), p, "mixed", False, None)
        for k in range(60)
    ]
    assert {f["window"] for f in flat} == {"ribbon"}
    assert {f["window"] for f in hip} == {"rect", "panel"}
    assert {f["roof_material"] for f in hip} == {"tile"}
    long_balcony = [sum(bool(f["kit_bits"] & F.KIT["loggia"]) for f in k) for k in (flat, hip)]
    assert long_balcony[1] < 0.5 * long_balcony[0]
