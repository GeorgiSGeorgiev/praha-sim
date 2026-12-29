"""Terrain steps (pack/steps.py): a street 8 m above the tracks beside it, with a retaining wall
between them (Husitská under the main station's yard, user report 2026-12-04)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import LineString

from prague_pipeline.pack import grading, steps
from prague_pipeline.pack import lines as ln
from prague_pipeline.pack.frame import krovak_to_scene, scene_to_krovak
from prague_pipeline.pack.step_core import Step, _join, simplify
from prague_pipeline.terrain import Grid

UPPER, LOWER, WALL_Z = 200.0, 192.0, 7.0


def _wall_dem(bank: float = 0.0) -> Grid:
    """5 m DEM: UPPER where scene z > WALL_Z, LOWER below it; with a `bank`, a slope that wide."""
    e0, n0 = scene_to_krovak(np.array([-300.0]), np.array([200.0]))
    e1, n1 = scene_to_krovak(np.array([300.0]), np.array([-200.0]))
    w, s = float(min(e0[0], e1[0])) - 50, float(min(n0[0], n1[0])) - 50
    ea, no = float(max(e0[0], e1[0])) + 50, float(max(n0[0], n1[0])) + 50
    cols, rows = int((ea - w) / 5), int((no - s) / 5)
    E, N = np.meshgrid(w + (np.arange(cols) + 0.5) * 5, no - (np.arange(rows) + 0.5) * 5)
    _, z = krovak_to_scene(E.ravel(), N.ravel())
    t = np.clip((z - WALL_Z) / bank + 0.5, 0, 1) if bank else (z > WALL_Z).astype(float)
    h = LOWER + (UPPER - LOWER) * t
    return Grid(h.reshape(rows, cols).astype(np.float32), w, no, 5.0)


def _lines(rows: list[tuple]) -> pd.DataFrame:
    """rows: (coords, kind, cls, width); none is a bridge."""
    return pd.DataFrame(
        {
            "geometry": [LineString(c) for c, *_ in rows],
            "kind": [r[1] for r in rows],
            "cls": [r[2] for r in rows],
            "bridge": False,
            "width_m": [float(r[3]) for r in rows],
        }
    )


STREET = ([(-150.0, 14.0), (150.0, 14.0)], ln.KIND_ROAD, 3, 10.0)  # edges at z 9 .. 19
TRACK = ([(-150.0, 0.0), (150.0, 0.0)], ln.KIND_RAIL, 1, 4.0)  # edges at z -2 .. 2
RAMP = ([(-3.0, 3.0), (3.0, 8.0)], ln.KIND_ROAD, 14, 3.0)  # stairs from the tracks up to the street


def _find(rows, bank: float = 0.0):
    dem = _wall_dem(bank)
    df = _lines(rows)
    return steps.find(grading.profiles(df, dem), None, np.zeros(0, dtype=object), dem, df)


def test_a_street_above_the_tracks_gets_one_step_where_the_dem_drops():
    found, counts = _find([STREET, TRACK])
    assert counts["kept"] == 1
    st = found[0]
    inner = np.abs(st.xz[:, 0]) < 100
    assert np.all((st.xz[inner, 1] > 4.5) & (st.xz[inner, 1] < 9.0))  # at the wall (z 7), between the edges
    d = np.diff(st.xz[inner], axis=0)  # a smooth line (simplified: few vertices, gentle turns)
    assert np.abs(d[:, 1] / np.maximum(np.abs(d[:, 0]), 1e-9)).max() < 0.15
    assert np.allclose(st.top[inner], UPPER, atol=0.3)
    assert np.allclose(st.bottom[inner], LOWER, atol=0.3)
    # the upper side is on the left of travel
    a, b = st.xz[0], st.xz[-1]
    assert (b[0] - a[0]) * (14.0 - a[1]) - (b[1] - a[1]) * (0.0 - a[0]) > 0


def test_lines_far_apart_meet_on_a_slope_not_a_wall():
    far = ([(-150.0, 25.0), (150.0, 25.0)], ln.KIND_ROAD, 3, 10.0)  # 18 m between edges, 8 m rise
    found, counts = _find([far, TRACK], bank=18.0)  # a 1:2.25 bank between them
    assert counts["kept"] == 0 and not found
    found, counts = _find([far, TRACK])  # the same lines with a wall between them
    assert counts["kept"] == 1


def test_a_track_beside_a_street_stands_on_a_wall_even_where_the_dem_shows_a_slope():
    near = ([(-150.0, 18.0), (150.0, 18.0)], ln.KIND_ROAD, 3, 10.0)  # 11 m between edges, 8 m rise
    found, counts = _find([near, TRACK], bank=11.0)  # the DEM: an even 1:1.4 bank
    assert counts["kept"] == 1
    foot = ([(-150.0, 18.0), (150.0, 18.0)], ln.KIND_ROAD, 13, 3.0)  # a footway there: no wall
    found, counts = _find([foot, TRACK], bank=11.0)
    assert counts["kept"] == 0


def test_stairs_crossing_the_wall_cut_the_step():
    found, counts = _find([STREET, TRACK, RAMP])
    assert counts["crossings_cut"] >= 1
    for st in found:  # no step under the ramp
        g = LineString(st.xz)
        assert g.distance(LineString(RAMP[0])) >= RAMP[3] / 2 + steps.CROSS_CLEAR_M - 0.1  # polygonal buffer
    assert len(found) >= 2


def test_terrace_lifts_the_upper_side_and_lowers_the_lower_side():
    found, _ = _find([STREET, TRACK])
    t = steps.Terrace(found)
    x = np.array([0.0, 0.0, 0.0, 0.0, 200.0])
    # beside it up and down, a level platform 20 m out, too far, past its end
    z = np.array([9.0, 2.0, 5.5 + 19.0, 5.5 + 45.0, 9.0])
    h = np.full(5, 196.0)
    t.apply(h, x, z, 10.0)
    assert abs(h[0] - UPPER) < 0.3
    assert abs(h[1] - LOWER) < 0.3
    assert abs(h[2] - UPPER) < 0.3
    assert h[3] == 196.0 and h[4] == 196.0


def test_steps_go_into_every_tile_they_reach_at_lod_0_and_1():
    found, _ = _find([STREET, TRACK])
    tiles: dict = {}
    assert steps.add_to_tiles(tiles, found, 0, 10.0) >= 2  # x -150..150 spans tiles -1 and 0
    assert {k[0] for k in tiles} >= {-1, 0}
    assert all(t.kind == steps.KIND_STEP for v in tiles.values() for t in v)
    assert steps.add_to_tiles({}, found, 2, 50.0) == 0


def test_a_portal_gets_a_step_behind_its_headwall_but_no_terrace():
    from prague_pipeline.pack.portals import Portal

    p = Portal(0.0, 0.0, 1.0, 0.0, 6.0, ln.KIND_RAIL, track=190.0)  # into the hill towards +x
    found, counts = steps.find(None, None, np.zeros(0, dtype=object), _wall_dem(), _lines([TRACK]), [p])
    assert counts["portal_headwalls"] == 1 and counts["portal_runs"] == 2
    st = [s for s in found if s.source == "portal"][0]
    assert np.allclose(st.xz[:, 0], 0.9) and st.top[0] == p.crown + 2.0 and st.bottom[0] == 190.0
    a, b = st.xz[0], st.xz[-1]  # the hill (+x) on the left of travel
    assert (b[0] - a[0]) * (0.0 - a[1]) - (b[1] - a[1]) * (5.0 - a[0]) > 0
    assert not steps.Terrace(found).steps
    tiles: dict = {}
    steps.add_to_tiles(tiles, found, 0, 10.0)
    assert {t.cls for v in tiles.values() for t in v} == {0, 1}  # the runs past its sides are drawn
    # past each side without an approach wall a drawn wall runs on from one cell inside its end (the
    # Letná headwall's undrawn run showed the tube through a slot beside it, user 2026-12-08), first:
    # the renderer keeps the first step line through a cell
    runs = [s for s in found if s.source == "portal_run"]
    order = [id(s) for s in found]
    assert order.index(id(runs[0])) < order.index(id(st))
    w = p.half + 1.2
    for r in runs:
        u = r.xz[:, 1]
        assert np.allclose(r.xz[:, 0], 0.9, atol=0.4) and abs(u).max() >= w + 5.9 and abs(u).min() <= w - 5.9
        assert (r.top == st.top[0]).all() and (r.bottom == 190.0).all()
    assert not steps.Terrace(found).steps


def test_pieces_of_one_wall_are_joined_and_levelled():
    def piece(x0, x1, top):
        xs = np.arange(x0, x1 + 0.1, 4.0)
        return steps.Step(
            np.column_stack([xs, np.zeros_like(xs)]), np.full(len(xs), top), np.full(len(xs), 190.0), "lines"
        )

    a, b = piece(0.0, 40.0, 200.0), piece(50.0, 90.0, 202.0)  # a 10 m gap, heading on
    joined = steps._join([b, a])
    assert len(joined) == 1 and joined[0].xz[0, 0] == 0.0 and joined[0].xz[-1, 0] == 90.0
    level = steps._level(joined[0])
    assert np.all(np.diff(level.top) >= -1e-9)  # climbs steadily from 200 to 202, no jump
    assert np.abs(np.diff(level.top)).max() < 0.5
    side = piece(50.0, 90.0, 202.0)
    side.xz[:, 1] += 30.0  # a wall elsewhere is not joined
    assert len(steps._join([a, side])) == 2


def test_pieces_meeting_at_a_corner_across_a_short_gap_are_joined():
    # the main station's terrace wall kept an 11 m hole where its pieces met at 39 degrees (user 2026-12-17)
    def piece(x0, x1, z):
        xs = np.arange(x0, x1 + 0.1, 4.0)
        return steps.Step(
            np.column_stack([xs, np.full_like(xs, z)]),
            np.full(len(xs), 200.0),
            np.full(len(xs), 190.0),
            "lines",
        )

    a = piece(0.0, 40.0, 0.0)
    assert len(steps._join([a, piece(48.5, 90.0, 7.0)])) == 1  # an 11 m gap turning 39 degrees
    assert len(steps._join([a, piece(45.0, 90.0, 8.7)])) == 2  # 60 degrees: another wall


def test_two_footways_on_a_bank_stay_on_the_slope_but_a_sheer_drop_between_them_is_a_wall():
    upper = ([(-150.0, 13.0), (150.0, 13.0)], ln.KIND_ROAD, 11, 2.0)  # edges 10 m apart, 8 m rise
    lower = ([(-150.0, 1.0), (150.0, 1.0)], ln.KIND_ROAD, 13, 2.0)
    for bank, kept in ((8.0, 0), (0.0, 1)):  # an even bank (the Letná slope); the DEM drops at once
        dem = _wall_dem(bank)
        df = _lines([upper, lower])
        P = grading.profiles(df, dem)
        _, counts = steps.find(P, grading.profiles(df, dem, paths=True), np.zeros(0, dtype=object), dem, df)
        assert counts["kept"] == kept


def test_terrace_keeps_a_vertex_graded_to_one_level_on_that_side():
    # the end of a short step curls: by direction a track at the foot reads as the upper side
    found, _ = _find([STREET, TRACK])
    t = steps.Terrace(found)
    x = np.array([0.0, 0.0])
    z = np.array([9.0, 2.0])  # upper side and lower side by direction
    h = np.array([LOWER + 0.3, UPPER - 0.3])  # graded to the other level
    t.apply(h, x, z, 10.0)
    assert abs(h[0] - LOWER) < 0.5 and abs(h[1] - UPPER) < 0.5


def test_terrace_keeps_the_upper_side_when_a_lower_road_blend_spilled_past_the_wall():
    # the track's grading reached past the wall foot: the vertex above the wall reads at the low
    # level, but the line that graded it runs on the other side, so it stays on top (Letná)
    found, _ = _find([STREET, TRACK])
    lines = np.array([LineString(STREET[0]), LineString(TRACK[0])], dtype=object)
    x, z = np.array([0.0, 0.0]), np.array([9.0, 2.0])
    h = np.array([LOWER + 0.3, UPPER - 0.3])
    half = np.array([5.0, 2.0])
    steps.Terrace(found, lines, half).apply(h, x, z, 10.0)  # nearest lines on the vertices' own sides
    assert abs(h[0] - LOWER) < 0.5 and abs(h[1] - UPPER) < 0.5
    h = np.array([LOWER + 0.3])
    steps.Terrace(found, lines[1:], half[1:]).apply(h, x[:1], z[:1], 10.0)  # the track, 9 m below the wall
    assert abs(h[0] - UPPER) < 0.5
    h = np.array([LOWER + 0.3])  # but inside the track's own band (a wall mapped at its edge) it stays low
    steps.Terrace(found, lines[1:], np.array([8.8])).apply(h, x[:1], z[:1], 10.0)
    assert abs(h[0] - LOWER) < 0.5
    h = np.array([LOWER + 0.3])  # a road's band does not: the wall mapped inside its edge stands
    steps.Terrace(found, lines[1:], np.array([8.0]), np.array([False])).apply(h, x[:1], z[:1], 10.0)
    assert abs(h[0] - UPPER) < 0.5
    h = np.array([LOWER + 0.3])  # nor a road's band reaching 0.3 m past the wall (Letná V, 2026-12-08)
    steps.Terrace(found, lines[1:], np.array([9.8]), np.array([False])).apply(h, x[:1], z[:1], 10.0)
    assert abs(h[0] - UPPER) < 0.5


def test_terrace_never_raises_the_lower_side_nor_lowers_the_upper_side():
    # the slope below a castle wall falls on past the foot: houses there stay out of the ground
    found, _ = _find([STREET, TRACK])
    t = steps.Terrace(found)
    # beyond the ledge at the wall (LEDGE_CELLS): a hill behind the top, a drop below the foot
    x, z = np.array([0.0, 0.0]), np.array([WALL_Z + 20.0, WALL_Z - 20.0])
    h = np.array([UPPER + 3.0, LOWER - 4.0])
    t.apply(h, x, z, 10.0)
    assert h[0] == UPPER + 3.0 and h[1] == LOWER - 4.0


def test_the_cells_at_the_wall_take_its_top_and_foot_exactly():
    # the hill rising right behind the wall left its top in teeth (the main station's east wall,
    # user 2026-12-07): the corners of the cells the wall cuts are its coping and its foot
    found, _ = _find([STREET, TRACK])
    t = steps.Terrace(found)
    x, z = np.zeros(4), np.array([WALL_Z + 2.0, WALL_Z + 9.0, WALL_Z - 2.0, WALL_Z - 9.0])
    h = np.array([UPPER + 3.0, UPPER + 6.0, LOWER - 4.0, LOWER - 2.0])
    t.apply(h, x, z, 10.0)
    top, foot = found[0].top.mean(), found[0].bottom.mean()
    assert np.allclose(h[:2], top, atol=0.3) and np.allclose(h[2:], foot, atol=0.3)


def test_a_vertex_inside_a_road_takes_the_level_nearest_the_road():
    # a wall mapped into the carriageway: the vertex lies on the upper side by geometry and a path
    # bench graded it high, but it is inside the road, so it goes to the foot (Letná wall's east end)
    found, _ = _find([STREET, TRACK])
    road = np.array([LineString(TRACK[0])], dtype=object)
    levels = (np.array([0]), np.array([76]), np.full(76, LOWER), 4.0)
    h = np.array([UPPER - 0.3])
    steps.Terrace(found, road, np.array([10.0]), np.array([False]), levels).apply(
        h, np.array([0.0]), np.array([9.0]), 10.0
    )
    assert abs(h[0] - LOWER) < 0.5


def test_a_path_ending_at_the_wall_top_does_not_cut_it():
    end = ([(0.0, 30.0), (0.0, 6.5)], ln.KIND_ROAD, 13, 2.0)  # down to the wall's edge, not past it
    found, counts = _find([STREET, TRACK, end])
    assert counts["crossings_cut"] == 0
    assert len(found) == 1


def test_only_ends_with_no_other_step_near_are_free():
    a = LineString([(0.0, 0.0), (20.0, 0.0)])
    b = LineString([(20.5, 0.0), (20.5, 20.0)])  # a corner at a's end
    c = LineString([(100.0, 0.0), (120.0, 0.0)])
    free = steps.free_ends(np.array([a, b, c], dtype=object))
    assert free.tolist() == [[True, False], [False, True], [True, True]]


def test_a_wall_piece_overlapping_the_end_of_another_is_joined():
    def piece(x0, x1):
        xz = np.column_stack([np.arange(x0, x1 + 0.1, 4.0), np.zeros(int((x1 - x0) / 4) + 1)])
        return steps.Step(xz, np.full(len(xz), 10.0), np.full(len(xz), 6.0), "lines")

    out = steps._join([piece(0.0, 40.0), piece(36.0, 72.0)])  # 4 m of overlap
    assert len(out) == 1
    assert np.all(np.diff(out[0].xz[:, 0]) > 0)  # no doubling back


def test_a_road_under_a_sheer_rise_with_nothing_on_top_gets_a_wall_at_its_edge():
    # nábřeží Edvarda Beneše under the Letná slope (user 2026-12-07; pack/edge_walls.py)
    road = ([(-150.0, 0.0), (150.0, 0.0)], ln.KIND_ROAD, 3, 8.0)  # edges at z -4 .. 4, the rise at z 7
    found, counts = _find([road])
    assert counts["from_line_edges"] >= 1 and counts["kept"] >= 1
    st = max(found, key=lambda s: len(s.xz))
    inner = np.abs(st.xz[:, 0]) < 100
    assert np.all((st.xz[inner, 1] > 3.5) & (st.xz[inner, 1] < 9.0))
    assert np.all(st.top[inner] - st.bottom[inner] > 5.0)
    a, b = st.xz[0], st.xz[-1]  # the upper side (z > 7) on the left of travel
    assert (b[0] - a[0]) * (20.0 - a[1]) - (b[1] - a[1]) * (0.0 - a[0]) > 0


def test_a_road_under_a_bank_gets_no_edge_wall():
    road = ([(-150.0, 0.0), (150.0, 0.0)], ln.KIND_ROAD, 3, 8.0)
    found, counts = _find([road], bank=12.0)  # 8 m over 12 m: a 1:1.5 bank
    assert counts["from_line_edges"] == 0 and counts["kept"] == 0


def test_a_straight_wall_keeps_the_heights_along_it_when_simplified():
    # the foot follows the road down and rises to the top only at the headwall
    x = np.arange(0.0, 41.0, 2.0)
    foot = np.r_[np.linspace(191.0, 189.0, 20), 195.5]
    st = Step(np.column_stack([x, np.zeros(21)]), np.full(21, 195.5), foot, "approach")
    r = simplify(st, 0.5)
    assert len(r.xz) <= 5
    s = np.interp(x, r.xz[:, 0], r.bottom)
    assert np.abs(s - foot).max() < 0.25 and np.allclose(r.top, 195.5)


def test_a_wall_cut_for_a_path_that_does_not_cross_it_is_whole_again():
    """The Petřín terrace at -1639, 1272 kept a 13 m hole where a path bends at the wall's edge."""
    dem = _wall_dem()

    def piece(x0: float, x1: float) -> Step:
        return Step(np.array([[x0, WALL_Z], [x1, WALL_Z]]), np.full(2, UPPER), np.full(2, LOWER), "osm")

    beside = shapely.STRtree([LineString([(-10, WALL_Z + 20), (0, WALL_Z + 4), (10, WALL_Z + 20)])])
    through = shapely.STRtree([LineString([(0, WALL_Z - 20), (0, WALL_Z + 20)])])
    assert len(_join([piece(-30, -6), piece(7, 30)], dem, block=beside)) == 1
    assert len(_join([piece(-30, -6), piece(7, 30)], dem, block=through)) == 2


