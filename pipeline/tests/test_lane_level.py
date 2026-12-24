"""Cars keep to their street where a lane lies over the edge of a retaining wall (pack/lane_level.py)."""

import numpy as np

from prague_pipeline.pack import lane_level
from prague_pipeline.pack.sim_heights import DRAPE


def _street(drop):
    """An 80 m street along x; right of z = 2 the drawn ground lies 5 m lower between x = 30 and 50."""

    def ground(x, z):
        return np.where((z > 2) & (x > 30) & (x < 50), 200.0 - drop, 200.0)

    polys = [np.array([[0.0, 0.0], [80.0, 0.0]])]
    ys = [np.full(2, DRAPE, dtype=np.uint16)]
    vfs = [np.zeros(2, dtype=np.uint8)]
    n = lane_level.level(polys, ys, vfs, np.array([2]), np.array([False]), ground)
    return polys[0], ys[0], vfs[0], n


def test_a_lane_over_an_edge_gets_the_streets_height():
    p, y, f, n = _street(5.0)
    on = y != DRAPE
    assert n["edges"] == 1 and len(p) == len(y) == len(f)
    assert p[on, 0].min() <= 30 and p[on, 0].max() >= 50
    assert not on[0] and not on[-1] and len(set(y[on].tolist())) == 1


def test_a_street_on_even_ground_stays_as_it_is():
    p, y, _, n = _street(0.3)
    assert n["edges"] == 0 and len(p) == 2 and (y == DRAPE).all()


def test_heights_a_street_has_already_lead_the_new_ones():
    """New vertices between two bridge heights took the ground under the bridge (-532, 1608)."""

    def ground(x, z):
        return np.where(x > 20, 190.0, 200.0)

    polys = [np.array([[0.0, 0.0], [20.0, 0.0], [40.0, 0.0], [80.0, 0.0]])]
    ys = [np.array([DRAPE, 5000, 5000, DRAPE], dtype=np.uint16)]  # 200 m from x = 20 to 40
    vfs = [np.zeros(4, dtype=np.uint8)]
    lane_level.level(polys, ys, vfs, np.array([2]), np.array([False]), ground)
    x, y = polys[0][:, 0], ys[0]
    assert len(x) > 4
    assert (y[(x >= 20) & (x <= 40)] == 5000).all()
    on = y != DRAPE
    assert (np.abs(np.diff(y[on].astype(int))) / np.maximum(np.diff(x[on]), 0.3) <= 150).all()


def test_a_street_onto_a_bridge_does_not_lean_down_the_quay_wall():
    """The ground falls 10 m two metres before the bridge's end (Palackého most, -528, 1607)."""

    def ground(x, z):
        return np.where(x > 8, 188.0, 198.0)

    polys = [np.array([[0.0, 0.0], [2.0, 0.0], [9.5, 0.0], [12.5, 0.0]])]
    ys = [np.array([DRAPE, DRAPE, 4800, 4810], dtype=np.uint16)]
    vfs = [np.zeros(4, dtype=np.uint8)]
    lane_level.level(polys, ys, vfs, np.array([2]), np.array([False]), ground)
    y = ys[0][ys[0] != DRAPE]
    assert len(y) > 4 and y.min() >= 4780 and y.max() <= 4840
