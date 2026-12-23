"""Ramps into underground car parks (pack/garages.py), and tunnel approaches carried on."""

import numpy as np
import shapely

from prague_pipeline.pack import garages
from prague_pipeline.pack import sim_heights as sh
from prague_pipeline.pack.grading_base import STEP_M
from prague_pipeline.pack.grading_mouths import carry_approaches


def _flat(xz):
    return np.full(len(xz), 200.0)


def _net(polys, frm, to, tunnel, cls=None):
    n = len(polys)
    return {
        "polys": [np.asarray(p, float) for p in polys],
        "ys": [np.full(len(p), sh.DRAPE, np.uint16) for p in polys],
        "vfs": [np.zeros(len(p), np.uint8) for p in polys],
        "frm": np.array(frm),
        "to": np.array(to),
        "cls": np.array(cls or [9] * n),
        "tunnel": np.array(tunnel),
        "bridge": np.zeros(n, bool),
        "half": np.full(n, 3.0),
        "two_way": np.zeros(n, bool),
    }


def _y(u16):
    return u16.astype(float) / 100 + sh.H_OFFSET_M


def test_tunnel_off_a_street_gets_a_ramp_and_a_covered_level():
    # a street along x, a service road off it that goes under the ground after 25 m and ends there
    net = _net(
        [[(-50, 0), (0, 0)], [(0, 0), (50, 0)], [(0, 0), (0, 25)], [(0, 25), (0, 60)]],
        [0, 1, 1, 3],
        [1, 2, 3, 4],
        [False, False, False, True],
        [5, 5, 9, 9],
    )
    got = garages.find(**net, entrances=np.empty((0, 2)), ground=_flat)
    assert len(got.ramps) == 1 and got.nodes == {4}
    r = got.ramps[0]
    assert r["dz"] == 1 and r["floor"] == round(200 - garages.DEPTH_M, 2)
    assert (r["top"] - r["floor"]) / r["len"] <= garages.SLOPE_MAX + 0.01
    # no height falls faster than the ramp, from the street to the end
    y = np.concatenate([_y(net["ys"][2]), _y(net["ys"][3])[1:]])
    p = np.concatenate([net["polys"][2], net["polys"][3][1:]])
    y[np.concatenate([net["ys"][2], net["ys"][3][1:]]) == sh.DRAPE] = 200
    slope = np.abs(np.diff(y)) / np.hypot(*np.diff(p, axis=0).T)
    assert slope.max() < garages.SLOPE_MAX + 0.02
    assert net["vfs"][3][-1] & sh.V_UNDER


def test_dead_end_only_at_a_mapped_entrance():
    def one(entrances):
        net = _net(
            [[(-50, 0), (0, 0)], [(0, 0), (50, 0)], [(0, 0), (0, 40)]],
            [0, 1, 1],
            [1, 2, 3],
            [False] * 3,
            [5, 5, 9],
        )
        got = garages.find(**net, entrances=entrances, ground=_flat)
        return got, net

    got, net = one(np.empty((0, 2)))
    assert not got.ramps and not net["tunnel"][2]
    got, net = one(np.array([[3.0, 38.0]]))
    assert len(got.ramps) == 1 and net["tunnel"][2]
    r = got.ramps[0]
    assert r["z"] + r["len"] <= 40 - garages.COVER_M + 0.1  # cars go out of sight before the end


def test_short_passage_stays_in_the_street():
    net = _net(
        [[(0, 0), (0, 20)], [(0, 20), (0, 40)], [(0, 40), (0, 60)]],
        [0, 1, 2],
        [1, 2, 3],
        [False, True, False],
    )
    got = garages.find(**net, entrances=np.empty((0, 2)), ground=_flat)
    assert not got.ramps and not got.edges


def test_approach_is_held_down_over_the_next_piece():
    a, b = shapely.LineString([(0, 0), (12, 0)]), shapely.LineString([(12, 0), (112, 0)])
    geoms = np.array([a, b], dtype=object)
    length = shapely.length(geoms)
    count = (np.ceil(length / STEP_M).astype(int) + 1).clip(2)
    start = np.r_[0, np.cumsum(count)[:-1]]
    h = np.full(count.sum(), 100.0)
    s = np.minimum(np.arange(count[1]) * STEP_M, length[1])
    h[start[1] :] = 100 + 7 * np.exp(-(((s - 12) / 8) ** 2))  # a ridge 7 m high
    f = np.zeros(2, bool)
    n = carry_approaches(geoms, start, count, length, h, np.array([True, False]), f, f, 0.08)
    assert n == 1
    assert (h[start[1] :] <= 100 + 0.08 * (12 + s) + 0.02).all()


def _off_street(**kw):
    net = _net(
        [[(-50, 0), (0, 0)], [(0, 0), (50, 0)], [(0, 0), (0, 25)], [(0, 25), (0, 60)], *kw.pop("more", [])],
        [0, 1, 1, 3, *kw.pop("frm", [])],
        [1, 2, 3, 4, *kw.pop("to", [])],
        [False, False, False, True, *kw.pop("under", [])],
        [5, 5, 9, 9, *kw.pop("cls", [])],
    )
    return garages.find(**net, entrances=np.empty((0, 2)), ground=_flat, **kw)


def test_no_ramp_where_something_stands_in_its_width():
    # (user 2026-12-23: an entrance with barriers and walls on top of it)
    free = shapely.box(-100, -100, 100, 100)
    assert len(_off_street(area=free).ramps) == 1
    # a house reaching half way into the lane, not to its middle
    house = np.array([shapely.box(0.6, 8, 20, 22)], dtype=object)
    assert _off_street(foot=house).counts["skipped"]["in_building"] == 1
    assert _off_street(area=shapely.box(-100, -100, 100, 15)).counts["skipped"]["outside"] == 1
    assert _off_street(barred=shapely.box(-1, 18, 1, 20)).counts["skipped"]["blocked"] == 1
    # another street crosses the open cut
    got = _off_street(more=[[(-20, 15), (20, 15)]], frm=[5], to=[6], under=[False], cls=[5])
    assert not got.ramps and got.counts["skipped"]["blocked"] == 1
