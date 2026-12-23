"""Overgrown slopes, terrace spikes, fountain places, fountain water and doors."""

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.content import greens
from prague_pipeline.landuse import CLASS_ID
from prague_pipeline.pack import entrances, slopes, terrace_spikes, water
from prague_pipeline.roads.attrs import tunnel_tags


def fake_dem(monkeypatch, fn, *modules):
    for m in modules:
        monkeypatch.setattr(m, "sample_dem", lambda _dem, x, z: fn(np.asarray(x), np.asarray(z)))


def test_steep_ground_of_a_plot_is_a_green_slope_with_bushes(monkeypatch):
    fake_dem(monkeypatch, lambda x, z: np.where(x < 50, 0.5 * x, 25.0), slopes)
    plot = np.array([shapely.box(0, 0, 100, 60), shapely.box(0, 100, 100, 160)], dtype=object)
    cls = np.array([CLASS_ID["commercial"], CLASS_ID["park"]])
    house = np.array([shapely.box(10, 10, 25, 25)], dtype=object)
    got = slopes.patches(plot, cls, None, house)
    assert len(got) == 1 and got[0].bounds[2] < 62  # the flat half stays a yard
    assert not got[0].intersects(house[0])
    b = slopes.bushes(got, house, np.array([], dtype=object), np.array([], dtype=object))
    assert len(b) > 10 and np.array_equal(b, slopes.bushes(got, house, np.array([]), np.array([])))
    assert shapely.distance(house[0], shapely.points(b[:, 0], b[:, 1])).min() >= 3


def test_a_lone_peak_among_terraces_is_levelled():
    h = np.zeros(49)
    h[24] = 5.0  # a peak
    h[:7] = 3.0  # an upper terrace stays
    assert terrace_spikes.level(h, 7, np.ones(49, bool)) == 1
    assert h[24] == 0 and (h[:7] == 3).all()
    h[24] = 5.0
    assert terrace_spikes.level(h, 7, np.zeros(49, bool)) == 0


def test_fountains_keep_clear_of_walls_and_slopes(monkeypatch):
    wall = np.array([shapely.LineString([(-20, 1.5), (20, 1.5)])], dtype=object)
    tree = shapely.STRtree(wall)
    fake_dem(monkeypatch, lambda x, z: 0 * x, greens)
    free = greens.place(shapely.Point(0, -30), 2.0, None, wall, tree)
    assert free == [0, -30, 2.0]
    at_wall = greens.place(shapely.Point(0, 1.2), 1.4, None, wall, tree)
    assert len(at_wall) == 4 and at_wall[1] < 1.2  # moved off the wall, a wall fountain
    fake_dem(monkeypatch, lambda x, z: 0.6 * z, greens)
    slope = greens.place(shapely.Point(0, -30), 1.4, None, wall, tree)
    assert len(slope) == 4 and abs((slope[3] + 180) % 360 - 180) < 1  # downhill is north here


def test_fountain_basins_have_one_sheet_of_water():
    wb = np.array([shapely.box(0, 0, 10, 10), shapely.box(100, 0, 200, 50), shapely.box(300, 0, 310, 5)])
    f = np.array([shapely.Point(5, 5), shapely.Point(150, 20)])
    assert [g.bounds[0] for g in water.without_fountains(wb, f)] == [100, 300]


def test_no_door_opens_into_the_next_building():
    out = entrances.Outlines(np.array([shapely.box(0, 0, 10, 10), shapely.box(10, 2, 20, 8)]))
    none = np.zeros((0, 2))
    xz = np.array([[9.95, 5.0], [5.0, 0.05]])
    rows, counts = entrances.build(
        out, xz, ["yes", "yes"], [None, None], np.zeros(2, bool), none, np.zeros(0, bool), none,
        np.zeros(0, int), lambda p: np.zeros(len(p)),
    )  # fmt: skip
    assert counts["entrances"] == 1 and rows[0][:2] == [5.0, 0.0]


def test_a_passage_through_a_building_is_no_tunnel():
    tunnel, passage = tunnel_tags(pd.Series(["yes", "building_passage", None, "no", "culvert"]))
    assert tunnel.tolist() == [True, False, False, False, True]
    assert passage.tolist() == [False, True, False, False, False]
