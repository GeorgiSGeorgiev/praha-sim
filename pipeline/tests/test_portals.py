"""Tunnel portals: one portal per tunnel mouth, pointing into the tunnel, ground shaped around it."""

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.pack.portals import Portal, find_portals, mark_cover, shape_terrain


def _lines(rows):
    return pd.DataFrame(
        [
            {
                "geometry": shapely.LineString(c),
                "kind": k,
                "width_m": 7.0,
                "portal_start": ps,
                "portal_end": pe,
                "cls": 4,
                "bridge": False,
            }
            for c, k, ps, pe in rows
        ]
    )


def test_two_ground_lines_meeting_one_mouth_make_one_portal_facing_the_tunnel():
    lines = _lines(
        [
            ([(-50, 30), (0, 0)], 0, False, True),  # two ramps reach the mouth from different headings
            ([(-50, -30), (0, 0)], 0, False, True),
            ([(0, 0), (300, 0)], 2, False, False),  # the tunnel runs east
        ]
    )
    ports = find_portals(lines)
    assert len(ports) == 1
    assert ports[0].dx > 0.99 and abs(ports[0].dz) < 0.01


def test_cover_rises_behind_the_headwall_and_the_cutting_stays_at_track_level():
    p = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 0, track=100.0)
    x = np.array([-8.0, 2.0, 20.0, 20.0])
    z = np.array([0.0, 0.0, 0.0, 60.0])
    h = np.array([104.0, 101.0, 101.0, 101.0])
    shape_terrain([p], h, x, z, cell=10.0)
    assert h[0] == 100.0  # in front: cut down to the track
    assert h[1] == 107.5  # right behind the wall: the hill (a terrain step runs along the wall)
    assert h[2] >= p.crown + 2.0 - 1e-6  # over the tube: crown plus cover
    assert h[3] == 101.0  # far to the side: untouched


def test_no_hill_over_a_tube_that_runs_under_a_rail_yard():
    p = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 1, track=100.0)
    yard = np.array([shapely.LineString([(15, -40), (15, 40)])])  # tracks crossing over the tube
    assert mark_cover([p], yard) == 1 and not p.cover
    q = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 1, track=100.0)
    approach = np.array([shapely.LineString([(-60, 0), (0, 0)])])  # its own approach only
    assert mark_cover([q], approach) == 0 and q.cover


def test_ground_behind_a_headwall_reaches_its_top_also_under_a_rail_yard():
    p = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 1, track=100.0, cover=False)
    x = np.array([6.0, 6.0, 30.0])
    z = np.array([0.0, 5.0, 0.0])
    h = np.array([103.0, 103.0, 103.0])
    shape_terrain([p], h, x, z, cell=5.0)
    assert h[0] >= p.crown + 2.0 - 1e-6 and h[1] >= p.crown + 2.0 - 1e-6  # the wall's back is buried
    assert h[2] == 103.0  # further back the yard keeps its ground


def test_banks_beside_the_cutting_rise_smoothly_but_not_on_a_road_or_into_a_hill():
    p = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 0, track=100.0)
    top = p.crown + 2.0
    x = np.array([-4.0, -20.0, -4.0, -4.0, -60.0])
    z = np.array([8.0, 8.0, -8.0, 9.0, 8.0])
    h = np.array([101.0, 101.0, 101.0, 120.0, 101.0])

    def on_line(px, pz):
        return np.isclose(pz, -8.0)  # a street runs along that side

    shape_terrain([p], h, x, z, cell=5.0, on_line=on_line)
    assert abs(h[0] - (top - 4 * 0.25)) < 0.5  # beside the wall: near its top
    assert 101.0 < h[1] < h[0]  # falling towards the open
    assert h[2] <= 101.0  # the street is not raised (the cutting may still blend it down)
    assert h[3] > h[0] + 5  # a hill higher than the bank stays a hill (the bank never lowers)
    assert h[4] == 101.0  # beyond the bank's length: untouched


def test_headwall_and_opening_lie_across_the_mouth():
    from prague_pipeline.pack.portals import WALL_SIDE_M, headwall, opening

    p = Portal(10.0, 0.0, 1.0, 0.0, 3.0, 1, track=100.0)
    w, o = headwall(p), opening(p)
    assert abs(w.length - 2 * (3.0 + WALL_SIDE_M)) < 1e-9 and abs(o.length - 6.0) < 1e-9
    path_over = shapely.LineString([(0, 0), (20, 0)])  # along the track through the opening
    path_side = shapely.LineString([(0, 3.8), (20, 3.8)])  # through the solid wall beside the arch
    assert w.intersects(path_over) and o.intersects(path_over)
    assert w.intersects(path_side) and not o.intersects(path_side)


