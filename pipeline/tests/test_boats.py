"""Boats keep to the water, clear of banks, islands and weirs (pack/boats.py)."""

import numpy as np
import pytest
import shapely

from prague_pipeline.pack import boats
from prague_pipeline.pack.boats import River, hull, keep_right, moor, route

LOCK = {"id": "k", "points": [[0, 200], [0, 300]], "half_m": 5.5, "wait_s": 60}


@pytest.fixture(scope="module")
def river():
    """A river 100 m wide and 600 long, an island in it, a weir across the west arm and a lock in the east."""
    west = shapely.box(-90, 0, 30, 600)
    island = shapely.box(-20, 180, -6, 320)
    wall = shapely.box(6, 180, 30, 320)
    weir = shapely.LineString([(-90, 250), (-20, 250)]).buffer(3)
    return River(west - island - wall, [weir], {(-1, 0): [(west, 181.0)], (0, 0): [(west, 181.0)]})


def _way(r, river, **more):
    return route(river, {"id": "a", "way": "there-and-back", "beam": 9, "stop_s": 30, **more}, [LOCK])


def test_the_way_goes_through_the_lock_and_not_over_the_weir(river):
    r = _way(None, river, points=[[-30, 60], [0, 200], [0, 300], [-30, 540]])
    p = np.reshape(r["p"], (-1, 2))
    assert len(r["locks"]) == 2  # there and back
    assert river.clearance(p[:, 0], p[:, 1]).min() >= 4.5
    assert np.hypot(*(p[0] - p[-1])) < 1  # closed
    assert set(r["y"]) == {181.0}


def test_no_way_is_an_error_not_a_hop(river):
    with pytest.raises(ValueError, match="no way"):
        river.way((-60, 60), (-60, 540), 14.0)


def test_boats_keep_right(river):
    p = np.column_stack([np.full(20, -30.0), np.linspace(20, 160, 20)])
    q = keep_right(river, p, 5.0)
    assert q[10, 0] < -35 and q[30, 0] > -25  # south on the west side (its right), north on the east


def test_a_moored_boat_lies_along_the_bank(river):
    x, z, a = moor(river, (-90, 100), 40, 8, [])
    assert abs(np.sin(a)) == pytest.approx(1, abs=0.01)
    h = hull(x, z, a, 40, 8)
    assert river.free.covers(h) and h.distance(shapely.LineString([(-90, 0), (-90, 200)])) < 2


def test_the_piers_of_charles_bridge():
    bridge = boats._yaml("landmark_models.H.yaml")[0]
    piers = boats.bridge_piers(bridge)
    assert 13 <= len(piers) <= 17
    gaps = [piers[i].distance(piers[i + 1]) for i in range(len(piers) - 1)]
    assert min(gaps) > 10
