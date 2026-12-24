"""A named front stands on the ground before it, not on the lowest ground of its building (foot.py)."""

import numpy as np
import shapely

from prague_pipeline.landmarks.foot import SINK_M, lift


def _front(**more):
    line = {"x0": 0.0, "z0": 0.0, "x1": 40.0, "z1": 0.0, "nx": 0.0, "nz": -1.0}
    return {"type": "facade", "y0": 0.0, "eave": 15.0} | line | more


def _roof(h: float):
    face = shapely.force_3d(shapely.Polygon([(-5, 25), (45, 25), (45, -1), (-5, -1)]), h)
    return np.array([face], dtype=object), np.array([0, 1])


def test_front_on_a_slope_rises_to_the_street_with_its_top():
    p = _front()
    by = lift(p, lambda x, z: 10.0, _roof(30.0), 0)
    assert by == 10 - SINK_M and p["y0"] == 10 - SINK_M
    assert p["y0"] + p["eave"] == 25.0


def test_its_top_stops_at_the_walls_top():
    p = _front()
    lift(p, lambda x, z: 10.0, _roof(20.0), 0)
    assert p["y0"] + p["eave"] == 20.0


def test_a_front_on_level_ground_or_above_a_lower_part_stays():
    for p, g in ((_front(), 1.0), (_front(base=12.0), 10.0)):
        before = dict(p)
        assert lift(p, lambda x, z, g=g: g, _roof(30.0), 0) == 0.0
        assert p == before
