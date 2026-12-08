"""Unit tests for the small rules of the December 2026 finish round: metro gaps buried between
tunnels, and no kerbside parking under a terrain step."""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import shapely

from prague_pipeline.pack.lines import SUBWAY_GAP_M, bury_subway_gaps
from prague_pipeline.pack.sim_network import wall_sides


def _rail(rows):
    return gpd.GeoDataFrame(
        {
            "railway": [r[0] for r in rows],
            "tunnel": [r[1] for r in rows],
            "bridge": [r[2] for r in rows],
        },
        geometry=[shapely.LineString(r[3]) for r in rows],
    )


def test_a_short_metro_piece_between_two_tunnels_goes_underground():
    rail = _rail(
        [
            ("subway", True, False, [(0, 0), (500, 0)]),
            ("subway", False, False, [(500, 0), (600, 0)]),  # the gap
            ("subway", True, False, [(600, 0), (1200, 0)]),
            ("subway", False, False, [(1200, 0), (1200 + SUBWAY_GAP_M + 50, 0)]),  # open, long
            ("tram", False, False, [(0, 10), (100, 10)]),
        ]
    )
    out, n = bury_subway_gaps(rail)
    assert n == 1
    assert out["tunnel"].tolist() == [True, True, True, False, False]
    assert not rail["tunnel"].iloc[1]  # the input is left as it was


def test_a_metro_piece_with_one_open_end_stays():
    rail = _rail(
        [
            ("subway", True, False, [(0, 0), (500, 0)]),
            ("subway", False, False, [(500, 0), (600, 0)]),
        ]
    )
    _, n = bury_subway_gaps(rail)
    assert n == 0


def test_a_wall_beside_one_kerb_flags_that_side_only():
    road = np.array([[0.0, 0.0], [100.0, 0.0]])  # + side = left of travel = +z here
    wall_left = np.array([[0.0, 6.0], [100.0, 6.0]])  # 6 m off the centreline, half width 4
    sides = wall_sides([road], np.array([4.0]), [wall_left])
    assert sides.tolist() == [[True, False]]
    sides = wall_sides([road], np.array([4.0]), [wall_left * [1, -1]])
    assert sides.tolist() == [[False, True]]


def test_a_wall_well_away_from_the_kerb_leaves_parking():
    road = np.array([[0.0, 0.0], [100.0, 0.0]])
    far = np.array([[0.0, 15.0], [100.0, 15.0]])
    assert wall_sides([road], np.array([4.0]), [far]).tolist() == [[False, False]]
    assert wall_sides([road], np.array([4.0]), []).tolist() == [[False, False]]


def test_the_ground_between_twin_portals_is_cut_to_their_level():
    from prague_pipeline.pack.portals import Portal, trenches

    # two road tubes heading north (+z into the hill), openings 6 m apart, tracks at 10 and 11 m
    p = Portal(x=0.0, z=0.0, dx=0.0, dz=1.0, half=4.0, kind=0, track=10.0, cover=False)
    q = Portal(x=14.0, z=0.0, dx=0.0, dz=1.0, half=4.0, kind=0, track=11.0, cover=False)
    x, z = np.meshgrid(np.arange(-10.0, 25.0, 1.0), np.arange(-20.0, 5.0, 1.0))
    x, z = x.ravel(), z.ravel()
    h = np.full(x.shape, 14.0)  # a bank 3-4 m high all over
    trenches([p, q], h, x, z)
    mid = (np.abs(x - 7.0) < 0.5) & (z < 0) & (z > -10)
    assert np.allclose(h[mid], 10.5)  # halfway between the two tracks
    far = (x < -8) & (z < 0)
    assert np.allclose(h[far], 14.0)  # beyond the outer edges the bank stays
    lone = np.full(x.shape, 14.0)
    trenches([p, Portal(x=60.0, z=0.0, dx=0.0, dz=1.0, half=4.0, kind=0, track=11.0)], lone, x, z)
    assert np.allclose(lone[mid], 14.0)  # no twin: the ground between stays


