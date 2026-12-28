"""Footfall hot spots (pack/footfall.py) and their peds.bin arrays."""

from __future__ import annotations

import numpy as np

from prague_pipeline.pack import binfmt, sim_peds
from prague_pipeline.pack import footfall as ff


def _rec(i, lat, lon, kind="square", **kw):
    return {"id": i, "kind": kind, "location": {"lat": lat, "lon": lon}, **kw}


def _val(v):
    return {"value": v, "year": 2025, "basis": "test"}


RECORDS = [
    _rec("a-peak", 50.0875, 14.4212, peak_hour_pedestrians=_val(4000)),
    _rec("a-daily", 50.0875, 14.4212, daily_pedestrians=_val(60000), tourist_share=0.8),
    _rec("b", 50.0900, 14.4300, "street", peak_hour_pedestrians=_val(1000)),
    _rec("c", 50.0800, 14.4000, "sight", annual_visitors=_val(365000)),
    _rec("area", 50.0875, 14.4212, "area", annual_visitors=_val(8000000), tourist_share=0.8),
]


def test_intensity_units_and_derived_hour_share():
    hot = ff.build(RECORDS)
    assert "area" not in hot.ids and len(hot.ids) == 4
    assert abs(hot.hour_share - 4000 / 60000) < 1e-9  # the pair at the same place
    assert abs(ff.intensity(RECORDS[3], hot.hour_share) - 1000 * hot.hour_share) < 1e-6
    assert hot.mult.min() >= 1.0 and hot.mult.max() <= ff.MAX_MULT
    assert hot.mult[hot.ids.index("a-peak")] > hot.mult[hot.ids.index("b")] >= 1.0


def test_a_sight_and_a_mall_draw_more_people_than_a_back_street():
    hot = ff.build(RECORDS)
    assert hot.mult[hot.ids.index("c")] == ff.SIGHT_MIN_MULT  # its ticket count alone gives 1
    mall = hot.xz[hot.ids.index("b")] + np.array([3000.0, 0.0])
    both = ff.with_malls(hot, mall[None, :])
    assert both.ids[-1] == "mall-0" and len(both.ids) == len(hot.ids) + 1
    assert abs(both.multiplier(mall[None, :])[0] - ff.MALL_MULT) < 1e-9
    assert both.multiplier(mall[None, :] + 5000.0)[0] == 1.0


def test_multiplier_fades_with_distance_and_is_one_far_away():
    hot = ff.build(RECORDS)
    x, z = hot.xz[hot.ids.index("a-peak")]
    pts = np.array([[x, z], [x + 100.0, z], [x + 5000.0, z]])
    m = hot.multiplier(pts)
    assert m[0] == hot.mult[hot.ids.index("a-peak")] > m[1] > 1.0 and m[2] == 1.0
    assert (ff.build([]).multiplier(pts) == 1.0).all()


def test_tourist_share_blends_records_with_the_baseline():
    hot = ff.build(RECORDS)
    x, z = hot.xz[hot.ids.index("a-daily")]
    t = hot.tourist(np.array([[x, z], [x + 5000.0, z]]), np.array([0.1, 0.1]))
    assert 0.1 < t[0] <= 0.8 and abs(t[1] - 0.1) < 1e-6
    assert (ff.build([]).tourist(np.zeros((2, 2)), 0.3) == 0.3).all()


def test_edge_values_average_along_the_edge():
    hot = ff.build(RECORDS)
    x, z = hot.xz[hot.ids.index("a-peak")]
    near = np.array([[x - 20.0, z], [x + 20.0, z]])
    far = near + [6000.0, 0.0]
    d, t = ff.edge_values(hot, [near, far])
    assert (
        d[0] > 1.5 and d[1] == 1.0 and t[0] > ff.BASELINE_TOURIST and abs(t[1] - ff.BASELINE_TOURIST) < 1e-9
    )


def test_the_committed_records_load_and_give_sane_multipliers():
    hot = ff.load()
    assert len(hot.ids) >= 15 and 0.03 < hot.hour_share < 0.12
    assert 1.0 <= hot.mult.min() and hot.mult.max() <= ff.MAX_MULT and hot.mult.max() > 1.5
    assert "ff-krizovnicke-namesti" in hot.ids and "ff-prague-guests-2024" not in hot.ids


def test_peds_encoder_appends_footfall_arrays_without_moving_the_old_ones():
    node = np.array([[0, 0], [1000, 0]])
    args = (
        node, np.zeros(2), (np.array([0]), np.array([1])),
        (np.array([2]), np.array([0]), np.array([25]), np.array([0])),
        np.array([1000]), np.array([0, 2]), node, np.full(2, 0xFFFF),
        (np.array([[500, 0]]), np.array([5]), np.array([100]), np.array([0]), np.array([500])),
    )  # fmt: skip
    plain = binfmt.decode_container(sim_peds.encode(*args))[1]
    extra = binfmt.decode_container(
        sim_peds.encode(*args, (np.array([64]), np.array([200]), np.array([128])))
    )[1]
    assert len(plain[2]) == 8 and len(extra[2]) == 10 and len(plain[4]) == 5 and len(extra[4]) == 6
    for sec in (1, 2, 3, 4):
        for a, b in zip(plain[sec], extra[sec], strict=False):
            assert (a == b).all()
    assert extra[2][8].tolist() == [64] and extra[2][9].tolist() == [200] and extra[4][5].tolist() == [128]


def test_a_counted_bridge_holds_the_people_of_the_count():
    hot = ff.load()
    k = hot.ids.index("ff-charles-bridge")
    x, z = hot.xz[k]
    along = [np.array([[x + a, z], [x + a + 86.0, z]]) for a in np.arange(-258.0, 258.0, 86.0)]
    under = [p + [0.0, 6.0] for p in along]
    polys, types = along + under, np.full(12, 3)
    types[6:] = 2
    mult, _ = ff.edge_values(hot, polys, types, np.arange(12) < 6)
    people = (ff.WALKWAY_PER_M[types] * mult * 86.0)[:6].sum()
    # 2,748 an hour at a stroll: some 390 on its 516 m, fewer towards the ends where the count fades
    assert 250 < people < 400
    # not on the footways that pass under it
    assert mult[6:].max() <= ff.MAX_MULT


def test_the_density_code_keeps_small_and_large_multipliers():
    m = np.array([1.0, 1.5, 4.0, 60.0])
    back = 2 ** ((ff.density_code(m) - 1) / ff.STEPS_PER_DOUBLING)
    assert np.allclose(back, m, rtol=0.02)
