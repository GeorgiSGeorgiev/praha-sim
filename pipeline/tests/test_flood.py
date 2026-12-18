"""12_flood: the water-surface profile, the grid helpers, first-wet discharges and flood.bin.gz packing,
all on small synthetic inputs (no third-party data)."""

from __future__ import annotations

import numpy as np
import shapely

from prague_pipeline.flood import model, profile
from prague_pipeline.flood.grid import (
    FloodGrid,
    connected_to_seeds,
    propagate_labels,
    rasterize_lines,
    rasterize_polygons,
)
from prague_pipeline.pack import binfmt
from prague_pipeline.pack import sim_flood as sf
from prague_pipeline.pack.sim_heights import to_u16
from prague_pipeline.stages import STAGES

# --- profile ------------------------------------------------------------------------------------


def test_gauge_stage_is_monotone_and_extrapolates_by_the_last_slope():
    q = np.linspace(0, 8000, 81)
    h = profile.gauge_stage_m(q)
    assert (np.diff(h) > 0).all()
    assert abs(profile.gauge_stage_m(5160.0) - 7.82) < 1e-9
    slope = (7.82 - 5.61) / (5160 - 3150)
    assert abs(profile.gauge_stage_m(6000.0) - (7.82 + 840 * slope)) < 1e-9


def test_non_increasing_is_pav_and_keeps_falling_input():
    v = np.array([5.0, 4.0, 4.5, 3.0, 3.2, 2.0])
    out = profile.non_increasing(v)
    assert (np.diff(out) <= 1e-12).all()
    assert abs(out.sum() - v.sum()) < 1e-9  # pooled means keep the total
    falling = np.array([3.0, 2.0, 1.0])
    assert (profile.non_increasing(falling) == falling).all()


def test_station_medians_need_enough_points():
    chain = np.array([0.1, 0.2, 0.0, 5.0, 5.2, 4.9, 5.1, 5.0])
    h = np.array([10.0, 12.0, 11.0, 7.0, 7.2, 100.0, 7.1, 7.0])
    out, n = profile.station_medians(chain, h, 8, window=0, min_points=3)
    assert out[0] == 11.0 and out[5] == 7.1  # the outlier does not move the median
    assert np.isnan(out[1:5]).all() and n[0] == 3 and n[5] == 5


def test_profile_falls_downstream_and_rises_with_discharge_and_fills_gaps():
    c = 30
    base = np.linspace(190.0, 185.0, c) + 0.3 * np.sin(np.arange(c))  # noisy but falling
    wse = np.vstack([base + k * 0.8 for k in range(4)])
    wse[0, 5:12] = np.nan  # a gap in the lowest scenario
    wse[2, 20:23] = np.nan
    out = profile.profile(wse)
    assert not np.isnan(out).any()
    assert (np.diff(out, axis=1) <= 1e-9).all()  # falling downstream, every scenario
    assert (np.diff(out, axis=0) >= profile.MIN_STEP_M - 1e-9).all()  # rising with discharge, every station


def test_wse_at_hits_the_anchors_and_is_monotone_in_discharge():
    aq = np.array([1770.0, 2720.0, 3440.0, 4020.0])
    aw = np.vstack([np.full(3, 189.0), np.full(3, 190.2), np.full(3, 191.0), np.full(3, 191.9)])
    for q, w in zip(aq, aw, strict=True):
        assert np.allclose(profile.wse_at(q, aq, aw), w)
    qs = np.arange(1000, 6001, 100.0)
    lad = np.array([profile.wse_at(q, aq, aw)[0] for q in qs])
    assert (np.diff(lad) > 0).all()
    # beyond Q100 the rise is the gauge's: 5160 is 2.21 m... above 4020 by the gauge curve
    above = profile.wse_at(5160.0, aq, aw)[0] - 191.9
    assert abs(above - (profile.gauge_stage_m(5160.0) - profile.gauge_stage_m(4020.0))) < 1e-9


def test_boundary_points_keep_a_slope_and_drop_a_wall():
    class Dem:  # west of x=0 low, a gentle slope to x=50 (the shore), then a 3 m wall at x=100
        def sample(self, e, n):
            e = np.asarray(e, dtype=float)
            return np.where(e < 100, 10.0 + 0.02 * e, 14.0 + 0.0 * e)

    shore = shapely.box(-200, 0, 50, 100)  # wet side west, edge at x=50 on the slope
    wall = shapely.box(-200, 200, 100, 300)  # edge at x=100 where the terrain steps up
    xy, h = profile.boundary_points(shapely.union(shore, wall), Dem(), None, None)
    on_shore = np.abs(xy[:, 0] - 50) < 1e-6
    assert on_shore.sum() >= 15 and np.allclose(h[on_shore], 11.0)
    assert not (np.abs(xy[:, 0] - 100) < 1e-6).any()  # the wall: rise 14 - 11.9 over 12 m is too much


