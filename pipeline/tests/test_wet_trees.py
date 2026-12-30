"""Trees and the drawn water (pack/wet_trees.py)."""

import numpy as np
import shapely

from prague_pipeline.pack import wet_trees


def test_single_trees_leave_the_water_and_a_grove_in_it_is_an_islet():
    river = np.array([shapely.box(0, 0, 400, 100)], dtype=object)
    land = np.array([shapely.box(100, 40, 160, 60), shapely.box(-50, -50, 400, 0)], dtype=object)
    grove = [[110 + 8 * i, 50, 15, 0, 9] for i in range(5)]
    arr = np.array([*grove, [300, 50, 15, 0, 9], [200, 1.5, 12, 0, 8], [50, -5, 12, 0, 8]], float)
    isles = wet_trees.islets(river, land, arr[:, :2], arr[:, 4])
    assert len(isles) == 1 and 300 < shapely.area(isles[0]) < 1200
    wb = wet_trees.with_islets(river, isles, 20.0)
    out, n = wet_trees.clear(arr, wb)
    assert n == {"moved": 1, "left_out": 1} and len(out) == 7
    assert not shapely.STRtree(wb).query(shapely.points(out[:, :2]), predicate="within").size
    assert out[5, 1] < 0  # the one at the shore stands on the bank


def test_trees_in_water_without_any_land_are_no_islet():
    river = np.array([shapely.box(0, 0, 400, 100)], dtype=object)
    arr = np.array([[110 + 8 * i, 50, 15, 0, 9] for i in range(5)], float)
    far = np.array([shapely.box(0, 200, 10, 210)], dtype=object)
    assert not len(wet_trees.islets(river, far, arr[:, :2], arr[:, 4]))
