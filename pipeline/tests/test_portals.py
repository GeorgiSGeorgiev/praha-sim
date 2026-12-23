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


def test_a_road_and_a_tram_mouth_in_one_opening_are_not_twins():
    """Vyšehrad: the road and tram portals of one tunnel stand 0.1 m apart; twins are side by side."""
    from prague_pipeline.pack.portals import Portal, _twins, same_opening

    road = Portal(0.0, 0.0, 0.0, -1.0, 4.8, 0)
    tram = Portal(0.1, 0.0, -0.05, -1.0, 4.7, 1)
    tube = Portal(12.0, 0.0, 0.0, -1.0, 4.8, 0)  # a second tube beside the first
    for p in (road, tram, tube):
        p.track = 193.0
    assert same_opening(road, tram) and not same_opening(road, tube)
    assert _twins([road, tram, tube]) == [(road, tube), (tram, tube)]


def test_approach_walls_stand_beside_the_whole_opening_of_a_multi_track_portal(monkeypatch):
    """A portal over two tracks is centred between them; its walls were laid out from one track and
    stood inside the opening on that side (main station, Těšnov, user 2026-12-08)."""
    from prague_pipeline.pack import approach
    from prague_pipeline.pack.grading import STEP_M, Profiles

    monkeypatch.setattr(approach, "sample_dem", lambda dem, x, z: np.full(np.shape(x), 220.0))

    def profiles(lines):
        geoms = np.array(lines, dtype=object)
        n = (np.ceil(shapely.length(geoms) / STEP_M).astype(np.int64) + 1).clip(2)
        P = Profiles(
            geoms,
            np.full(len(geoms), 1.5),
            np.r_[0, np.cumsum(n)[:-1]],
            n,
            shapely.length(geoms),
            np.full(int(n.sum()), 200.0),
            shapely.STRtree(geoms),
        )
        P.rail = np.ones(len(geoms), dtype=bool)
        return P

    # two tracks, their mouths at x 0 (z 0 and z 4), going out west; one portal over both, centred at z 2
    two = profiles(
        [shapely.LineString([(0.0, 0.0), (-80.0, 0.0)]), shapely.LineString([(0.0, 4.0), (-80.0, 4.0)])]
    )
    P = two
    p = Portal(0.0, 2.0, 1.0, 0.0, 4.0, 1)  # into the tunnel: east; centred 2 m south (+z) of the track
    p.track = 200.0
    walls, _ = approach.find([p], P, None)
    assert len(walls) == 2 and p.walled
    for xz, _top, _bottom in walls:
        out = xz[xz[:, 0] < -2.0]  # the part along the approach, west of the headwall
        assert np.allclose(np.abs(out[:, 1] - 2.0), 4.0 + approach.WALL_IN_M, atol=0.05)
    # a single track in an opening widened by a stub keeps its walls about itself (Těšnov trams)
    q = Portal(0.0, 2.0, 1.0, 0.0, 4.0, 1)
    q.track = 200.0
    walls, _ = approach.find([q], profiles([shapely.LineString([(0.0, 0.0), (-80.0, 0.0)])]), None)
    for xz, _top, _bottom in walls:
        out = xz[xz[:, 0] < -2.0]
        assert np.allclose(np.abs(out[:, 1]), 4.0 + approach.WALL_IN_M, atol=0.05)


def test_the_cutting_floor_reaches_each_wall_of_its_own():
    """A track sharing the opening pushes one wall further out, and a wall moves up to CLEAR_M off a
    grid corner onto its upper side: the floor reaches each wall's own line and that far past it (a
    corner inside the drawn Těšnov wall kept the street level: the trams on a 1.3 m ramp, 2026-12-08)."""
    from prague_pipeline.pack import portals

    p = Portal(0.0, 0.0, 1.0, 0.0, 4.0, 1)  # into the tunnel: east; the approach runs out west
    p.track = 200.0
    s = np.arange(0.0, 81.0, 2.0)
    p.floor = (shapely.LineString([(0.0, 0.0), (-80.0, 0.0)]), s, np.full(len(s), 200.0), 80.0, 1.7)
    p.wall_sides, p.wall_offs, p.wall_off = (1.0, -1.0), (4.3, 6.0), 4.3  # left of the way out: -z
    z = np.array([-4.6, -4.7, 6.3, 6.4])  # each wall's offset + step_grid.CLEAR_M (0.35 m) between
    h = np.full(4, 210.0)
    portals._floor(p, h, np.full(4, -30.0), z)
    assert h.tolist() == [200.0, 210.0, 200.0, 210.0]
    # the final left wall drawn 0.7 m further out (grid detours): its lower side decides
    p.wall_lines = (shapely.LineString([(0.0, -5.0), (-80.0, -5.0)]), None)  # upper side (-z) on its left
    z = np.array([-4.9, -5.1, -5.6])
    h = np.full(3, 210.0)
    portals._floor(p, h, np.full(3, -30.0), z)
    assert h.tolist() == [200.0, 210.0, 210.0]