# --- grid ---------------------------------------------------------------------------------------


def test_rasterize_polygons_and_lines_and_labels():
    g = FloodGrid(x0=0.0, z0=0.0, nx=8, nz=6)
    m = rasterize_polygons(g, [shapely.box(0, 0, 20, 10)]).reshape(g.shape)
    assert m[:2, :4].all() and m.sum() == 8
    wall = rasterize_lines(g, [shapely.LineString([(0, 0), (40, 30)])]).reshape(g.shape)
    wet = np.ones(g.size, dtype=bool).reshape(g.shape) & ~wall
    wet[:, 0] = True  # keep the first column open
    seeds = np.zeros(g.shape, dtype=bool)
    seeds[5, 0] = True
    # the diagonal wall splits the grid: the corner past it is not reached from the seed, 4-connected
    reach = connected_to_seeds(g, wet.reshape(-1), seeds.reshape(-1)).reshape(g.shape)
    assert not reach[0, 7]
    lab = np.full(g.size, -1)
    lab[0], lab[g.size - 1] = 0, 1
    full = propagate_labels(g, lab).reshape(g.shape)
    assert (full >= 0).all() and full[0, 1] == 0 and full[5, 6] == 1


# --- model --------------------------------------------------------------------------------------


def _strip():
    """A river in column 0, ground rising 0.5 m per cell eastwards, one station."""
    g = FloodGrid(x0=0.0, z0=0.0, nx=10, nz=3)
    ground = np.tile(100.0 + 0.5 * np.arange(10), 3).astype(float)
    channel = np.zeros(g.shape, dtype=bool)
    channel[:, 0] = True
    return g, ground, channel.reshape(-1), np.zeros(g.size, dtype=np.int32)


def test_first_exceedance_interpolates_extrapolates_and_marks_never():
    q = np.array([100.0, 200.0, 300.0])
    heads = [
        np.array([0.1, -0.9, -np.inf, -5.0]),
        np.array([1.1, 0.1, -np.inf, -3.0]),
        np.array([2.1, 1.1, 0.5, -1.0]),
    ]
    out = model.first_exceedance(heads, q, 0.0)
    assert abs(out[0] - 90.0) < 1e-9  # wet at the first step: down the slope (0.01 per m3/s)
    assert abs(out[1] - 190.0) < 1e-9  # crosses 0 nine tenths of the way from step 0 to 1
    assert out[2] == 300.0  # appears from "cut off" at that step
    assert np.isinf(out[3])
    deep = model.first_exceedance(heads, q, 0.15)
    assert abs(deep[1] - (100 + 100 * (0.15 + 0.9) / 1.0)) < 1e-9


def test_run_variant_first_wet_and_barrier_holds_until_overtopped():
    g, ground, channel, label = _strip()
    wse = np.array([[100.6], [101.6], [102.6]])
    q = np.array([100.0, 200.0, 300.0])
    free = model.run_variant(g, ground, channel, label, wse, q)[0.0].reshape(g.shape)
    assert (free[:, 0] == 0).all()  # the river itself
    assert np.allclose(free[:, 1], 90.0) and np.allclose(free[:, 3], 190.0)
    assert (free[:, 1] < free[:, 2]).all() and (free[:, 2] < free[:, 3]).all()  # farther = later
    walls = np.zeros(g.shape, dtype=bool)
    walls[:, 1] = True
    crest = np.where(walls.reshape(-1), 101.2, -np.inf)
    held = model.run_variant(g, ground, channel, label, wse, q, walls.reshape(-1), crest)[0.0].reshape(
        g.shape
    )
    assert np.allclose(held[:, 1], 200.0)  # the wall cell is wet only once the surface passes the crest
    assert np.allclose(held[:, 2], 140.0) and np.allclose(free[:, 2], 140.0)  # dry behind it anyway
    assert (held >= free).all()  # barriers never make a cell wet earlier


def test_barrier_that_is_never_overtopped_keeps_the_land_dry():
    g, ground, channel, label = _strip()
    wse = np.array([[100.6], [101.6], [102.6]])
    q = np.array([100.0, 200.0, 300.0])
    walls = np.zeros(g.shape, dtype=bool)
    walls[:, 1] = True
    crest = np.where(walls.reshape(-1), 200.0, -np.inf)
    held = model.run_variant(g, ground, channel, label, wse, q, walls.reshape(-1), crest)[0.0].reshape(
        g.shape
    )
    assert np.isinf(held[:, 1:]).all()


