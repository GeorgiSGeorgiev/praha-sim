"""What a building is (stage 13_use) and how it is drawn: no rule takes a home for a tank on one weak sign."""

import numpy as np
import pandas as pd
import pytest
import shapely

from prague_pipeline.facade import plain
from prague_pipeline.landmarks import works
from prague_pipeline.usage import corrections, evidence, report, rules

FLAGS = ["record", "tag", "small", "by_house", *rules.TECH_SIGNS, *rules.HOME_SIGNS]


def decide(**signs) -> pd.Series:
    row = {k: False for k in FLAGS} | {"recorded": -1, "tag_kind": "", "area": 120.0, "height": 9.0} | signs
    return rules.decide(pd.DataFrame([row])).iloc[0]


def test_nothing_known_keeps_its_look():
    got = decide()
    assert (got["class"], got["look"]) == ("uncertain", "")


@pytest.mark.parametrize("sign", list(rules.TECH_SIGNS))
def test_one_weak_sign_never_makes_a_tank(sign):
    got = decide(**{sign: True})
    assert got["class"] == "uncertain"
    assert got["look"] == ""


def test_two_signs_of_one_family_are_one_sign():
    assert decide(round=True, lobes=True)["class"] == "uncertain"


def test_round_in_a_plant_is_a_blank_tank():
    got = decide(round=True, site_plant=True, area=400.0)
    assert (got["class"], got["kind"], got["look"]) == ("technical", "tank", "blank")
    assert got["estimated"]


@pytest.mark.parametrize("sign", sorted(rules.HOME_STRONG))
def test_a_strong_sign_of_a_home_forbids_technical(sign):
    # a caretaker's house or an old villa inside a works
    got = decide(site_plant=True, vast=True, round=True, **{sign: True})
    assert got["class"] != "technical"
    assert got["look"] == ""


def test_the_record_decides():
    assert decide(recorded=rules.HOME, record=True, round=True, site_plant=True)["class"] == "home"


def test_a_school_in_a_former_factory_is_no_hall():
    code = min(evidence.TECH_CODES)
    b = pd.DataFrame(
        {"use_code": [code, code, code], "osm_building": ["school", "warehouse", None], "flats": 0}
    ).assign(building_id=[1, 2, 3])
    pois = pd.DataFrame({"building_id": pd.Series(dtype=int), "category": pd.Series(dtype=str)})
    got = evidence.recorded(b, pois, np.array(["", "", ""], dtype=object))
    assert [rules.CLASSES[c] for c in got] == ["other", "technical", "technical"]


def test_a_recorded_water_tower_keeps_its_windows():
    got = decide(recorded=rules.TECHNICAL, record=True, tag_kind="tower", slender=True, height=40.0)
    assert (got["class"], got["look"]) == ("technical", "")


def test_a_row_of_garages_is_no_plant():
    got = decide(site_works=True, twins=True, small=True, area=18.0, height=2.8)
    assert got["class"] == "outbuilding"


def test_only_a_low_box_beside_a_house_is_drawn_as_a_shed():
    box = {"small": True, "by_house": True, "area": 30.0}
    assert decide(**box, height=2.6)["look"] == "shed"
    assert decide(**box, height=5.3)["look"] == ""


def test_an_annex_of_a_house_keeps_its_look():
    got = decide(small=True, by_house=True, part_of_home=True, area=20.0, height=3.0)
    assert (got["class"], got["confidence"], got["look"]) == ("outbuilding", "low", "")


@pytest.mark.parametrize(("look", "window"), [("blank", "none"), ("hall", "gates"), ("shed", "door")])
def test_plain_walls_have_no_storeys_nor_ornament(look, window):
    p, wall = plain.walls({"floors": 5, "ornament": 3, "kit_bits": 7}, look, "tank", 42, 300.0, 12.0)
    assert (p["floors"], p["ornament"], p["kit_bits"], p["window"]) == (1, 0, 0, window)
    assert wall.startswith("#")


def test_plain_walls_never_replace_facts():
    assert not plain.fits("blank", "E08", True, {"wall": "#FFFFFF"})
    assert not plain.fits("", "E08", True, None)


def test_a_correction_by_hand_is_checked():
    good = {"class": "technical", "kind": "tank", "location": {"lat": 50.1, "lon": 14.4}}
    assert corrections.check(good) == []
    assert corrections.check(good | {"class": "castle"})
    assert corrections.check(good | {"location": {}})


TANK = {"at": [0, 0], "r": 10, "eave": 12, "top": 16, "roof": "hub", "wall": "#808080"}
PART = {"type": "works", "measured": "test", "tanks": [TANK]}


def test_works_are_checked():
    assert works.check(PART, 0) == []
    assert works.check({"type": "works", "tanks": [TANK]}, 0)  # neither measured nor estimated
    assert works.check(PART | {"tanks": [TANK | {"roof": "gabled"}]}, 0)
    assert works.check(PART | {"cameras": [{"at": [0, 0]}]}, 0)  # no key for anything of security


def test_works_stand_on_the_ground_where_they_are():
    part = PART | {
        "pipes": [{"line": [[0, 20, 3], [40, 20, 3], [40, 60, 3]], "d": 0.8}],
        "basins": [{"at": [100, 0], "r": 21, "bridge": 0}],
        "containers": [{"at": [50, 0], "az": 0, "colour": "#3E78B2"}],
    }
    p = works.works(part, 0, 0)
    works.place(p, lambda x, _z: 100 + 0.1 * x, 100.0)
    w = p["works"]
    assert w["tanks"][0]["y"] == pytest.approx(100, abs=0.5)
    assert w["containers"][0]["y"] == pytest.approx(105)
    assert w["basins"][0]["y"] >= 100 + 0.1 * 110  # over the ground it covers, but for its highest edge
    pipe = np.array(w["pipes"][0]["line"])
    assert np.allclose(pipe[:, 2], 103 + 0.1 * pipe[:, 0], atol=0.2)
    assert len(pipe) > 3  # its corner is a bend
    assert w["pipes"][0]["posts"]


def test_works_hide_only_what_they_replace():
    p = works.works(PART | {"containers": [{"at": [80, 0], "az": 0, "colour": "#3E78B2"}]}, 0, 0)
    area = works.outline(p)
    assert area.contains(shapely.Point(0, 0))
    assert not area.contains(shapely.Point(80, 0))


def test_the_map_shows_the_changed_ones_on_top():
    x, z = np.array([10.0, 12.0, 900.0]), np.array([20.0, 20.0, 500.0])
    img, corner = report.draw(
        x, z, np.full(3, 900.0), np.array(["blank", "other", "uncertain"], dtype=object)
    )
    assert corner == [0.0, 0.0]
    assert tuple(img[2, 1]) == report.COLOURS["blank"]
    assert tuple(img[62, 112]) == report.COLOURS["uncertain"]
