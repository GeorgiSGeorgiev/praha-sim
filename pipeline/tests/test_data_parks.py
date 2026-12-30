"""The parks and waters as built (user 2026-12-29): no sheet of water in the air, trees where trees are, the
things of the playgrounds."""

import json

import pytest

from prague_pipeline.areas import DATA_BUILD, WEB_DATA

pytestmark = pytest.mark.data


def _counts(stage: str) -> dict:
    f = DATA_BUILD / "pilot" / stage / "report.json"
    if not f.exists():
        pytest.skip(f"{stage} not built")
    return json.loads(f.read_text(encoding="utf-8"))["counts"]


def test_no_water_hangs_over_the_ground_beside_it():
    c = _counts("14_pack")
    if "water_floating" not in c:
        pytest.skip("packed before")
    assert c["water_floating"] == []


def test_lamps_and_trees_do_not_share_a_place():
    c = _counts("14_pack").get("trees_at_lamps")
    if c is None:
        pytest.skip("packed before")
    assert c["crowns_cut_back"] + c["crowns_raised"] > 0


def test_the_parks_have_their_things():
    f = WEB_DATA / "furniture.json"
    if not f.exists():
        pytest.skip("not packed")
    d = json.loads(f.read_text(encoding="utf-8"))
    if "play" not in d:
        pytest.skip("packed before")
    kinds = [r[4] for r in d["play"]]
    assert min(kinds.count(k) for k in range(8)) > 0
    assert kinds.count(0) > 40  # drinking fountains


def test_no_tree_stands_in_the_water():
    c = _counts("14_pack")
    if "trees_in_water" not in c:
        pytest.skip("packed before the rule")
    assert c["trees_in_water"]["left_out"] < 400


def test_wooden_footbridges_are_drawn_of_wood():
    """5 were, because an unmapped width counted as a street's; 43 are, the others are longer (2026-12-30)."""
    c = _counts("14_pack")
    assert c["wooden_bridges"] > 35


def test_no_second_railing_on_a_small_footbridge():
    c = _counts("17_gardens")
    if "railings_at_footbridges_m" not in c:
        pytest.skip("built before")
    assert c["railings_at_footbridges_m"] > 0
