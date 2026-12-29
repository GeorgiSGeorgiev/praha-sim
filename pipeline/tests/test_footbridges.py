"""Wooden footbridges: which bridges they are, and that they keep railings of their own."""

import geopandas as gpd
import numpy as np
import shapely

from prague_pipeline.areas import DATA_CURATED
from prague_pipeline.pack import footbridges as fb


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
