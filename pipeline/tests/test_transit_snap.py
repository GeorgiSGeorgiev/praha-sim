"""Snapping transit shapes to tracks and offsetting road shapes (transit/snap.py), synthetic geometry."""

from __future__ import annotations

import numpy as np
import shapely

from prague_pipeline.transit import snap


def _ways(*coords, **attrs):
    return snap.LineIndex(np.array([shapely.linestrings(c) for c in coords], dtype=object), **attrs)


def _double_track(split: bool = False):
    if split:
        return _ways(
            [(0, -1.35), (100, -1.35)], [(100, -1.35), (200, -1.35)],
            [(0, 1.35), (100, 1.35)], [(100, 1.35), (200, 1.35)],
        )  # fmt: skip
    return _ways([(0, -1.35), (200, -1.35)], [(0, 1.35), (200, 1.35)])


def test_tram_takes_the_track_right_of_travel_in_both_directions():
    idx = _double_track()
    east = snap.snap_to_tracks(np.array([[0, 0.0], [200, 0.0]]), idx, right_hand=True, radius=4.0)
    west = snap.snap_to_tracks(np.array([[200, 0.0], [0, 0.0]]), idx, right_hand=True, radius=4.0)
    assert np.allclose(east.xy[:, 1], -1.35) and np.allclose(west.xy[:, 1], 1.35)
    assert snap.snapped_share(east)[0] == snap.snapped_share(east)[1]


def test_tram_on_the_left_track_moves_to_the_right_one():
    sn = snap.snap_to_tracks(np.array([[0, 1.35], [200, 1.35]]), _double_track(), right_hand=True, radius=4.0)
    assert np.allclose(sn.xy[:, 1], -1.35)


def test_single_track_and_no_flicker_across_split_ways():
    one = _ways([(0, 0), (100, 0)], [(100, 0), (200, 0)])
    sn = snap.snap_to_tracks(np.array([[0, 0.8], [200, -0.8]]), one, right_hand=True, radius=4.0)
    assert np.allclose(sn.xy[:, 1], 0.0)
    wobble = np.column_stack([np.linspace(0, 200, 41), 0.6 * np.sin(np.linspace(0, 30, 41))])
    sn = snap.snap_to_tracks(wobble, _double_track(split=True), right_hand=True, radius=4.0)
    assert np.allclose(sn.xy[:, 1], -1.35)


def test_vertices_out_of_range_or_against_the_direction_stay():
    cross = _ways([(100, -50), (100, 50)])  # a track crossing at right angles is not "the same way"
    shape = np.array([[0, 0.0], [200, 0.0]])
    sn = snap.snap_to_tracks(shape, cross, right_hand=True, radius=4.0)
    assert not sn.on_track.any() and np.allclose(sn.xy[:, 1], 0.0)
    far = snap.snap_to_tracks(shape, _ways([(0, 9), (200, 9)]), right_hand=False, radius=6.0)
    assert not far.on_track.any()


def test_rail_prefers_main_track_over_yard_track_and_resamples_to_5_m():
    idx = _ways([(0, 1.0), (200, 1.0)], [(0, -0.5), (200, -0.5)], service=np.array([False, True]))
    sn = snap.snap_to_tracks(
        np.array([[0, 0.0], [200, 0.0]]), idx, right_hand=False, radius=6.0, service=idx.attrs["service"]
    )
    assert np.allclose(sn.xy[:, 1], 1.0)
    assert np.diff(sn.xy[:, 0]).max() <= snap.STEP_M + 1e-6


def test_stop_distances_follow_the_new_shape():
    idx = _ways([(0, 0), (60, 0)], [(60, 0), (60, 80)], [(60, 80), (0, 80)])
    shape = np.array([[0, 0], [60, 0], [60, 80], [0, 80]], float)
    sn = snap.snap_to_tracks(shape, idx, right_hand=False, radius=6.0)
    assert np.allclose(snap.remap_dist(np.array([0.0, 60.0, 140.0, 200.0]), sn), [0, 60, 140, 200], atol=0.5)
    assert (np.diff(sn.s_new) > 0).all() and (np.diff(sn.s_old) > 0).all()


