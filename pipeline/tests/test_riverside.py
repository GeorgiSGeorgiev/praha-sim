"""River walls out of the terrain (landmarks/riverside.py)."""

import numpy as np

from prague_pipeline.landmarks import riverside as rs


def _bank(x, z):
    """A quay at 100 m, a slope of 8 m from x = 5 to 11, the street above; the river west of x = -12."""
    return np.where(np.asarray(x) < -12, 99.0, 100.0 + np.clip((np.asarray(x) - 5) / 6, 0, 1) * 8)


def test_the_wall_stands_at_the_foot_of_the_slope_and_ends_at_the_street():
    # the way goes south: the street (east) is to its left
    runs = rs.trace(_bank, (3.0, -40.0), (3.0, 40.0))
    assert len(runs) == 1
    r = np.array(runs[0])
    assert np.all((r[:, 0] > 4.0) & (r[:, 0] < 5.6))
    assert np.allclose(r[:, 2], 100.0, atol=0.6)
    assert np.allclose(r[:, 3], 108.0, atol=0.8)
    assert np.all(r[:, 0] + r[:, 4] > 10.0)
    w = rs.on_wall(runs, 0.0, 5.0)
    assert w["nx"] < -0.99 and abs(w["z"] - 5.0) < 0.2


def test_flat_ground_has_no_wall():
    assert rs.trace(lambda x, z: np.full(np.shape(x), 100.0), (0.0, 0.0), (0.0, 60.0)) == []
