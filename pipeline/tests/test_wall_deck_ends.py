"""A wall that a bridge ends just in front of stands at the bridge's end (pack/wall_deck_ends.py)."""

import numpy as np

from prague_pipeline.pack.step_core import Step
from prague_pipeline.pack.wall_deck_ends import EASE_M, PAST_M, settle

X = np.arange(0.0, 60.0, 10.0)


def wall(source="lines"):
    return Step(np.column_stack([X, np.zeros(6)]), np.full(6, 10.0), np.full(6, 4.0), source)


def at(st, x):
    return float(np.interp(x, st.xz[:, 0], st.xz[:, 1]))


def test_moves_to_the_deck_ends_and_eases_back():
    # the upper side is on the left (z > 0), the low side at z < 0
    steps = [wall()]
    assert len(settle(steps, np.array([[23.0, -0.4], [28.0, -0.9]]))) == 1
    st = steps[0]
    assert np.isclose(at(st, 28), -0.9 - PAST_M)
    assert at(st, 23) <= -0.4 - PAST_M
    assert np.isclose(at(st, 28 + EASE_M), 0, atol=1e-6)
    assert np.allclose([st.xz[0, 1], st.xz[-1, 1]], 0)
    assert np.allclose(st.top, 10) and np.allclose(st.bottom, 4)
    assert (np.diff(st.xz[:, 0]) > 0).all()


def test_leaves_others_alone():
    for e in ([23.0, 0.6], [23.0, -3.0], [-0.7, -0.3], [70.0, 0.0]):
        steps = [wall()]
        assert settle(steps, np.array([e])) == []
        assert np.allclose(steps[0].xz[:, 1], 0)


def test_leaves_the_walls_of_a_tunnel():
    # moved at (-319, -710), an approach wall raised the ground 2.4 m over the street above the tube
    for source in ("portal", "approach"):
        steps = [wall(source)]
        assert settle(steps, np.array([[23.0, -0.4]])) == []
        assert np.allclose(steps[0].xz[:, 1], 0)
