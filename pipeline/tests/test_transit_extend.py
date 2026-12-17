"""Tram shapes continued along the tracks past their ends (transit/extend.py)."""

import numpy as np
import shapely

from prague_pipeline.transit.extend import TrackWalker, extend_shape
from prague_pipeline.transit.snap import LineIndex


def _index(*lines: list[tuple[float, float]]) -> LineIndex:
    return LineIndex(np.array([shapely.linestrings(np.array(c, dtype=float)) for c in lines], dtype=object))


def test_runs_on_past_both_ends_along_the_track():
    # a straight track 0..1000 m; the shape covers 300..600
    w = TrackWalker(_index([(0, 0), (500, 0)], [(500, 0), (1000, 0)]))
    xy = np.array([[300.0, 0.0], [600.0, 0.0]])
    ext, lead = extend_shape(xy, w, 200.0)
    assert lead == 200.0
    assert np.allclose(ext[0], [100, 0]) and np.allclose(ext[-1], [800, 0])


def test_takes_the_straightest_way_and_stops_at_a_sharp_turn():
    # at x=500 the track splits: on straight to 900, or a right angle up; past 900 only a hairpin back
    w = TrackWalker(
        _index([(0, 0), (500, 0)], [(500, 0), (900, 0)], [(500, 0), (500, 400)], [(900, 0), (850, 5)])
    )
    xy = np.array([[100.0, 0.0], [300.0, 0.0]])
    ext, _ = extend_shape(xy, w, 1000.0)
    assert np.allclose(ext[-1], [900, 0])  # straight on, and no hairpin


def test_no_track_no_extension():
    w = TrackWalker(_index([(0, 50), (500, 50)]))
    xy = np.array([[100.0, 0.0], [300.0, 0.0]])
    ext, lead = extend_shape(xy, w, 200.0)
    assert lead == 0.0 and len(ext) == 2
