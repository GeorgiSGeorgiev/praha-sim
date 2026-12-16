"""Tram joins, deck caps, wall cuts and gates, entrances, pedestrian band limits (synthetic geometry)."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import box

from prague_pipeline.pack import deck_caps, entrances, peds_clip, tram_join, wall_gates


def _line(*c):
    return shapely.linestrings(c)


def _lines(rows):
    return pd.DataFrame(
        {"geometry": [r[0] for r in rows], "kind": [r[1] for r in rows], "cls": [r[2] for r in rows]}
    )


def test_tram_gap_is_closed_but_a_terminus_beside_a_parallel_track_is_not():
    t = tram_join.KIND_RAIL
    lines = _lines(
        [
            (_line((0, 0), (50, 0)), t, 2),
            (_line((52, 0), (100, 0)), t, 2),  # 2 m gap ahead of the first
            (_line((0, 40), (50, 40)), t, 2),  # terminus at x = 50 ...
            (_line((0, 42.7), (100, 42.7)), t, 2),  # ... beside a parallel track
            (_line((100, 0), (150, 0)), t, 2),  # touches the second: untouched
        ]
    )
    out, c = tram_join.join_gaps(lines)
    assert c["gap_ends_before"] == 2 and c["joined"] == 1 and c["gap_ends_after"] == 0
    assert out.geometry.iloc[0].distance(out.geometry.iloc[1]) < 1e-6
    assert np.allclose(shapely.get_coordinates(out.geometry.iloc[2])[-1], (50, 40))
    assert np.allclose(shapely.get_coordinates(out.geometry.iloc[4]), [[100, 0], [150, 0]])


class _Bh:
    group = np.array([0])

    def heights(self, row, xz, dem, lift=True):
        return np.full(len(xz), 20.0)


def test_building_under_a_deck_is_capped_below_it(monkeypatch):
    monkeypatch.setattr(deck_caps, "sample_dem", lambda dem, x, z: np.zeros(len(x)))
    foot = np.array([box(0, -5, 20, 5), box(100, -5, 120, 5), box(200, -5, 220, 5)], dtype=object)
    lines = _lines([(_line((-10, 0), (130, 0)), 0, 3)])  # deck over the first two, not the third
    top = np.array([30.0, 15.0, 30.0])  # the second is already under the deck
    cap, thin, dmin = deck_caps.deck_caps(lines, _Bh(), None, foot, top, np.zeros(3))
    assert cap[0] == 20.0 + deck_caps.DECK_LIFT_M - deck_caps.CAP_BELOW_M
    assert np.isnan(cap[1]) and np.isnan(cap[2]) and thin == 0 and np.isinf(dmin[2]) and dmin[0] == 20.25
    low = deck_caps.deck_caps(lines, _Bh(), None, foot, top, np.full(3, 18.0))  # would leave < 2.5 m
    assert np.isnan(low[0][0]) and low[1] == 1


def test_clip_faces_clamps_roof_vertices():
    face = shapely.polygons([(0, 0, 25), (5, 0, 30), (5, 5, 28), (0, 0, 25)])
    faces = np.array([face], dtype=object)
    deck_caps.clip_faces(faces, np.array([0, 1]), np.array([0]), np.array([22.0]))
    assert shapely.get_coordinates(faces[0], include_z=True)[:, 2].max() == 22.0


def _walls(*lines):
    return pd.DataFrame(
        {"geometry": list(lines), "cls": 32, "width_m": 2.0, "osm_id": "w1", "city_wall": True}
    )


def test_wall_inside_a_building_is_cut_but_one_along_its_facade_stays():
    foot = np.array([box(40, -10, 60, 10)], dtype=object)
    wl, c = wall_gates.cut_buildings(_walls(_line((0, 0), (100, 0)), _line((40, 10), (60, 10))), foot)
    assert c["walls_cut_by_buildings"] == 1 and len(wl) == 3  # two pieces + the facade wall
    lens = sorted(shapely.length(wl["geometry"].to_numpy()))
    assert lens[0] == 20.0 and abs(lens[1] - 40.5) < 0.01 and abs(lens[2] - 40.5) < 0.01


def test_gate_is_cut_where_a_road_or_path_crosses_a_wall(monkeypatch):
    monkeypatch.setattr(wall_gates, "sample_dem", lambda dem, x, z: np.full(len(x), 200.0))
    ways = pd.DataFrame(
        {
            "geometry": [_line((30, -20), (30, 20)), _line((70, -20), (70, 20)), _line((0, 5), (100, 5))],
            "highway": ["residential", "footway", "footway"],
            "width_m": [7.0, 1.0, 1.0],
            "width_estimate": [False, True, True],
            "drivable": [True, False, False],
            "bridge": False,
            "tunnel": False,
            "area": False,
        }
    )
    wl, gates, c = wall_gates.cut_gates(_walls(_line((0, 0), (100, 0))), ways, None)
    assert c["wall_gates"] == 2 and c["wall_way_crossings"] == 2  # the way along the wall is no crossing
    (x0, z0, y0, a0, w0, h0, t0), (x1, _, _, _, w1, _, _) = sorted(gates)
    assert (x0, z0, y0, h0, t0) == (30.0, 0.0, 200.0, 8.0, 2.0) and abs(a0) < 1e-6
    assert w0 == 8.0 and w1 == 3.0  # road width + 1 m; a path at least 3 m
    assert len(wl) == 3 and abs(shapely.length(wl["geometry"].to_numpy()).sum() - (100 - 8 - 3)) < 1e-6


def test_gate_is_cut_for_a_rail_line_and_a_short_tunnel_through_a_wall(monkeypatch):
    monkeypatch.setattr(wall_gates, "sample_dem", lambda dem, x, z: np.full(len(x), 200.0))
    ways = pd.DataFrame(
        {
            "geometry": [_line((80, -10), (80, 10)), _line((50, -150), (50, 150))],
            "highway": ["footway", "service"],
            "width_m": [1.0, 4.0],
            "width_estimate": [True, False],
            "drivable": [False, True],
            "bridge": False,
            "tunnel": [True, True],  # a gateway mapped as a 20 m tunnel; a long road tunnel under the wall
            "area": False,
        }
    )
    rail = pd.DataFrame(
        {
            "geometry": [_line((30, -50), (30, 50)), _line((10, -50), (10, 50))],
            "railway": ["funicular", "tram"],
            "bridge": [False, True],  # the tram crosses over the wall on a bridge
            "tunnel": False,
        }
    )
    _, gates, c = wall_gates.cut_gates(_walls(_line((0, 0), (100, 0))), ways, None, rail)
    assert c["wall_gates"] == 2  # the funicular and the short passage; not the long tunnel or the bridge
    (x0, *_, w0, _, _), (x1, *_, w1, _, _) = sorted(gates)
    assert (x0, w0) == (30.0, 4.0) and (x1, w1) == (80.0, 3.0)


def test_entrances_snap_to_the_outline_with_outward_normals_and_dedupe():
    foot = np.array([box(0, 0, 20, 20)], dtype=object)
    out = entrances.Outlines(foot)
    rows, c = entrances.build(
        out,
        osm_xz=np.array([[10.0, -1.0], [50.0, 50.0]]),  # the second is far from any building
        osm_tag=["main", "yes"],
        osm_width=[None, "1.2"],
        osm_shop=np.array([False, False]),
        way_xz=np.array([[10.5, 0.0], [20.0, 10.0]]),  # the first is 0.5 m from the OSM entrance: dropped
        way_service=np.array([False, True]),
        spot_xz=np.array([[2.0, 10.0], [10.0, 25.0]]),  # a church 2 m inside; a shop 5 m outside
        spot_kind=np.array([9, 2]),
        ground=lambda xz: np.full(len(xz), 195.0),
    )
    assert c["entrances"] == len(rows) == 4 and c["by_source"] == {"osm": 1, "way": 1, "spot": 2}
    by = {(r[5], round(r[0])): r for r in rows}
    main = by[(0, 10)]
    assert main[1] == 0.0 and abs(abs(main[3]) - math.pi / 2) < 1e-3 and main[2] == 195.0 and main[4] == 3.0
    assert math.isclose(main[3], -math.pi / 2, abs_tol=1e-3)  # outward = -z side of this box
    service = by[(2, 20)]
    assert abs(service[3]) < 1e-3 and service[4] == 1.6
    church = by[(0, 0)]
    assert abs(abs(church[3]) - math.pi) < 1e-3 and church[4] == 3.0
    shop = by[(1, 10)]
    assert shop[1] == 20.0 and math.isclose(shop[3], math.pi / 2, abs_tol=1e-3)


class _Hm:
    def deck_width(self, xz):
        return np.full(len(xz), 10.0)


def test_walking_band_stays_inside_parapets_and_off_building_walls():
    p = [np.array([[0, 0.0], [50, 0.0]])] * 2
    lim = peds_clip.parapet_limits(_Hm(), p, np.array([True, True]), np.array([False, True]))
    assert lim[0] == 10.0 - 1.2 and np.isinf(lim[1])  # a sidewalk of a road deck is not limited
    foot = np.array([box(0, 4, 50, 20)], dtype=object)  # a wall 4 m from the centreline
    b = peds_clip.building_limits(
        [np.array([[0, 0.0], [50, 0.0]])], np.array([True]), np.array([2.5]), np.array([3.0]), foot
    )
    assert math.isclose(b[0], 2 * (4 - 2.5 - 0.5))  # the band's outer edge stays 0.5 m off the wall
    far = peds_clip.building_limits(
        [np.array([[0, 0.0], [50, 0.0]])], np.array([True]), np.array([2.5]), np.array([3.0]), foot[:0]
    )
    assert np.isinf(far[0])


def test_deck_rises_over_a_building_it_cannot_cap_and_eases_back_at_2_5_percent(monkeypatch):
    from prague_pipeline.pack import bridge_heights, bridge_lift
    from prague_pipeline.pack import lines as ln

    class Dem:  # flat ground at 100 m
        pass

    # BridgeHeights samples the DEM in its own module (split out of lines.py)
    flat = lambda dem, x, z: np.full(len(x), 100.0)  # noqa: E731
    monkeypatch.setattr(ln, "sample_dem", flat)
    monkeypatch.setattr(bridge_heights, "sample_dem", flat)
    geom = _line((0, 0), (400, 0))
    lines = _lines([(geom, 0, 3)])
    bh = ln.BridgeHeights(
        np.array([0]), ends={0: (np.array([[0.0, 0.0], [400.0, 0.0]]), np.array([100.5, 100.5]))}
    )
    foot = np.array([box(180, -20, 220, 20)], dtype=object)  # a hall under the middle of the deck
    top = np.array([103.2])
    before = bh.heights(0, np.array([[200.0, 0.0]]), Dem())[0]  # 100.5: the deck is below the roof
    out = bridge_lift.building_clearance(lines, bh, Dem(), foot, top)
    assert out["clearance_buildings"] == 1 and out["clearance_groups"] == 1
    xs = np.array([[x, 0.0] for x in (180.0, 200.0, 220.0, 260.0, 400.0)])
    h = bh.heights(0, xs, Dem())
    want = top[0] + bridge_lift.CLEARANCE_M + bridge_lift.DECK_DEPTH_M - bridge_lift.DECK_LIFT_M
    assert before < top[0] and (h[:3] >= want - 1e-6).all()  # the underside clears the roof by 0.6 m
    assert np.isclose(h[3], want - 0.025 * 40)  # eased back at 2.5 % from the footprint edge
    assert np.all(np.diff(h[2:]) <= 1e-9) and h[4] >= before - 1e-9
    # a deck already clear of the roof is left alone
    bh2 = ln.BridgeHeights(np.array([0]), ends=bh.ends)
    assert (
        bridge_lift.building_clearance(lines, bh2, Dem(), foot, np.array([95.0]))["clearance_buildings"] == 0
    )
    assert not bh2.clear
