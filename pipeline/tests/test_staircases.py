"""Real steps where OSM has a staircase (pack/staircases.py)."""

import json

import numpy as np
import pytest
from helpers import area_params

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.pack import staircases as st


def _free(_line):
    return 20.0, False


def _stair(profile, xz=((0, 0), (20, 0)), ends=(None, None), **tags):
    xz = np.array(xz, dtype=float)
    return st.build(
        {"id": "w1", **tags}, xz, ends, lambda x, z: np.interp(x, *zip(*profile, strict=True)), _free
    )


def _steps(q):
    return np.diff(np.r_[q.risers, q.length])


def test_an_even_slope_gives_even_steps_with_the_mapped_count():
    q = _stair([(0, 100), (20, 108)], step_count="50", width="3,5")
    assert len(q.risers) == 50 and q.width == 3.5 and not q.flags & st.RISERS_OWN
    assert q.top == pytest.approx(108) and np.ptp(np.diff(q.risers)) < 0.02


def test_a_count_that_does_not_fit_the_height_gives_way_to_comfortable_steps():
    q = _stair([(0, 100), (20, 106)], step_count="8")
    assert st.RISER_LOW_M < q.rise < st.RISER_HIGH_M and q.flags & st.RISERS_OWN


def test_level_ground_on_the_way_is_a_landing_and_the_foot_is_always_the_lower_end():
    q = _stair([(0, 106), (7, 103), (13, 103), (20, 100)])
    assert q.xz[0][0] == 20 and q.foot == 100
    assert np.diff(q.risers).max() > 5 and np.median(np.diff(q.risers)) < 0.5


def test_treads_lie_over_the_ground_and_are_deep_enough_even_at_a_wall():
    # 4 m straight up in the middle, as the terrain has it at a retaining wall
    p = [(0, 100), (12, 100), (12.5, 104), (20, 104)]
    q = _stair(p)
    s = np.linspace(0, q.length, 400)
    ground = np.interp(q.at(s)[:, 0], *zip(*p, strict=True))
    assert (q.tread(s) - ground).min() > -st.EVEN_M - q.rise
    assert np.diff(q.risers).min() >= 0.29


def test_no_riser_stands_in_a_sharp_bend():
    def ground(x, z):
        return 100 + 0.4 * (np.asarray(x) + np.asarray(z))

    q = st.build(
        {"id": "w1", "width": "4"}, np.array([[0, 0], [10, 0], [10, 10]], float), (None, None), ground, _free
    )
    assert not ((q.risers > 8.1) & (q.risers < 11.9)).any()
    assert len(q.risers) > 40


def test_what_is_no_staircase():
    assert _stair([(0, 100), (20, 100.1)]) == "level"
    assert _stair([(0, 100), (1, 109)], xz=((0, 0), (1, 0))) == "steep"
    # up to a bridge's deck, whatever the ground does
    assert _stair([(0, 100), (20, 100)], ends=(None, 105.0)).top == pytest.approx(105)


def test_the_way_of_a_walker_and_the_body_follow_the_treads():
    q = _stair([(0, 100), (20, 108)], step_count="50")
    s, h = q.walk()
    assert (np.diff(h) >= 0).all() and h[0] == q.foot and h[-1] == pytest.approx(q.top)
    fine = np.linspace(0, q.length, 500)
    assert np.abs(np.interp(fine, s, h) - q.tread(fine)).max() <= q.rise * 0.6
    s, h = q.ramp()
    assert (np.interp(fine, s, h) <= q.tread(fine) + 1e-6).all()


def test_rails_are_the_mapped_ones_or_marked_as_our_own():
    slope = [(0, 100), (20, 108)]
    assert _stair(slope, handrail="no").flags & 7 == 0
    got = _stair(slope, **{"handrail": "yes", "handrail:left": "yes"}).flags
    assert got & st.RAIL_LEFT and not got & (st.RAIL_RIGHT | st.RAIL_OWN)
    assert _stair(slope).flags & st.RAIL_OWN


def test_a_staircase_through_a_hump_counts_as_buried():
    p = [(0, 100), (10, 105), (14, 103), (20, 103)]

    def ground(x, z):
        return np.interp(x, *zip(*p, strict=True))

    q = _stair(p)
    assert st.buried(q, ground)[0] > 1.5
    assert max(st.buried(_stair([(0, 100), (20, 108)]), lambda x, z: 100 + 0.4 * np.asarray(x))) < 0.2


@pytest.mark.data
@area_params("14_pack")
def test_no_staircase_lies_under_the_ground(area):
    c = json.loads((DATA_BUILD / area / "14_pack" / "report.json").read_text(encoding="utf-8"))["counts"]
    n = c.get("staircases")
    if n is None:
        pytest.skip(f"{area} was built before there were staircases")
    assert n["deepest_under_ground_m"] <= 0.45
    assert n["side_under_ground"] <= 0.03 * max(n["built"], 34)
