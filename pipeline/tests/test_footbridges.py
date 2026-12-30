"""Wooden footbridges: which bridges they are, and that they keep railings of their own."""

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from prague_pipeline.areas import DATA_CURATED
from prague_pipeline.pack import footbridges as fb
from prague_pipeline.pack import lines as ln
from prague_pipeline.pack.frame import scene_to_krovak
from prague_pipeline.terrain import Grid


def _ways(**kw):
    n = len(kw["osm_id"])
    base = {"highway": ["path"] * n, "bridge": [True] * n, "width_m": [2.5] * n, "surface": ["wood"] * n}
    return gpd.GeoDataFrame(base | kw)


def test_only_short_wooden_footbridges_are_of_timber():
    line = shapely.LineString([(0, 0), (12, 0)])
    far = shapely.LineString([(0, 0), (90, 0)])
    w = _ways(
        osm_id=["w74172109", "w445462203", "w1", "w2", "w3", "w4"],
        geometry=[line, line, line, far, line, line],
        surface=["wood", "wood", "wood", "wood", "asphalt", None],
    )
    assert fb.wood_class(w, DATA_CURATED).tolist() == [17, 18, 19, 0, 0, 0]


def test_a_wooden_deck_beside_another_bridge_stays_with_it():
    pads = shapely.box([0, 100, 2], [0, 0, 1], [10, 110, 8], [3, 3, 5])
    assert fb.alone(np.arange(3), pads, np.array([17, 19, 0])).tolist() == [False, True, False]


def test_an_unmapped_width_is_no_reason_against_wood():
    line = shapely.LineString([(0, 0), (12, 0)])
    w = _ways(osm_id=["w1", "w2"], geometry=[line, line], width_m=[7.5, 7.5], width_estimate=[True, False])
    assert fb.wood_class(w, DATA_CURATED).tolist() == [19, 0]


def _deck(cls, width):
    return pd.DataFrame(
        {
            "geometry": np.array([shapely.LineString([(0.0, 0.0), (12.0, 0.0)])], dtype=object),
            "kind": [0],
            "cls": [cls],
            "width_m": [width],
            "bridge": [True],
        }
    )


def test_a_small_footbridge_ends_level_with_its_path():
    e, n = scene_to_krovak(np.array([0.0]), np.array([0.0]))
    dem = Grid(np.full((80, 80), 200.0, dtype=np.float32), float(e[0]) - 200, float(n[0]) + 200, 5.0)
    ends = np.array([[0.0, 0.0], [12.0, 0.0]])
    foot, street = _deck(11, 2.0), _deck(5, 7.0)
    assert np.allclose(ln.bridge_heights(foot, dem).heights(0, ends, dem), 200 + fb.FLUSH_M)
    assert np.allclose(ln.bridge_heights(street, dem).heights(0, ends, dem), 200 + ln.BRIDGE_CLEARANCE)


def test_a_bridge_with_bent_handrails_is_wider_than_a_trodden_path():
    d = pd.concat([_deck(11, 2.0), _deck(11, 2.0)], ignore_index=True).assign(wood=[fb.WOOD_BENT, 0])
    assert fb.widen(d)["width_m"].tolist() == [fb.BENT_W_M, 2.0]
