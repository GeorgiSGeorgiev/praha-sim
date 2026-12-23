"""Walls beside tunnel approaches hold up the street next to them and meet the walls that come to them."""

from types import SimpleNamespace

import numpy as np
import shapely

from prague_pipeline.pack.approach_joins import beside_level, join, over_tubes
from prague_pipeline.pack.grading_base import Profiles
from prague_pipeline.pack.step_core import Step


def _profiles(xz, h):
    g = np.array([shapely.LineString(xz)], dtype=object)
    n = len(h)
    return Profiles(
        g,
        np.array([3.0]),
        np.array([0]),
        np.array([n]),
        shapely.length(g),
        np.array(h, float),
        shapely.STRtree(g),
    )


def test_level_of_the_street_beside():
    P = _profiles([(0, 8), (40, 8)], [220.0] * 11)
    x, z = np.array([10.0, 20.0]), np.zeros(2)
    up, down = np.ones(2), -np.ones(2)
    assert np.allclose(beside_level(P, x, z, np.zeros(2), up, np.full(2, 212.0)), 220)
    assert np.isnan(beside_level(P, x, z, np.zeros(2), down, np.full(2, 212.0))).all()  # its other side
    assert np.isnan(beside_level(P, x, z, np.zeros(2), up, np.full(2, 200.0))).all()  # a bridge over it


def _step(a, b, source, top=220.0, low=212.0):
    return Step(np.array([a, b], float), np.full(2, top), np.full(2, low), source)


def test_a_wall_reaches_the_tunnel_unless_a_way_is_between():
    wall, mouth = _step((0, 0), (20, 0), "lines"), _step((27, 0), (40, 0), "approach")
    far = np.array([shapely.LineString([(0, 50), (50, 50)])], dtype=object)
    got = join([wall, mouth], [], far)
    assert len(got) == 1
    assert np.allclose(got[0].xz[0], (20, 0)) and np.allclose(got[0].xz[-1], (27, 0))
    assert not join([wall, mouth], [], np.array([shapely.LineString([(23, -5), (23, 5)])], dtype=object))
    # from its first point the piece runs towards the wall: the upper side stays on the left
    got = join([_step((20, 0), (0, 0), "lines"), mouth], [], far)
    assert np.allclose(got[0].xz[-1], (20, 0))


def test_no_wall_over_the_tube_and_none_that_holds_nothing():
    far = np.array([shapely.LineString([(0, 50), (50, 50)])], dtype=object)
    mouth = _step((27, 0), (40, 0), "approach")
    tube = SimpleNamespace(cover=False, x=23.0, z=-3.0, dx=0.0, dz=1.0, half=2.0)
    wall = _step((0, 0), (20, 0), "lines")
    assert not join([wall, mouth], [], far, over_tubes([tube]))
    hill = SimpleNamespace(**(vars(tube) | {"cover": True}))
    assert len(join([wall, mouth], [], far, over_tubes([hill]))) == 1
    low = _step((0, 0), (20, 0), "lines", top=212.8)
    assert not join([low, _step((27, 0), (40, 0), "approach", top=213.0)], [], far)
