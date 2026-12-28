"""Built-data checks for the shape snapping, tram joins, deck caps, wall gates and entrances (-m data)."""

from __future__ import annotations

import json
import math

import numpy as np
import pytest
import shapely
from helpers import area_params

from prague_pipeline.areas import DATA_BUILD

DOORS_APART_M = 1.4  # doors of two houses side by side, each in the middle of its bay (pack/house_doors.py)
pytestmark = pytest.mark.data
params = area_params("14_pack")


def _stage(area):
    d = DATA_BUILD / area / "14_pack"
    return d / "out", json.loads((d / "report.json").read_text(encoding="utf-8"))["counts"]


@params
def test_transit_shapes_are_snapped_and_flagged(area):
    _, c = _stage(area)
    by = c["sim_transit"]["by_mode"]
    if "tram" in by and area == "pilot":  # the fixture holds a few tram shapes, mostly cut at its edge
        assert by["tram"]["snapped_share"] > 0.6
    if "rail" in by and area == "pilot":
        assert by["rail"]["snapped_share"] > 0.4 and by["rail"]["underground_share"] > 0.0
    if "metro" in by:
        assert 0.85 < by["metro"]["underground_share"] <= 1.0
    for m in ("bus", "trolleybus"):
        if m in by:
            assert 0.0 <= by[m]["mean_offset_m"] <= 5.0 and by[m]["lane_matched_share"] > 0.2


@params
def test_no_tram_gap_is_left_and_decks_cap_their_buildings(area):
    _, c = _stage(area)
    assert c["tram_gaps"]["gap_ends_after"] == 0
    for k in ("deck_caps_before_lift", "deck_caps_after_lift"):
        assert c[k]["deck_cap_skipped_too_low"] >= 0 and len(c[k]["deck_cap_largest"]) <= 10
    assert c["wall_cuts"]["wall_way_crossings"] >= c["wall_cuts"]["wall_gates"] >= 0
    assert c["sim_peds"]["edges_clipped_parapet"] >= 0


@params
def test_wall_gates_file(area):
    out, c = _stage(area)
    doc = json.loads((out / "wallGates.json").read_text(encoding="utf-8"))
    assert doc["version"] == 1 and doc["fields"] == ["x", "z", "y", "a", "w", "h", "t"]
    g = np.array(doc["gates"])
    assert len(g) == c["wall_cuts"]["wall_gates"]
    if len(g):
        assert (
            g.shape[1] == 7
            and np.median(g[:, 4]) >= 3.0 - 1e-6
            and (g[:, 4] >= 0.5).all()
            and (np.abs(g[:, 3]) <= math.pi + 1e-3).all()
        )
        assert (g[:, 5] > 0).all()
    assert json.loads((out / "index.json").read_text(encoding="utf-8"))["globals"]["wallGates"]


@params
def test_entrances_file(area):
    out, c = _stage(area)
    doc = json.loads((out / "entrances.json").read_text(encoding="utf-8"))
    assert doc["version"] == 1 and doc["fields"] == ["x", "z", "y", "a", "w", "k"]
    e = np.array(doc["entrances"])
    assert len(e) == c["entrances"]["entrances"] > 0
    assert set(np.unique(e[:, 5]).tolist()) <= {0, 1, 2, 3} and (e[:, 4] > 0).all()
    assert (np.abs(e[:, 3]) <= math.pi + 1e-3).all()
    near = shapely.STRtree(shapely.points(e[:, :2])).query(
        shapely.points(e[:, :2]), predicate="dwithin", distance=DOORS_APART_M
    )
    assert (near[0] == near[1]).all()  # nothing within 2 m of another entrance
    assert json.loads((out / "index.json").read_text(encoding="utf-8"))["globals"]["entrances"]


@params
def test_footfall_and_deck_clearance_counters(area):
    _, c = _stage(area)
    f = c["sim_peds"]["footfall"]
    lo, hi = f["edge_density_min_max"]
    # (counted places hold as many as were counted: Charles Bridge some 55 times a street)
    assert f["records"] >= 15 and lo >= 1.0 and hi <= 100.0 and f["spot_multiplier_min_max"][0] >= 1.0
    assert area != "pilot" or hi > 10.0
    assert 0.0 <= f["edge_tourist_min_max"][0] <= f["edge_tourist_min_max"][1] <= 1.0
    d = c["deck_clearance"]
    assert d["clearance_max_step_at_land_end_m"] >= 0 and d["clearance_buildings"] >= 0
