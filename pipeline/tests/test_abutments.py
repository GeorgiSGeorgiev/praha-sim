"""Ground under bridges (pack/abutments.py): walls beside a road under a deck, the road's own level kept."""

from __future__ import annotations

import numpy as np
import pandas as pd
from shapely.geometry import LineString

from prague_pipeline.pack import abutments, grading, step_lines
from prague_pipeline.pack import lines as ln
from prague_pipeline.pack.frame import krovak_to_scene, scene_to_krovak
from prague_pipeline.pack.step_core import Step
from prague_pipeline.terrain import Grid

LOW, TOP = 186.0, 192.0


def _dem(height) -> Grid:
    """5 m DEM round the origin with height(x, z) in scene metres."""
    e0, n0 = scene_to_krovak(np.array([0.0]), np.array([0.0]))
    w, no, size = float(e0[0]) - 300, float(n0[0]) + 300, 120
    cols, rows = np.meshgrid(np.arange(size), np.arange(size))
    x, z = krovak_to_scene((w + (cols + 0.5) * 5).ravel(), (no - (rows + 0.5) * 5).ravel())
    return Grid(height(x, z).reshape(size, size).astype(np.float32), w, no, 5.0)


def _scene():
    """A road along x in a cutting (8 m wide, banks from |z| = 6), a deck across it at x = 0."""
    rows = [
        ([(-120, 0), (120, 0)], 7, 8.0, False),
        ([(0, -12), (0, 12)], 5, 12.0, True),
        ([(0, -100), (0, -12)], 5, 12.0, False),
        ([(0, 12), (0, 100)], 5, 12.0, False),
    ]
    lines = pd.DataFrame(
        {
            "geometry": [LineString(r[0]) for r in rows],
            "kind": ln.KIND_ROAD,
            "cls": [r[1] for r in rows],
            "width_m": [r[2] for r in rows],
            "bridge": [r[3] for r in rows],
            "drivable": True,
            "layer": [1 if r[3] else 0 for r in rows],
        }
    )
    dem = _dem(lambda x, z: np.where(np.abs(z) < 6, LOW, TOP))
    return lines, dem, ln.bridge_heights(lines, dem), grading.profiles(lines, dem)


def test_a_road_under_a_deck_gets_a_wall_on_each_side():
    lines, dem, bh, P = _scene()
    walls = abutments.find(P, None, dem, lines, bh, [])
    assert len(walls) == 2
    assert sorted(np.sign(w.xz[:, 1].mean()) for w in walls) == [-1, 1]
    for w in walls:
        z = np.abs(w.xz[:, 1])
        assert (z > 4.0).all() and (z < 6.5).all()  # just outside the road's edge
        assert (w.top - w.bottom > abutments.ABUT_RISE_M - 0.01).all()


def test_a_wall_known_already_is_not_built_twice():
    lines, dem, bh, P = _scene()
    walls = abutments.find(P, None, dem, lines, bh, [])
    assert not abutments.find(P, None, dem, lines, bh, walls)


def test_the_road_under_a_deck_keeps_its_ground():
    lines, dem, bh, P = _scene()
    low = abutments.LowBands(P, None, lines, bh, dem)
    x, z = np.array([0.0, 0.0, 60.0]), np.array([0.0, 30.0, 0.0])
    h = np.full(3, 190.0)
    assert low.keep(h, x, z) == 1
    assert abs(h[0] - LOW) < 0.3 and (h[1:] == 190.0).all()  # not beside it, not out in the open
    h = np.full(3, 180.0)
    assert low.keep(h, x, z, down=True) == 0 and (h == 180.0).all()


def test_a_wall_takes_the_level_of_the_road_on_its_top_and_never_shrinks():
    lines = pd.DataFrame(
        {
            "geometry": [LineString([(-50, 5), (50, 5)])],
            "kind": ln.KIND_ROAD,
            "cls": 5,
            "width_m": 6.0,
            "bridge": False,
        }
    )
    P = grading.profiles(lines, _dem(lambda x, z: np.full_like(x, TOP)))
    n = 5
    xz = np.column_stack([np.linspace(-20, 20, n), np.zeros(n)])
    low = Step(xz.copy(), np.full(n, TOP - 1.8), np.full(n, LOW), "osm")
    high = Step(xz.copy(), np.full(n, TOP + 1.0), np.full(n, LOW), "osm")
    step_lines.level_on_lines([low, high], P)
    assert np.allclose(low.top, TOP, atol=0.1) and np.allclose(low.bottom, LOW)
    assert np.allclose(high.top, TOP + 1.0)


def test_an_abutment_runs_on_to_the_wall_it_heads_for():
    def step(a, b):
        return Step(np.array([a, b], float), np.array([192.0, 192.0]), np.array([186.0, 186.0]), "x")

    ab, wall = step((0, 0), (20, 0)), step((26, 1), (60, 1))
    assert abutments.reach_walls([ab], [wall]) == 1
    assert ab.xz[-1].tolist() == [26.0, 1.0] and len(ab.xz) == len(ab.top) == 3
    away = step((0, 0), (20, 0))
    assert abutments.reach_walls([away], [step((60, 1), (90, 1))]) == 0
