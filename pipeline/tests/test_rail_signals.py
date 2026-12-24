import numpy as np

from prague_pipeline.pack.rail_signals import ASIDE_M, place


def test_stands_right_of_the_track_facing_its_trains():
    track = np.array([[0.0, 0.0], [100.0, 0.0]])  # to the east
    rows, kept = place(
        np.array([[50.0, 0.0], [50.0, 0.0]]), np.array([True, False]), [track], np.array([True])
    )
    assert kept.all()
    # going east the right is south (z grows south); going west it is north
    np.testing.assert_allclose(rows[0], (50, ASIDE_M, 90))
    np.testing.assert_allclose(rows[1], (50, -ASIDE_M, 270))


def test_none_on_bridges_or_off_the_track():
    track = np.array([[0.0, 0.0], [100.0, 0.0]])
    _, kept = place(np.array([[50.0, 0.0]]), np.array([True]), [track], np.array([False]))
    assert not kept.any()
    _, kept = place(np.array([[50.0, 4.0]]), np.array([True]), [track], np.array([True]))
    assert not kept.any()
