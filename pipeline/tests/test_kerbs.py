import json

import numpy as np
import shapely

from prague_pipeline.pack import kerbs


def test_only_what_stands_beside_the_kerb_is_kept():
    street = np.array([shapely.LineString([(0, 0), (50, 0)])], dtype=object)
    one = np.array([1])
    strip = kerbs.bands(street, one, one, np.array([False]))
    house = np.array([shapely.box(10, 4, 20, 14), shapely.box(10, 30, 20, 40)], dtype=object)
    trees = np.array([(30.0, -5.0), (30.0, -9.0)])
    walls = np.array([(0.0, -6.0, 50.0, -6.0), (0.0, -20.0, 50.0, -20.0)])
    doc, n = kerbs.build(strip, house, walls, trees)
    doc = json.loads(doc)
    assert (n["houses"], n["walls"], n["trees"]) == (1, 1, 1)
    assert doc["trees"] == [300, -50]
    assert doc["walls"][1] in ([0, -60, 500, 0], [500, -60, -500, 0])
