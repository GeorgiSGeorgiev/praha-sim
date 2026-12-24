"""Barriers between a signal's street and the ground beside it (pack/signal_walls.py)."""

import numpy as np
import shapely

from prague_pipeline.pack import signal_walls


def test_a_bank_beside_the_street_is_a_barrier_and_a_gentle_hill_is_none():
    node = np.array([[0.0, 0.0], [5000.0, 0.0]])
    lit = np.array([True, False])

    def ground(x, z):
        # a street climbing 8 %, and at z = 10 a bank dropping 3 m over 5 m
        return 0.08 * np.asarray(x) - 3.0 * np.clip((np.asarray(z) - 10) / 5, 0, 1)

    got = shapely.union_all([shapely.LineString(p) for p in signal_walls.steep(node, lit, ground)])
    assert shapely.LineString([(0, 0), (3, 20)]).intersects(got)
    assert not shapely.LineString([(-30, 0), (30, 8)]).intersects(got)
    assert got.bounds[2] < 100  # nothing round a junction without signals


def test_no_signals_no_barriers():
    assert signal_walls.steep(np.zeros((1, 2)), np.array([False]), lambda x, z: x) == []
