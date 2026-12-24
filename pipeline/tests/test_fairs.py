"""Stalls of markets are planned on free ground (pack/fairs.py)."""

import numpy as np
import pytest
import shapely

from prague_pipeline.pack import fairs
from prague_pipeline.pack.fairs import ROAD_M, TRAM_M, Ground, plan, spot


@pytest.fixture
def square(monkeypatch):
    """A square of 120 x 120 m between houses, a tram line and a street across it, a tree and a lawn."""
    monkeypatch.setattr(fairs, "sample_dem", lambda dem, x, z: np.zeros(len(x)))
    none = np.empty(0, dtype=object)
    house = np.array([shapely.box(-90, -90, 90, 90) - shapely.box(-60, -60, 60, 60)], dtype=object)
    line = lambda *p: np.array([shapely.LineString(p)], dtype=object)  # noqa: E731
    return Ground(
        house, np.array([True]),
        line((-60, 40), (60, 40)), np.array([3.0]),
        line((-60, -30), (60, -30)),
        none, np.empty(0),
        np.array([shapely.Point(0, 0)], dtype=object), np.array([8.0]),
        none, np.array([shapely.box(20, -60, 60, 60)], dtype=object), None,
    )  # fmt: skip


def test_stalls_stand_free_and_apart(square):
    p = plan(square, 0, 0, 30)
    assert len(p) == 30
    box = shapely.union_all(
        fairs._boxes(p[:, :2], p[:, 2], fairs.STALL_W, fairs.STALL_D / 2, fairs.STALL_D / 2)
    )
    assert box.area == pytest.approx(30 * fairs.STALL_W * fairs.STALL_D, rel=0.01)
    assert shapely.distance(box, shapely.LineString([(-60, -30), (60, -30)])) >= TRAM_M
    assert shapely.distance(box, shapely.LineString([(-60, 40), (60, 40)])) >= 3 + ROAD_M
    assert not box.intersects(shapely.Point(0, 0))
    assert box.within(shapely.box(-60, -60, 60, 60))


def test_a_market_on_paving_keeps_off_the_lawn(square):
    assert (plan(square, 0, 0, 40, paved=True)[:, 0] < 20).all()


def test_a_tree_gets_the_nearest_room(square):
    x, z = spot(square, 0, 38, 4.0)
    assert np.hypot(x, z - 38) < 12
    assert abs(z - 40) >= 3 + ROAD_M + 4 - 0.1