def test_a_tunnel_passing_under_a_mouth_does_not_turn_its_portal_round():
    lines = _lines(
        [
            ([(-60, 0), (0, 0)], 1, False, True),  # the approach, its mouth at x = 0
            ([(3, 0), (80, 0)], 3, False, False),  # its tunnel, mapped from 3 m in, runs on east
            ([(1, -100), (1, 100)], 3, False, False),  # another tunnel crosses under, 1 m from the mouth
        ]
    )
    (p,) = find_portals(lines)
    assert p.dx > 0.9  # into its own tunnel (east), not along the other one


def test_mouths_join_one_portal_through_a_chain_of_neighbours():
    # three tracks entering one tunnel, 10 m apart: the last is near only the middle one (listed last)
    lines = _lines(
        [
            ([(-50, 0), (0, 0)], 1, False, True),
            ([(-50, 20), (0, 20)], 1, False, True),
            ([(-50, 10), (0, 10)], 1, False, True),
            ([(0, 10), (300, 10)], 3, False, False),
        ]
    )
    assert len(find_portals(lines)) == 1


def test_a_neighbouring_portals_bank_never_refills_a_cutting():
    a = Portal(0.0, 0.0, 1.0, 0.0, 6.0, 1, track=100.0)  # a wide portal and a narrow one beside it
    b = Portal(0.0, 10.0, 1.0, 0.0, 2.9, 1, track=100.0)
    x, z = np.array([-6.0, -10.0]), np.array([10.0, 10.0])  # in front of b, in a's bank zone
    h = np.array([101.0, 101.0])
    shape_terrain([a, b], h, x, z, cell=10.0)
    assert np.all(h <= 100.0 + 1e-9)


def test_tunnel_heights_come_from_the_portals_of_the_same_kind_not_any_line_ending_over_it():
    from prague_pipeline.pack import grading
    from prague_pipeline.pack import lines as ln
    from prague_pipeline.terrain import Grid

    dem = Grid(np.full((200, 200), 120.0, dtype=np.float32), -2000.0, 2000.0, 20.0)
    rows = [
        ([(-60, 0), (0, 0)], ln.KIND_RAIL, False, True),  # the track into the west mouth
        ([(300, 0), (360, 0)], ln.KIND_RAIL, True, False),  # out of the east mouth
        ([(0, 0), (300, 0)], ln.KIND_RAIL_TUNNEL, False, False),
        ([(20, 40), (20, 0)], ln.KIND_ROAD, False, False),  # a street ending over the tunnel
    ]
    df = _lines(rows).assign(cls=1)
    P = grading.profiles(df, dem)
    P.h[:] = 100.0  # graded track at 100 m; the street (row 3) on the DEM at 120 m
    street = int(np.flatnonzero(P.row == 3)[0])
    P.h[P.start[street] : P.start[street] + P.count[street]] = 120.0
    th = ln.tunnel_heights(df, P, dem)
    hs = th.heights(2, np.array([[10.0, 0.0], [20.0, 0.0], [150.0, 0.0]]))
    assert np.allclose(hs, 100.0, atol=0.01)  # level between the mouths, not lifted to the street


def test_an_underpass_opening_fits_under_the_street_behind_it():
    """A tram underpass under a junction (Těšnov, user 2026-12-08): the opening is lowered to fit under
    the street level behind the mouth (never below the minimum clearance) and the headwall top is the
    street, not crown + cover 9 m over the track."""
    from prague_pipeline.pack.portals import DECK_M, MIN_OPEN

    p = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 1, track=186.0, cover=False, level=191.5)
    assert p.crown == 191.5 - DECK_M and p.top == 191.5
    low = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 1, track=186.0, cover=False, level=189.0)
    assert low.crown == 186.0 + MIN_OPEN[1] and low.top == low.crown + DECK_M
    hill = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 1, track=186.0, cover=True, level=189.0)
    assert hill.crown == 193.0 and hill.top == 195.0  # a hill over the tube is still raised


def test_ground_takes_the_side_of_the_headwalls_final_step_line():
    """The step behind the headwall moved off a grid vertex (step_grid) to 2.4 m behind the mouth: a
    vertex 1.5 m behind the mouth is then in front of it and stays at track level, or its cut cell leant
    from the cutting up into the opening (Sparta, user 2026-12-08)."""
    p = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 0, track=100.0, cover=False, level=108.0)
    x, z = np.array([1.5, 3.5, -2.0]), np.array([0.0, 0.0, 0.0])
    h = np.full(3, 104.0)
    shape_terrain([p], h, x, z, cell=5.0)
    assert h[1] > 107.0 and h[2] == 100.0
    assert h[0] > 107.0  # without the final line: 1.5 m is past the 0.9 m headwall
    p.back = [shapely.LineString([(2.4, 4.2), (2.4, -4.2)])]  # right to left facing +x: hill on the left
    h = np.full(3, 104.0)
    shape_terrain([p], h, x, z, cell=5.0)
    assert h[0] == 100.0 and h[1] > 107.0 and h[2] == 100.0