def test_a_mouth_under_flat_ground_dips_below_it_at_the_grade_limit():
    from prague_pipeline.pack.grading import DIP_MAX_M, STEP_M, _dip

    v = np.full(40, 190.0)  # a street draped on flat ground, the mouth at its end
    assert _dip(v, True, 186.0, 0.08)
    assert v[-1] == 186.0
    assert np.all(np.diff(v) <= 0.08 * STEP_M + 1e-9)  # falls at most at the grade limit
    assert v[0] == 190.0  # far from the mouth it stays
    w = np.full(40, 190.0)
    _dip(w, False, 150.0, 0.08)  # a tunnel tag starting in an open trough: at most DIP_MAX_M
    assert w[0] == 190.0 - DIP_MAX_M
    assert not _dip(np.full(10, 180.0), True, 186.0, 0.08)  # already low enough


def test_wall_pieces_join_under_a_bridge_deck():
    """The quay wall goes on under a bridge (Palackého most, user 2026-12-08): pieces 60 m apart are one
    wall when a deck passes over the gap, and stay two without one (no DEM given)."""
    from prague_pipeline.pack.steps import Step, _join

    def piece(x0, x1):
        xz = np.column_stack([np.linspace(x0, x1, 6), np.zeros(6)])
        return Step(xz, np.full(6, 197.0), np.full(6, 188.0), "osm_wall")

    pieces = [piece(0, 50), piece(110, 160)]
    deck = shapely.box(70, -15, 90, 15)
    assert len(_join(pieces, decks=deck)) == 1
    assert len(_join(pieces)) == 2
    assert len(_join(pieces, decks=shapely.box(70, 20, 90, 40))) == 2  # a deck beside the gap


def test_deck_apron_stops_at_a_wall():
    """A deck end's apron raises the ground at its height on its own side of a quay wall only (the
    Palackého most apron raised a mound on the Náplavka side, user 2026-12-08)."""
    from types import SimpleNamespace

    from prague_pipeline.pack.grading import deck_aprons
    from prague_pipeline.pack.steps import Step, Terrace

    # upper side on the left of travel: x > 0
    wall = Step(np.array([[0.0, 50.0], [0.0, -50.0]]), np.full(2, 197.0), np.full(2, 188.0), "osm_wall")
    P = SimpleNamespace(aprons=[[3.0, 0.0, 197.0, 8.0]])
    x = np.array([5.0, -5.0])
    z = np.zeros(2)
    h = np.array([196.0, 188.0])
    deck_aprons(P, h, x, z, 5.0, Terrace([wall]))
    assert h[0] == 197.0 and h[1] == 188.0


def test_deck_apron_hanging_past_a_wall_leaves_the_lower_quay():
    """A deck end 3 m out over the lower quay (Palackého most over Náplavka, user 2026-12-08): its apron
    raises the street on top of the wall, not the quay under the deck."""
    from types import SimpleNamespace

    from prague_pipeline.pack.grading import deck_aprons
    from prague_pipeline.pack.steps import Step, Terrace

    wall = Step(np.array([[0.0, 50.0], [0.0, -50.0]]), np.full(2, 197.0), np.full(2, 188.0), "osm_wall")
    P = SimpleNamespace(aprons=[[-3.0, 0.0, 197.0, 8.0]])
    x = np.array([4.0, -2.0, -6.0])
    z = np.zeros(3)
    h = np.array([196.0, 188.0, 188.0])
    deck_aprons(P, h, x, z, 5.0, Terrace([wall]))
    assert h[0] == 197.0 and h[1] == 188.0 and h[2] == 188.0


def test_a_wall_end_at_a_crossing_keeps_its_full_height():
    """Stairs cross the Letná wall through a cut (user 2026-12-08): the ends either side of the passage
    are not free (no taper into a green V); an end with nothing crossing past it still is, and a road
    running along the foot does not cross."""
    import shapely

    from prague_pipeline.pack.steps import Step, Terrace

    a = Step(np.array([[0.0, 0.0], [40.0, 0.0]]), np.full(2, 200.0), np.full(2, 194.0), "lines")
    b = Step(np.array([[48.0, 0.0], [90.0, 0.0]]), np.full(2, 200.0), np.full(2, 194.0), "lines")
    stairs = shapely.LineString([(44.0, -15.0), (44.0, 15.0)])
    foot = shapely.LineString([(-20.0, 4.0), (110.0, 4.0)])
    t = Terrace([a, b], np.array([stairs, foot], dtype=object), np.array([1.0, 3.0]), np.zeros(2, bool))
    assert t.free.tolist() == [[True, False], [False, True]]


