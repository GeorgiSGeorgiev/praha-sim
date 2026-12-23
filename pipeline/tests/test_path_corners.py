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
