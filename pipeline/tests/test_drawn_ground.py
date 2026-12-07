"""Drawn LOD 0 ground sampling and wall bottoms settled onto it (pack/drawn_ground.py)."""

from __future__ import annotations

import numpy as np
import pandas as pd
from shapely.geometry import LineString, box

from prague_pipeline.pack.drawn_ground import DrawnGround, settle

CELL = 5.0
N = 201  # vertices per tile side at 5 m


def _tile(height) -> dict:
    idx = np.arange(-1, N + 1, dtype=float) * CELL
    x, z = np.meshgrid(idx, idx)
    return {(0, 0): (height(x, z).ravel(), N)}


def test_bilinear_inside_a_cell():
    g = DrawnGround(_tile(lambda x, z: 100.0 + 0.1 * x), cell=CELL)
    assert np.allclose(g.at(np.array([12.5, 400.0]), np.array([3.0, 7.0])), [101.25, 140.0])


def test_a_step_keeps_each_side_at_its_own_corners():
    # ground 10 m higher for z > 52.5; the step runs along z = 52.5 through the cells 50..55
    tile = _tile(lambda x, z: np.where(z > 52.5, 110.0, 100.0))
    plain = DrawnGround(tile, cell=CELL)
    cut = DrawnGround(tile, [LineString([(-10, 52.5), (300, 52.5)])], cell=CELL)
    x, z = np.array([20.0, 20.0]), np.array([51.0, 54.0])
    assert abs(plain.at(x, z)[0] - 102.0) < 1e-6  # slope across the step without the cut
    assert np.allclose(cut.at(x, z), [100.0, 110.0])


def test_wall_bottoms_settle_into_a_cutting_beside_the_house():
    # a 4 m road cutting along x = 20..30 under the east edge of a house standing at 200 m
    tile = _tile(lambda x, z: np.where((x >= 20) & (x <= 30), 196.0, 200.0))
    b = pd.DataFrame(
        {
            "building_id": [1, 2],
            "fp": np.array([box(5, 5, 25, 25), box(100, 100, 110, 110)], dtype=object),
            "wall_bottom": [199.5, 199.5],
        }
    )
    counts = settle(b, DrawnGround(tile, cell=CELL), 0.5)
    assert counts["lowered"] == 1
    assert abs(b["wall_bottom"].iat[0] - 195.5) < 1e-6  # down to the cutting floor minus the skirt
    assert b["wall_bottom"].iat[1] == 199.5


def test_a_cell_two_steps_cross_is_cut_by_the_first_like_the_renderer():
    tile = _tile(lambda x, z: np.where(z > 52.5, 110.0, 100.0))
    a = LineString([(-10, 52.5), (22, 52.5)])
    b = LineString([(21, 52.6), (300, 52.6)])  # a second wall overlapping the first in cell 20..25
    g = DrawnGround(tile, {(0, 0): [a, b]}, cell=CELL)
    x, z = np.array([10.0, 10.0, 23.0]), np.array([51.0, 54.0, 51.0])
    h = g.at(x, z)
    assert np.allclose(h[:2], [100.0, 110.0])  # cut by one step
    assert abs(h[2] - 100.0) < 1e-6  # the shared cell: cut along the first step, no slope