def test_twin_portals_headwalls_are_closed_between_them():
    """Twin mouths (the Blanka pair at Sparta, user 2026-12-08): a drawn wall closes the headwall line
    between their openings, so no terrain slopes from the terrace into the cutting there."""
    from prague_pipeline.pack.portals import Portal
    from prague_pipeline.pack.steps import from_portals

    p = Portal(x=0.0, z=0.0, dx=0.0, dz=1.0, half=4.0, kind=0, track=10.0)
    q = Portal(x=13.0, z=0.0, dx=0.0, dz=1.0, half=4.0, kind=0, track=10.5)
    st = from_portals([p, q])
    med = [s for s in st if s.source == "portal_median"]
    assert len(med) == 1
    seg = np.hypot(*np.diff(med[0].xz, axis=0).T)
    assert 2.5 < seg.max() < 2.7  # 13 m apart: openings 8 m wide, headwalls 1.2 m beyond each side
    k = int(np.argmax(seg))  # ... and it runs on along both headwalls past one terrain cell (5 m)
    assert seg[:k].sum() > 5.0 and seg[k + 1 :].sum() > 5.0
    assert med[0].top.min() > med[0].bottom.max()


def test_a_track_dips_at_its_mouth_unless_a_deck_ends_on_its_own_track():
    """Vyšehrad: the deck ends on the track 30 m out, through a second line (no dip); Těšnov: the rail
    viaduct ends beside the tram mouth, not on its track (the trams dip under the junction)."""
    from shapely import LineString

    from prague_pipeline.pack import grading

    geoms = np.array([LineString([(0, 0), (20, 0)]), LineString([(20, 0), (60, 0)])], dtype=object)
    length = shapely.length(geoms)
    rail = np.array([True, True])
    ends = shapely.STRtree(np.concatenate([shapely.get_point(geoms, 0), shapely.get_point(geoms, -1)]))

    def dips(deck_xz):
        decks = shapely.STRtree(shapely.points([deck_xz]))
        return not grading._track_from_deck(0, False, geoms, length, rail, ends, decks)

    assert not dips((30.0, 0.0))  # mouth at x 0, deck end 30 m along the joined track
    assert dips((10.0, 12.0))  # a deck ending 12 m beside the track
    assert dips((55.0, 0.0))  # on the track, but 55 m out


def test_a_road_mouth_takes_the_level_of_the_tracks_in_its_tunnel():
    """Vyšehrad: trams run in the road tunnel; the short road line rose 1.6 m onto the rock at the
    shared mouth while the tracks stayed level. A road mouth away from any track keeps its profile."""
    from shapely import LineString

    from prague_pipeline.pack import grading

    step = grading.STEP_M
    road = LineString([(0, 0), (20, 0)])  # mouth at its end (x 20)
    track = LineString([(0, 3), (20, 3)])
    lone = LineString([(0, 100), (20, 100)])  # a road mouth with no track near
    geoms = np.array([road, track, lone], dtype=object)
    count = (np.ceil(shapely.length(geoms) / step).astype(np.int64) + 1).clip(2)
    start = np.r_[0, np.cumsum(count)[:-1]]
    h = np.full(int(count.sum()), 193.0)
    rise = np.linspace(193.0, 194.6, int(count[0]))
    h[start[0] : start[0] + count[0]] = rise
    h[start[2] : start[2] + count[2]] = rise
    ps = np.array([False, False, False])
    pe = np.array([True, True, True])
    rail = np.array([False, True, False])
    grade = np.array([grading.ROAD_GRADE_MAX, grading.RAIL_GRADE_MAX, grading.ROAD_GRADE_MAX])
    assert grading._shared_mouths(geoms, start, count, h, ps, pe, rail, grade) == 1
    assert abs(h[start[0] + count[0] - 1] - 193.0) < 1e-6  # the road's mouth at the tracks' level
    assert abs(h[start[2] + count[2] - 1] - 194.6) < 1e-6  # the lone road untouched