def test_ground_beside_a_wall_without_height_stays_where_it_is():
    """An approach wall starts with no height: a pit 10 m deep in the main station's tracks (1177, 212)."""
    top = np.array([194.0, 194.0, 199.0, 199.0])
    wall = Step(np.array([[-40.0, 0.0], [0.0, 0.0], [5.0, 0.0], [40.0, 0.0]]), top, np.full(4, 194.0), "osm")
    track = np.array([LineString([(-40, -30), (0, -30)])], dtype=object)
    levels = (np.array([0]), np.array([11]), np.full(11, 205.0), 4.0)
    h = np.full(40, 205.0)
    z = -np.arange(1.0, 41.0)
    steps.Terrace([wall], track, np.array([1.6]), np.array([True]), levels).apply(
        h, np.full(40, -20.0), z, 5.0
    )
    assert np.allclose(h[10:], 205.0)


def test_a_wall_joined_under_a_deck_reaches_the_ground_behind_it(monkeypatch):
    # straight from end to end it stood 3 m under the abutment: a trench across the tracks (1141, -1163)
    monkeypatch.setattr(
        "prague_pipeline.pack.step_core.sample_dem", lambda d, x, z: np.where(z > 0, 9.0, 4.0)
    )

    def piece(x0, x1):
        x = np.arange(x0, x1 + 1, 4.0)
        return Step(np.column_stack([x, 0 * x]), np.full(len(x), 6.0), np.full(len(x), 3.0), "osm")

    decks = shapely.box(30, -20, 60, 20)
    (w,) = _join([piece(0, 24), piece(64, 90)], object(), decks)
    mid = (w.xz[:, 0] > 26) & (w.xz[:, 0] < 62)
    assert mid.sum() >= 5
    assert (w.top[mid] == 9).all() and (w.bottom[mid] == 3).all()
    assert (w.top[~mid] == 6).all()