def test_a_road_crossing_a_headwall_never_cuts_the_opening():
    """The magistrála crosses the main station's tunnel mouths: its hole took the whole headwall step
    and the ground sloped through the openings (user 2026-12-08). Only the wings may be cut."""
    import geopandas as gpd

    from prague_pipeline.pack.steps import clear_crossings, from_portals

    p = Portal(0.0, 0.0, 0.0, 1.0, 5.0, 1)  # headwall along x, opening |x| <= 5
    p.track = 200.0
    heads = from_portals([p])
    road = gpd.GeoDataFrame(
        {"kind": [0], "cls": [3], "bridge": [False], "width_m": [24.0]},
        geometry=[shapely.LineString([(-2.0, -30.0), (2.0, 30.0)])],  # a wide street across the mouth
    )
    cut, n = clear_crossings(heads, road, np.inf)
    heads_only = [st for st in cut if st.source == "portal"]
    assert n >= 1 and not any(abs(st.xz[:, 0]).min() < 5.0 for st in heads_only)  # without keep: gone
    kept, n = clear_crossings(heads, road, np.inf, [h.keep for h in heads])
    span = shapely.LineString([(-5.0, 0.9), (5.0, 0.9)])
    assert n >= 1 and any(shapely.LineString(st.xz).buffer(0.2).contains(span) for st in kept)
    # beside a walled side the run past the opening stays too: a road cut it 0.9 m past the Těšnov
    # tram opening, and the corner cell was the step's uncut end cell (a 2.6 m wedge inside)
    p.wall_sides = (1.0, -1.0)
    heads = from_portals([p])
    side = gpd.GeoDataFrame(
        {"kind": [0], "cls": [9], "bridge": [False], "width_m": [5.0]},
        geometry=[shapely.LineString([(8.0, -30.0), (8.0, 30.0)])],  # a lane across the run past x 5
    )
    kept, _ = clear_crossings(heads, side, np.inf, [h.keep for h in heads])
    run = shapely.LineString([(-10.0, 0.9), (10.0, 0.9)])
    assert any(shapely.LineString(st.xz).buffer(0.2).contains(run) for st in kept)


def test_an_underpass_trench_leaves_the_road_beside_its_opening():
    """Beside the Vyšehrad road tunnel the trench's cell of margin cut the main road running past the
    opening 6.7 m deep (user 2026-12-08): road vertices outside the opening keep their level."""
    from prague_pipeline.pack.portals import trenches

    p = Portal(0.0, 0.0, 0.0, 1.0, 11.0, 0, track=198.7, cover=False, level=205.5)
    xs, zs = np.meshgrid(np.arange(-20.0, 21.0, 5.0), np.arange(-10.0, 1.0, 5.0))
    x, z = xs.ravel(), zs.ravel()
    h = np.full(len(x), 205.4)
    roads = np.abs(x + 15.0) <= 3.0  # a road along x = -15, 4 m past the opening's edge
    trenches([p], h, x, z, 5.0, roads)
    assert np.allclose(h[roads], 205.4)
    assert np.allclose(h[np.abs(x) <= 10.0], 198.7)  # the opening is cut
    h[:] = 205.4
    trenches([p], h, x, z, 5.0)  # without the roads: the cell of margin is cut as before
    assert np.allclose(h[roads], 198.7)


def test_a_street_over_the_tube_keeps_its_own_level_not_the_tunnels():
    p = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 0, track=100.0, cover=False, level=106.0)
    x, z = np.array([4.0, 4.0]), np.array([0.0, 4.0])
    h = np.array([100.0, 100.0])  # the tunnel's own road, graded a cell past the mouth, pulled both down

    def on_line(x, z):
        return np.ones(len(x), dtype=bool)

    def over(x, z):
        return np.array([106.0, np.nan])[: len(x)]

    shape_terrain([p], h, x, z, cell=5.0, on_line=on_line, over=over)
    assert h[0] == 106.0
