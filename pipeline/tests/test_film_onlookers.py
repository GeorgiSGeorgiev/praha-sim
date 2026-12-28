"""The places people look on from at a film set (pack/film_sets.py)."""

import numpy as np
import shapely

from prague_pipeline.pack import film_sets


def test_onlookers_stand_apart_and_many_places_are_quick():
    s = np.random.default_rng(1).random((20000, 2)) * 60 - 30
    kept = shapely.points(film_sets._apart(s, 0.55))
    tree = shapely.STRtree(kept)
    assert len(tree.query(kept, predicate="dwithin", distance=0.55)[0]) == len(kept)
    # whoever is left out has somebody that near
    assert (tree.query_nearest(shapely.points(s), return_distance=True)[1] <= 0.55).all()
    assert film_sets._apart(s[:0], 0.55).shape == (0, 2)
