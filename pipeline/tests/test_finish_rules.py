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

    wall = Step(np.array([[0.0, -50.0], [0.0, 50.0]]), np.full(2, 197.0), np.full(2, 188.0), "osm_wall")
    P = SimpleNamespace(aprons=[[3.0, 0.0, 197.0, 8.0]])
    x = np.array([5.0, -5.0])
    z = np.zeros(2)
    h = np.array([196.0, 188.0])
    deck_aprons(P, h, x, z, 5.0, Terrace([wall]))
    assert h[0] == 197.0 and h[1] == 188.0