def test_iou_counts():
    a = np.array([1, 1, 0, 0, 1], dtype=bool)
    b = np.array([1, 0, 0, 1, 1], dtype=bool)
    r = model.iou(a, b)
    assert r["iou"] == 0.5 and r["recall"] == 0.667 and r["precision"] == 0.667
    assert model.iou(a, b, np.array([1, 1, 1, 0, 0], dtype=bool))["iou"] == 0.5


def test_qu16_quantises_and_marks_never():
    qu16 = STAGES["12_flood"].qu16
    out = qu16(np.array([0.0, 1771.0, 4022.4, np.inf]))
    assert list(out) == [0, 1770, 4020, 65535]


# --- pack ---------------------------------------------------------------------------------------


def test_sample_edges_every_5_m_ends_included():
    xz_cm = np.array([[0, 0], [1200, 0], [5000, 0], [0, 0]], dtype=np.int32).reshape(-1)
    start = np.array([0, 2, 4])  # edge 0: 12 m long; edge 1: 50 m back to the origin
    eid, x, _ = sf.sample_edges(xz_cm, start)
    e0 = x[eid == 0]
    assert e0[0] == 0 and e0[-1] == 12.0 and np.allclose(np.diff(e0), [5.0, 5.0, 2.0])
    assert (eid == 1).sum() == 11 and x[eid == 1][0] == 50.0 and x[eid == 1][-1] == 0.0


def test_edge_close_takes_the_lowest_sample_bridges_never_tunnels_by_ends():
    g = FloodGrid(x0=0.0, z0=0.0, nx=10, nz=1)

    depth_q = np.full(10, 65535, dtype=np.uint16)
    depth_q[3] = 3000
    depth_q[8] = 2000
    wet_q = np.full(10, 65535, dtype=np.uint16)
    wet_q[8] = 1500
    # edge 0 crosses cells 1..4 (min 3000); edge 1 is a bridge over cell 3; edge 2 a tunnel ending in cell 8
    pts = [[(7.5, 2.5), (22.5, 2.5)], [(12.5, 2.5), (17.5, 2.5)], [(2.5, 2.5), (42.5, 2.5)]]
    xz = np.array([c for p in pts for c in p], dtype=float) * 100
    xz = xz.astype(np.int32).reshape(-1)
    xz[-2:] = [4250, 250]
    xz[-4:-2] = [250, 250]
    start = np.array([0, 2, 4, 6])
    # edge 2 runs from cell 0 to cell 8 (x = 42.5 is cell 8)
    flags = np.array([0, 2, 4], dtype=np.uint8)
    out = sf.edge_close(3, xz, start, flags, 2, 4, depth_q, wet_q, g.index_of)
    assert out[0] == 3000 and out[1] == 65535 and out[2] == 1500


def test_flood_bytes_roundtrip():
    meta = [1, 3, 2, 3, 500, -1000, 2000, 4, 5, 2, 1, 1]
    q = np.array([1500, 3000, 6000])
    chain = np.array([[100, -200], [300, -500]])
    wse = to_u16(np.array([[190.0, 191.0, 192.0], [189.5, 190.5, 191.5]]))
    index = np.array([4, 5, 11])
    cells = (index, to_u16(np.array([190.0, 190.5, 191.0])), np.array([0, 1, 1]), np.array([0, 1500, 3000]),
             np.array([0, 65535, 6000]))  # fmt: skip
    roads = (np.array([2000, 65535]), np.array([65535, 65535]))
    walks = (np.array([1000]), np.array([4000]))
    bars = (
        np.array([0, 3]),
        np.array([[0, 0], [100, 0], [200, 50]]),
        to_u16(np.array([194.5])),
        np.array([1]),
    )
    gz = sf.encode(meta, q, chain, wse, cells, roads, walks, bars)
    kind, sec = binfmt.decode_container(gz)
    assert kind == binfmt.KIND_FLOOD == 7
    assert list(sec[0][0]) == meta
    assert list(sec[1][0]) == [1500, 3000, 6000] and list(sec[1][1]) == [100, -200, 300, -500]
    assert list(sec[1][2]) == list(wse.reshape(-1))  # station-major: wse[c * S + k]
    assert (
        list(sec[2][0]) == [4, 5, 11] and list(sec[2][3]) == [0, 1500, 3000] and list(sec[2][4])[1] == 65535
    )
    assert list(sec[3][0]) == [2000, 65535] and list(sec[4][1]) == [4000]
    assert list(sec[5][0]) == [0, 3] and list(sec[5][1]) == [0, 0, 100, 0, 200, 50] and list(sec[5][3]) == [1]
    assert sec[5][2][0] == to_u16(np.array([194.5]))[0]
