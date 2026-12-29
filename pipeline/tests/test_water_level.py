"""Water stands where the ground round it lets it (pack/water_level.py)."""

import numpy as np
import shapely

from prague_pipeline.pack import water_level as wl


class Dem:
    """Stands in for the terrain model: water_level samples it through `sample_dem`, replaced below."""


def _with(monkeypatch, f):
    monkeypatch.setattr(wl, "sample_dem", lambda dem, x, z: f(np.asarray(x, float), np.asarray(z, float)))
    return f


def test_a_basin_beside_a_lowered_yard_comes_down_to_it(monkeypatch):
    ground = _with(monkeypatch, lambda x, z: np.full(len(x), 180.0))
    basin = shapely.box(400, 400, 440, 410)
    high = {(0, 0): [(basin, 183.0)]}
    assert wl.floating(high, ground)[0][3] > 2.9
    got, n = wl.settle(high, np.array([basin]), Dem(), ground)
    assert n["lowered"] == 1 and n["lowered_over_1m"] == 1
    assert 179.5 < got[0, 0][0][1] < 180.0 and wl.floating(got, ground) == []


def test_a_falling_stream_follows_its_bed_and_a_pond_stays_level(monkeypatch):
    ground = _with(monkeypatch, lambda x, z: 200.0 - 0.02 * x)  # 10 m down over 500 m
    stream = shapely.box(100, 300, 600, 304)
    pond = shapely.box(100, 600, 160, 660)
    got, n = wl.settle({(0, 0): [(stream, 188.5), (pond, 197.5)]}, np.array([stream, pond]), Dem(), ground)
    (s, ls), (_, lp) = got[0, 0]
    assert n["sloping"] == 1 and ls.kind == wl.STREAM and lp.kind == wl.POND
    x = np.array([110.0, 300.0, 590.0])
    lv = ls.at(x, np.full(3, 302.0))
    assert (np.abs(lv - ground(x, x)) < 0.6).all() and (np.diff(lv) < 0).all()
    assert len(shapely.get_coordinates(s)) > 100  # with corners enough to fall along
    assert np.ptp(lp.at(np.array([101.0, 159.0]), np.array([601.0, 601.0]))) == 0
    assert wl.floating(got, ground) == []


def test_the_river_keeps_its_level_and_a_pond_cut_by_a_tile_has_one(monkeypatch):
    ground = _with(monkeypatch, lambda x, z: np.where(x < 1000, 179.0, 178.5))
    river = shapely.box(0, 0, 900, 200)
    a, b = shapely.box(960, 500, 1000, 540), shapely.box(1000, 500, 1040, 540)
    got, _ = wl.settle(
        {(0, 0): [(river, 181.0), (a, 179.5)], (1, 0): [(b, 179.2)]},
        np.array([river, shapely.union(a, b)]),
        Dem(),
        ground,
    )
    assert got[0, 0][0][1] == 181.0 and got[0, 0][0][1].kind == wl.RIVER
    assert got[0, 0][1][1] == got[1, 0][0][1] < 178.5
