"""Roads under bridge decks (pack/underpass.py).

Synthetic street under a railway embankment: the ground is 200 m, the DTM shows a 4 m hump where the
railway crosses (x within 10 m of 0), and a one-track deck spans the street along z."""

from __future__ import annotations

import numpy as np
import pandas as pd
from shapely.geometry import LineString

from prague_pipeline.pack import bridge_lift, grading, underpass
from prague_pipeline.pack import lines as ln
from prague_pipeline.pack.frame import krovak_to_scene, scene_to_krovak
from prague_pipeline.terrain import Grid

GROUND, HUMP = 200.0, 204.0


def _dem() -> Grid:
    e0, n0 = scene_to_krovak(np.array([-300.0]), np.array([200.0]))
    e1, n1 = scene_to_krovak(np.array([300.0]), np.array([-200.0]))
    w, s = float(min(e0[0], e1[0])) - 50, float(min(n0[0], n1[0])) - 50
    ea, no = float(max(e0[0], e1[0])) + 50, float(max(n0[0], n1[0])) + 50
    cols, rows = int((ea - w) / 5), int((no - s) / 5)
    E, N = np.meshgrid(w + (np.arange(cols) + 0.5) * 5, no - (np.arange(rows) + 0.5) * 5)
    x, _ = krovak_to_scene(E.ravel(), N.ravel())
    h = np.where(np.abs(x) < 10.0, HUMP, GROUND)
    return Grid(h.reshape(rows, cols).astype(np.float32), w, no, 5.0)


def _lines() -> pd.DataFrame:
    rows = [
        ([(-150.0, 0.0), (150.0, 0.0)], ln.KIND_ROAD, 5, False, True, 7.5),  # the street
        ([(0.0, -12.0), (0.0, 12.0)], ln.KIND_RAIL, 1, True, False, 4.0),  # the railway deck over it
        ([(0.0, -80.0), (0.0, -12.0)], ln.KIND_RAIL, 1, False, False, 3.2),
        ([(0.0, 12.0), (0.0, 80.0)], ln.KIND_RAIL, 1, False, False, 3.2),
    ]
    return pd.DataFrame(
        {
            "geometry": [LineString(r[0]) for r in rows],
            "kind": [r[1] for r in rows],
            "cls": [r[2] for r in rows],
            "bridge": [r[3] for r in rows],
            "drivable": [r[4] for r in rows],
            "width_m": [r[5] for r in rows],
            "layer": [1 if r[3] else 0 for r in rows],
        }
    )


def test_a_street_runs_straight_under_a_deck_and_the_deck_clears_a_van():
    dem, df = _dem(), _lines()
    P = grading.profiles(df, dem)
    bh = ln.bridge_heights(df, dem)
    road = int(np.flatnonzero(~P.rail)[0])
    at0 = float(grading.profile_height(P, np.array([road]), np.array([150.0]))[0])
    assert at0 > GROUND + 2  # the graded street follows the DTM hump
    counts = underpass.lower_roads_under_decks(P, df, bh, dem)
    at = float(grading.profile_height(P, np.array([road]), np.array([150.0]))[0])
    assert counts["underpass_roads"] == 1
    assert abs(at - GROUND) < 0.3
    deck = float(bh.heights(1, np.array([[0.0, 0.0]]), dem)[0]) + ln.DECK_LIFT_M
    assert deck - bridge_lift.DECK_DEPTH_M - at < underpass.VEHICLE_CLEARANCE_M  # a van hits the slab
    counts = underpass.road_clearance(P, df, bh, dem)
    # the crossing is 12 m from the deck's land ends: the road dips under it, the deck stays pinned
    assert counts["road_clearance_lowered"] == 1
    assert counts["road_clearance_groups"] == 0
    deck2 = float(bh.heights(1, np.array([[0.0, 0.0]]), dem)[0]) + ln.DECK_LIFT_M
    assert abs(deck2 - deck) < 1e-6
    at = float(grading.profile_height(P, np.array([road]), np.array([150.0]))[0])
    assert deck - bridge_lift.DECK_DEPTH_M - at >= underpass.VEHICLE_CLEARANCE_M - 0.05
    far = float(grading.profile_height(P, np.array([road]), np.array([100.0]))[0])
    assert abs(far - GROUND) < 0.3  # 50 m away the street is back on its own profile


def test_clearance_is_added_to_an_earlier_one():
    bh = ln.bridge_heights(_lines(), _dem())
    gid = int(bh.group[1])
    p = np.array([[0.0, 0.0]])
    bridge_lift.merge_clear(bh, gid, p, np.array([1.0]))
    bridge_lift.merge_clear(bh, gid, p, np.array([0.5]))
    assert abs(float(bridge_lift.clearance_profile(p, *bh.clear[gid])[0]) - 1.5) < 1e-6
