"""Terrain grading under roads (pack/grading.py) and shore-aware carving (pack/terrain_tiles.py)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import LineString, Polygon

from prague_pipeline.pack import grading, lines
from prague_pipeline.pack.frame import krovak_to_scene, scene_to_krovak
from prague_pipeline.pack.terrain_tiles import carve, grid_xz
from prague_pipeline.terrain import Grid


def _slope_dem() -> Grid:
    """A 5 m DEM around the scene origin: flat at 200 m south of z = -6 (north of an east-west road at
    z = 0), rising 0.6 m per metre to the north (a steep bank like Letná), plus 0.5 m bumps."""
    e0, n0 = scene_to_krovak(np.array([-400.0]), np.array([400.0]))
    e1, n1 = scene_to_krovak(np.array([400.0]), np.array([-400.0]))
    w, s = float(min(e0[0], e1[0])) - 50, float(min(n0[0], n1[0])) - 50
    ea, no = float(max(e0[0], e1[0])) + 50, float(max(n0[0], n1[0])) + 50
    cols, rows = int((ea - w) / 5), int((no - s) / 5)
    ce = w + (np.arange(cols) + 0.5) * 5
    cn = no - (np.arange(rows) + 0.5) * 5
    E, N = np.meshgrid(ce, cn)
    x, z = krovak_to_scene(E.ravel(), N.ravel())
    north = -z
    h = 200 + 0.6 * np.clip(north - 6, 0, None) + 0.5 * np.sin(x / 9.0)
    return Grid(h.reshape(rows, cols).astype(np.float32), w, no, 5.0)


def _lines(bridge: bool = False) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "geometry": [LineString([(-300, 0), (300, 0)])],
            "kind": [lines.KIND_ROAD],
            "cls": [3],
            "bridge": [bridge],
            "drivable": [True],
            "width_m": [12.0],
        }
    )


def test_kinds_match_lines_module():
    assert (grading.KIND_ROAD, grading.KIND_RAIL) == (lines.KIND_ROAD, lines.KIND_RAIL)


def test_profile_is_smooth_and_follows_the_road_level():
    dem = _slope_dem()
    P = grading.profiles(_lines(), dem)
    assert len(P) == 1
    h = P.h[P.start[0] : P.start[0] + P.count[0]]
    inner = h[10:-10]
    assert abs(float(np.median(inner)) - 200) < 0.6  # the road level, not the bank above it
    assert float(np.ptp(inner)) < 0.8  # 1.0 m peak-to-peak bumps are smoothed


def test_grade_flattens_the_road_band_and_leaves_far_terrain():
    dem = _slope_dem()
    P = grading.profiles(_lines(), dem)
    x, z, _n = grid_xz(-1, -1, 10.0)  # tile (-1, -1) holds the road's west half along its south edge
    keep = (x > -250) & (x < -50)
    x, z = x[keep], z[keep]
    h0 = grading.sample_dem(dem, x, z)
    h = h0.copy()
    changed = grading.grade(P, h, x, z, 10.0)
    assert changed > 0
    band = np.abs(z) <= 6 + 7.5  # carriageway plus the flat margin
    assert float(np.ptp(h[band])) < 1.0  # road and its margin agree (no bank inside the road)
    assert float(np.ptp(h0[band])) > 3.0  # while the raw DEM rides up the bank there
    far = np.abs(z) > 6 + 7.5 + 10 + 1
    assert np.allclose(h[far], h0[far], equal_nan=True)


def test_bridges_are_not_graded():
    P = grading.profiles(_lines(bridge=True), _slope_dem())
    assert len(P) == 0
    h = np.zeros(4)
    assert grading.grade(P, h, np.zeros(4), np.zeros(4), 10.0) == 0


def test_carve_keeps_vertices_near_the_shore():
    pond = Polygon([(0, 0), (100, 0), (100, 100), (0, 100)])
    xs, zs = np.meshgrid(np.arange(5, 100, 10.0), np.arange(5, 100, 10.0))
    x, z = xs.ravel(), zs.ravel()
    h = np.full(len(x), 190.0)
    carve(h, x, z, [(pond, 185.0)], keep_m=10.0)
    shore = shapely.distance(pond.boundary, shapely.points(x, z))
    assert np.all(h[shore < 10] == 190.0)
    assert np.all(h[shore >= 10] == 184.0)
