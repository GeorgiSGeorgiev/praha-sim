"""Walls step round the corner of a footway on their top (pack/path_corners.py)."""

import numpy as np
import pandas as pd
from shapely.geometry import LineString, Point

from prague_pipeline.pack import grading
from prague_pipeline.pack import lines as ln
from prague_pipeline.pack.path_corners import CLEAR_M, step_round
from prague_pipeline.pack.step_core import Step
from tests.test_abutments import TOP, _dem


def _paths(coords) -> grading.Profiles:
    df = pd.DataFrame(
        {
            "geometry": [LineString(coords)],
            "kind": ln.KIND_ROAD,
            "cls": 3,
            "width_m": 2.0,
            "bridge": False,
        }
    )
    return grading.profiles(df, _dem(lambda x, z: np.full_like(x, TOP)))


def _wall() -> Step:
    """Along x at z = 0, the upper side at z > 0."""
    return Step(np.array([[-20.0, 0.0], [20.0, 0.0]]), np.full(2, TOP), np.full(2, TOP - 5), "osm")


def test_a_wall_steps_round_a_footway_bending_on_its_edge():
    st = _wall()
    out = step_round([st], _paths([(-10, 12), (0, 0), (10, 12)]))
    assert out["walls_off_path_corners"] == 1
    assert LineString(st.xz).distance(Point(0, 0)) >= 1.0 + CLEAR_M - 0.3
    assert st.xz[:, 1].max() < 1e-9  # only towards the foot
    assert np.allclose(st.xz[[0, -1]], [[-20, 0], [20, 0]])


def test_a_footway_going_on_past_the_wall_moves_nothing():
    st = _wall()
    assert step_round([st], _paths([(0, 15), (0, -15)]))["walls_off_path_corners"] == 0
    assert len(st.xz) == 2


def _at(level, coords) -> grading.Profiles:
    p = _paths(coords)
    p.h[:] = level
    return p


def test_a_wall_steps_back_from_a_pavement_at_its_foot():
    """The pavement under Letná lay half a metre inside the wall (user 2026-12-24)."""
    st = _wall()
    out = step_round([st], _at(TOP - 5, [(-15, 0.4), (15, 0.4)]))
    assert out["walls_off_paths_at_foot"] == 1 and out["walls_off_path_corners"] == 0
    assert LineString(st.xz).distance(Point(0, 0.4)) >= 1.0 + CLEAR_M - 0.05
    assert st.xz[:, 1].min() > -1e-9  # only towards the top


def test_it_stops_before_the_street_on_its_top():
    st = _wall()
    step_round([st], _at(TOP - 5, [(-15, 0.4), (15, 0.4)]), _at(TOP, [(-30, 2.0), (30, 2.0)]))
    assert 0.6 < LineString(st.xz).distance(Point(0, 2.0)) - 0  # the street is 2 m wide
    assert st.xz[:, 1].max() < 1.0


def test_a_wall_ends_where_another_one_runs():
    """A second wall along one that stepped back crossed it: a slit in its face (-287, -722; 2026-12-24)."""
    from prague_pipeline.pack.steps import ALONG_M, _outside

    wall = Step(np.array([[0.0, 0.0], [40.0, 0.0]]), np.array([5.0, 5.0]), np.zeros(2), "lines")
    left = _outside([wall], LineString([(10, 0.5), (30, -0.5)]).buffer(ALONG_M))
    assert len(left) == 2 and all(st.top.tolist() == [5.0, 5.0] for st in left)
    assert max(LineString(st.xz).length for st in left) < 10