def _step(points, top, foot, source="edge") -> Step:
    n = len(points)
    return Step(np.array(points, float), np.full(n, float(top)), np.full(n, float(foot)), source)


def test_walls_on_two_levels_of_ground_are_not_joined():
    """Mlýnská (user 2026-12-29): the wall by the tracks and the one by the street under their bridge."""
    a = _step([(0, 0), (10, 0), (20, 0)], 191, 188.5)
    low, level = [(26, 0), (36, 0), (46, 0)], [(26, 0), (36, 0), (46, 0)]
    assert len(_join([a, _step(low, 189, 184.5)])) == 2
    assert len(_join([a, _step(level, 191, 188.0)])) == 1
    assert len(_join([a, _step(level, 187, 184.5)])) == 1  # down a slope the top goes with the foot


def test_a_wall_takes_the_level_of_a_line_along_it_not_of_one_that_crosses():
    geoms = [LineString([(-60, -3), (60, -3)]), LineString([(5, -40), (5, 40)])]
    count = np.array([int(np.ceil(g.length / grading.STEP_M)) + 1 for g in geoms])
    start = np.r_[0, np.cumsum(count)[:-1]]
    h = np.repeat([188.0, 186.5], count)
    g = np.array(geoms, dtype=object)
    P = grading.Profiles(g, np.array([1.6, 3.8]), start, count, shapely.length(g), h, shapely.STRtree(g))
    wall = _step([(x, 0) for x in range(-40, 41, 8)], 192, 188.4)
    steps.level_on_lines([wall], P)
    assert np.allclose(wall.bottom, 188.0)


def test_a_pavement_close_under_a_yard_has_a_wall_beside_it():
    """-1455, -2238 (user 2026-12-29): 0.8 m between the pavement and the edge of the yard road over it."""
    rows = [
        ([(-60, 0), (60, 0)], 3.8, 196.5),  # the yard
        ([(-60, 5.6), (60, 5.6)], 1.0, 194.0),  # the pavement
    ]
    g = np.array([LineString(r[0]) for r in rows], dtype=object)
    count = np.ceil(shapely.length(g) / grading.STEP_M).astype(int) + 1
    P = grading.Profiles(
        g,
        np.array([r[1] for r in rows]),
        np.r_[0, np.cumsum(count)[:-1]],
        count,
        shapely.length(g),
        np.repeat([r[2] for r in rows], count),
        shapely.STRtree(g),
    )
    P.kind_of = np.array([1, 0])
    found = steps.from_lines(P, _wall_dem(40.0))
    assert len(found) == 1
    assert np.all((found[0].xz[:, 1] > 3.8) & (found[0].xz[:, 1] < 4.7))
    assert np.allclose([found[0].top.mean(), found[0].bottom.mean()], [196.5, 194.0])