def _lanes(lf, lb, one, width=14.0, single=False):
    g = np.array([shapely.linestrings([(0, 0), (200, 0)])], dtype=object)
    return snap.LaneModel(
        g, np.array([lf]), np.array([lb]), np.array([one]), np.array([width]), np.array([single])
    )


def _offsets(model, rev=False):
    pts = np.array([[0, 0.0], [100, 0.0], [200, 0.0]])
    pts = pts[::-1] if rev else pts
    lane, have, ok = model.offsets(pts, snap.directions(pts, span=1))
    assert np.allclose(have, 0)
    return lane, ok


def test_bus_offset_is_the_kerb_lane_right_of_travel():
    off, ok = _offsets(_lanes(1, 1, 0))
    assert ok.all() and np.allclose(off, 1.6)
    assert np.allclose(_offsets(_lanes(2, 2, 0))[0], 4.8)
    assert np.allclose(_offsets(_lanes(2, 1, 0), rev=True)[0], 1.6)  # against the edge: its backward lanes
    assert np.allclose(_offsets(_lanes(3, 0, 1))[0], 3.2)  # one-way, rightmost of three lanes
    assert np.allclose(_offsets(_lanes(1, 0, 1))[0], 0.0)  # one lane already: on the centre line
    assert np.allclose(_offsets(_lanes(1, 1, 0, single=True))[0], 0.0)  # bus-only way
    assert np.allclose(_offsets(_lanes(4, 4, 0, width=5.0))[0], 1.1)  # stays inside a narrow carriageway
    far = _lanes(2, 2, 0).offsets(np.array([[0, 50.0], [10, 50.0]]), np.array([[1.0, 0], [1.0, 0]]))
    assert not far[2].any() and np.allclose(far[0], snap.FALLBACK_OFFSET_M)


def test_offset_shape_moves_right_and_tapers():
    sn, off, share = snap.offset_shape(np.array([[0, 0.0], [200, 0.0]]), _lanes(2, 2, 0))
    assert share == 1.0 and np.allclose(sn.xy[:, 1], -off)
    taper = snap.limit_rate(np.array([0.0, 4.8, 4.8, 4.8]), np.array([0, 5.0, 10.0, 15.0]))
    assert (np.abs(np.diff(taper)) <= snap.OFFSET_RATE * 5.0 + 1e-9).all()


def test_a_line_drawn_in_its_lane_already_is_not_moved_onto_the_pavement():
    """-1960, -3825 (user 2026-12-29): the bus drove half on the pavement all along the road."""
    for lateral in (-4.8, -3.0, 0.0, 2.0):  # (y grows to the left of a bus that runs along x)
        line = np.array([[0, lateral], [200, lateral]])
        sn, _, share = snap.offset_shape(line, _lanes(2, 2, 0))
        assert share == 1.0
        inner = (sn.xy[:, 0] > 40) & (sn.xy[:, 0] < 160)
        assert np.allclose(sn.xy[inner, 1], -4.8)


def test_the_carriageway_of_its_own_direction_counts_though_the_other_is_nearer():
    g = [shapely.linestrings([(0, 3), (200, 3)]), shapely.linestrings([(200, -4), (0, -4)])]
    m = snap.LaneModel(
        np.array(g, dtype=object),
        np.array([1, 1]),
        np.zeros(2, int),
        np.ones(2, int),
        np.full(2, 7.0),
        np.zeros(2, bool),
    )
    sn, _, _ = snap.offset_shape(np.array([[200, 0.5], [0, 0.5]]), m)  # against x, nearer to the wrong one
    inner = (sn.xy[:, 0] > 40) & (sn.xy[:, 0] < 160)
    assert np.allclose(sn.xy[inner, 1], -4)


def test_nearest_way_and_adjacency():
    tun = np.array([False, True, False])
    idx = _ways([(0, 0), (10, 0)], [(10, 0), (20, 0)], [(0, 50), (10, 50)], tunnel=tun)
    way = idx.nearest(np.array([[2.0, 1.0], [15.0, 1.0], [5.0, 20.0]]), 3.0)
    assert way.tolist() == [0, 1, -1]
    assert idx.attrs["tunnel"][way[1]] and 1 in idx.adj[0]
