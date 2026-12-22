"""Road tunnel heights along the tubes (pack/tunnel_graph.py)."""

import numpy as np
import shapely

from prague_pipeline.pack.tunnel_graph import solve


def _flat(q):
    return np.full(len(q), 300.0)


def test_height_changes_evenly_between_the_mouths_and_a_ramp_joins_where_it_meets():
    main = shapely.LineString([(0, 0), (1000, 0)])
    ramp = shapely.LineString([(500, 0), (500, 100)])  # joins the main tube in the middle of its way
    way, loose = solve(
        [main, ramp], np.array([[0, 0], [1000, 0], [500, 100]]), np.array([200.0, 260.0, 235.0]), _flat
    )
    assert loose == 0
    (s, h), (rs, rh) = way
    assert np.isclose(np.interp([0, 1000], s, h), [200, 260]).all()
    assert np.isclose(np.interp(500, s, h), rh[0]) and np.isclose(rh[-1], 235)
    assert 230 < rh[0] < 235  # between the main tube's middle and the ramp's mouth


def test_an_end_with_no_known_mouth_is_at_the_ground():
    way, loose = solve([shapely.LineString([(0, 0), (800, 0)])], np.array([[0, 0]]), np.array([230.0]), _flat)
    assert loose == 1
    assert np.isclose(way[0][1][-1], 300)
