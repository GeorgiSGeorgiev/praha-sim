"""Ground corners under ways beside retaining walls, and the short ramps over what is left."""

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.pack import path_level, path_slabs
from prague_pipeline.pack.drawn_ground import DrawnGround
from prague_pipeline.pack.grading_base import STEP_M, Profiles
from prague_pipeline.pack.sim_heights import DRAPE

N = 201  # corners of a 1 km tile with 5 m cells


def _profiles(geoms, half, h, rows):
    g = np.array(geoms, dtype=object)
    length = shapely.length(g)
    count = np.ceil(length / STEP_M).astype(int) + 1
    start = np.r_[0, np.cumsum(count)[:-1]]
    p = Profiles(
        g, np.array(half, float), start, count, length, np.repeat(h, count).astype(float), shapely.STRtree(g)
    )
    p.row = np.array(rows)
    return p


def _world(pit: float):
    """Upper level 200 (z < 502) and lower 195, a wall between them from x = 480 on; a footpath on the top
    beside the wall, whose ground has one corner `pit` metres off; a street on the lower level."""
    z = (np.arange(N + 2) - 1) * 5.0
    h = np.where(z[:, None] < 502, 200.0, 195.0) * np.ones((1, N + 2))
    h = h.astype(np.float64)
    h[101, 101] += pit  # the corner (500, 500)
    wall = shapely.LineString([(480, 502), (560, 502)])
    ground = DrawnGround({(0, 0): (h.ravel(), N)}, [wall])
    street = _profiles([shapely.LineString([(440, 515), (560, 515)])], [3.0], [195.0], [0])
    street.paths = _profiles([shapely.LineString([(481, 499), (559, 499)])], [1.0], [200.0], [1])
    lines = pd.DataFrame({"cls": [6, 11]})
    return ground, [wall], street, lines


def _jump(ground):
    x = np.arange(482, 558, 0.5)
    return float(np.abs(np.diff(ground.at(x, np.full(len(x), 499.0)))).max())


def test_a_pit_under_a_footpath_on_a_walls_top_is_filled():
    ground, walls, streets, lines = _world(-4.0)
    assert _jump(ground) > 0.2
    slabs, counts = path_level.settle(streets, ground, walls, lines)
    assert _jump(ground) < path_level.JUMP_M and counts["corners"] >= 1 and not slabs
    below = ground.at(np.array([500.0]), np.array([506.0]))[0]
    assert abs(below - 195.0) < 0.05  # the ground at the wall's foot stays


def test_a_ramp_carries_the_walkway_over_a_jump():
    ground, walls, streets, lines = _world(0.0)
    # a footpath across the wall's line: its ground drops 5 m at once
    streets.paths = _profiles([shapely.LineString([(500, 470), (500, 540)])], [1.0], [198.0], [1])
    slabs, counts = path_level.settle(streets, ground, walls, lines)
    assert slabs and counts["ramps"] == len(slabs)
    for q in slabs:
        rise = np.abs(np.diff(q.h)) / np.maximum(np.hypot(*np.diff(q.xz, axis=0).T), 0.1)
        assert rise.max() < 0.75
        assert (q.h >= ground.at(*q.xz.T) - 0.01).all()  # never under the ground
    p, y = path_slabs.Walks(slabs).on(np.array([[500.0, 470.0], [500.0, 540.0]]))
    assert (y != DRAPE).sum() > 5 and len(p) == len(y)
    tiles: dict = {}
    assert path_slabs.add_to_tiles(tiles, slabs, lines) >= 1
    assert tiles[0, 0][0].cls == 11 and tiles[0, 0][0].h is not None


def test_a_way_is_measured_on_its_own_side_of_a_wall():
    """A pavement mapped partly inside the wall at whose foot it lies: its ramp took the upper ground's
    level and ran up and down the wall's face (-275 -722, user 2026-12-24)."""
    ground, walls, _, _ = _world(0.0)
    way = _profiles([shapely.LineString([(481, 502.5), (559, 502.5)])], [1.0], [195.0], [1])
    ways = path_level._Ways(way, shapely.STRtree(walls), np.ones(1, bool), lambda c: np.ones(len(c), bool))
    for p in ways.pts:
        assert np.abs(ground.at(*p.T) - 195.0).max() < 0.1
