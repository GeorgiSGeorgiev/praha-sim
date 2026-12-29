"""Terrain grading under roads (pack/grading.py) and shore-aware carving (pack/terrain_tiles.py)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import LineString, Polygon

from prague_pipeline.pack import grading, lines
from prague_pipeline.pack.frame import krovak_to_scene, scene_to_krovak
from prague_pipeline.pack.terrain_tiles import carve, grid_xz
from prague_pipeline.terrain import Grid


def _slope_dem() -> Grid:
    """A 5 m DEM around the scene origin: flat at 200 m south of z = -6 (north of an east-west road at
    z = 0), rising 0.6 m per metre to the north (a steep bank like Letná), plus 0.5 m bumps."""
    e0, n0 = scene_to_krovak(np.array([-400.0]), np.array([400.0]))
    e1, n1 = scene_to_krovak(np.array([400.0]), np.array([-400.0]))
    w, s = float(min(e0[0], e1[0])) - 50, float(min(n0[0], n1[0])) - 50
    ea, no = float(max(e0[0], e1[0])) + 50, float(max(n0[0], n1[0])) + 50
    cols, rows = int((ea - w) / 5), int((no - s) / 5)
    ce = w + (np.arange(cols) + 0.5) * 5
    cn = no - (np.arange(rows) + 0.5) * 5
    E, N = np.meshgrid(ce, cn)
    x, z = krovak_to_scene(E.ravel(), N.ravel())
    north = -z
    h = 200 + 0.6 * np.clip(north - 6, 0, None) + 0.5 * np.sin(x / 9.0)
    return Grid(h.reshape(rows, cols).astype(np.float32), w, no, 5.0)


def _lines(bridge: bool = False) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "geometry": [LineString([(-300, 0), (300, 0)])],
            "kind": [lines.KIND_ROAD],
            "cls": [3],
            "bridge": [bridge],
            "drivable": [True],
            "width_m": [12.0],
        }
    )


def test_kinds_match_lines_module():
    assert (grading.KIND_ROAD, grading.KIND_RAIL) == (lines.KIND_ROAD, lines.KIND_RAIL)


def test_a_street_that_runs_on_beyond_the_height_model_keeps_a_level():
    out = _lines().assign(geometry=[LineString([(-300, 0), (3000, 0)])])
    assert np.isfinite(grading.profiles(out, _slope_dem()).h).all()


def test_profile_is_smooth_and_follows_the_road_level():
    dem = _slope_dem()
    P = grading.profiles(_lines(), dem)
    assert len(P) == 1
    h = P.h[P.start[0] : P.start[0] + P.count[0]]
    inner = h[10:-10]
    assert abs(float(np.median(inner)) - 200) < 0.6  # the road level, not the bank above it
    k = np.arange(len(inner))
    fit = np.polyval(np.polyfit(k, inner, 1), k)
    assert float(np.abs(inner - fit).max()) < 0.4  # 1.0 m peak-to-peak bumps are smoothed out


def test_grade_flattens_the_road_band_and_leaves_far_terrain():
    dem = _slope_dem()
    P = grading.profiles(_lines(), dem)
    x, z, _n = grid_xz(-1, -1, 10.0)  # tile (-1, -1) holds the road's west half along its south edge
    keep = (x > -250) & (x < -50)
    x, z = x[keep], z[keep]
    h0 = grading.sample_dem(dem, x, z)
    h = h0.copy()
    changed = grading.grade(P, h, x, z, 10.0)
    assert changed > 0
    band = np.abs(z) <= 6 + 7.5  # carriageway plus the flat margin
    assert float(np.ptp(h[band])) < 1.0  # road and its margin agree (no bank inside the road)
    assert float(np.ptp(h0[band])) > 3.0  # while the raw DEM rides up the bank there
    far = np.abs(z) > 6 + 7.5 + 10 + 1
    assert np.allclose(h[far], h0[far], equal_nan=True)


def test_bridges_are_not_graded():
    P = grading.profiles(_lines(bridge=True), _slope_dem())
    assert len(P) == 0
    h = np.zeros(4)
    assert grading.grade(P, h, np.zeros(4), np.zeros(4), 10.0) == 0


def test_carve_keeps_vertices_near_the_shore():
    pond = Polygon([(0, 0), (100, 0), (100, 100), (0, 100)])
    xs, zs = np.meshgrid(np.arange(5, 100, 10.0), np.arange(5, 100, 10.0))
    x, z = xs.ravel(), zs.ravel()
    h = np.full(len(x), 190.0)
    carve(h, x, z, [(pond, 185.0)], keep_m=10.0)
    shore = shapely.distance(pond.boundary, shapely.points(x, z))
    assert np.all(h[shore < 10] == 190.0)
    assert np.all(h[shore >= 10] == 184.0)


class _FakeDecks:
    """A slab group whose deck is level at `y` and whose single line (row 0) ends at the origin."""

    def __init__(self, y: float):
        self.group = np.array([0])
        self.planes = {0: (y, 0.0, 0.0)}
        self.y = y

    def heights(self, row, xz, dem, lift=True):
        return np.full(len(xz), self.y)


def _yard(deck_y: float, level: float = 210.0):
    """Three ground tracks in a chain (30 m, 30 m, 300 m) leaving a slab deck at x = 0, all at `level`."""
    geoms = np.array(
        [LineString([(0, 0), (30, 0)]), LineString([(30, 0), (60, 0)]), LineString([(60, 0), (360, 0)])]
    )
    length = shapely.length(geoms)
    count = (np.ceil(length / grading.STEP_M).astype(int) + 1).clip(2)
    start = np.r_[0, np.cumsum(count)[:-1]]
    P = grading.Profiles(
        geoms, np.full(3, 1.5), start, count, length, np.full(int(count.sum()), level), shapely.STRtree(geoms)
    )
    P.rail = np.ones(3, dtype=bool)
    deck = pd.DataFrame(
        {"geometry": [LineString([(-20, 0), (0, 0)])], "kind": [lines.KIND_RAIL], "bridge": [True]}
    )
    return P, deck, _FakeDecks(deck_y)


def _profile(P, i):
    return P.h[P.start[i] : P.start[i] + P.count[i]]


def test_yard_tracks_ease_onto_the_deck_across_joints():
    P, deck, bh = _yard(deck_y=207.5)  # the deck is 2.5 m below the yard level
    assert grading.meet_slab_decks(P, deck, bh, None) == 1
    a, b, c = (_profile(P, i) for i in range(3))
    assert a[0] == 207.5  # the track meets the deck exactly
    # continuous across the joints (the old per-line ease left a 2.5 m step at the end of line 0)
    assert abs(a[-1] - b[0]) < 1e-9 and abs(b[-1] - c[0]) < 1e-9
    joined = np.concatenate([a, b[1:], c[1:]])
    # no steeper than the grade the ramp was sized for, and back at the yard level beyond the ramp
    assert np.abs(np.diff(joined)).max() / grading.STEP_M <= grading.DECK_GRADE_MAX + 1e-6
    assert joined[-1] == 210.0 and np.all(np.diff(joined) >= -1e-9)


def test_meet_slab_decks_without_planes_does_nothing():
    P, deck, bh = _yard(207.5)
    bh.planes = {}
    assert grading.meet_slab_decks(P, deck, bh, None) == 0
    assert np.all(P.h == 210.0)


def test_paths_are_graded_where_no_road_grades_the_ground():
    # a promenade across the bank at z = -100 (the Letná slope) and a pavement beside the road at z = -8
    dem = _slope_dem()
    walk = pd.DataFrame(
        {
            "geometry": [LineString([(-300, -100), (300, -100)]), LineString([(-300, -8), (300, -8)])],
            "kind": [lines.KIND_ROAD] * 2,
            "cls": [11, 11],
            "bridge": [False] * 2,
            "drivable": [False] * 2,
            "width_m": [2.0] * 2,
        }
    )
    both = pd.concat([_lines(), walk], ignore_index=True)
    x, z, _n = grid_xz(-1, -1, 10.0)
    keep = (x > -250) & (x < -50)
    x, z = x[keep], z[keep]
    h0 = grading.sample_dem(dem, x, z)
    roads = h0.copy()
    grading.grade(grading.profiles(both, dem), roads, x, z, 10.0)
    P = grading.profiles(both, dem)
    P.paths = grading.profiles(both, dem, paths=True)
    assert len(P.paths) == 2
    h = h0.copy()
    grading.grade(P, h, x, z, 10.0)
    on_road = np.abs(z) <= 6 + 7.5
    assert np.allclose(h[on_road], roads[on_road])  # the road and its flat margin stay the road's
    near_road = np.abs(z) <= 6 + 7.5 + 10
    on = np.abs(z + 100) < 0.5
    assert np.allclose(h[on], grading.sample_dem(dem, x[on], z[on]), atol=0.6)  # the path's own level
    # the cells above and below it come towards the path level: no 6 m cross-fall over 10 m
    for dz in (-10, 10):
        side = np.abs(z + 100 + dz) < 0.5
        assert float(np.abs(h[side] - h[on]).max()) < 0.5 * float(np.abs(h0[side] - h0[on]).min())
    far = np.abs(z + 100) > 1 + 5 + 10 + 1
    assert np.allclose(h[far & ~near_road], h0[far & ~near_road], equal_nan=True)


def test_a_path_on_the_bank_above_a_road_keeps_its_level_in_the_road_blend():
    # Letná: the path on the bank 13 m above the embankment road's edge was pulled 4-5 m down
    dem = _slope_dem()
    path = pd.DataFrame(
        {
            "geometry": [LineString([(-300, -20), (300, -20)])],
            "kind": [lines.KIND_ROAD],
            "cls": [11],
            "bridge": [False],
            "drivable": [False],
            "width_m": [2.0],
        }
    )
    both = pd.concat([_lines(), path], ignore_index=True)
    x, z, _n = grid_xz(-1, -1, 10.0)
    keep = (x > -250) & (x < -50) & (np.abs(z + 20) < 0.5)
    x, z = x[keep], z[keep]
    P = grading.profiles(both, dem)
    P.paths = grading.profiles(both, dem, paths=True)
    h = grading.sample_dem(dem, x, z)
    grading.grade(P, h, x, z, 10.0)
    assert np.allclose(h, 200 + 0.6 * 14, atol=0.6)


def _street_and_tube():
    """An underpass mouth at the origin, its tube running to +z; a street crossing over it 6 m behind
    the headwall (along x, graded 2 m under the crown) and a track beside (x = 20, at 180 m)."""
    from prague_pipeline.pack.portals import Portal

    geoms = np.array([LineString([(-60, 6), (60, 6)]), LineString([(20, -60), (20, 60)])])
    length = shapely.length(geoms)
    count = (np.ceil(length / grading.STEP_M).astype(int) + 1).clip(2)
    start = np.r_[0, np.cumsum(count)[:-1]]
    h = np.r_[np.full(count[0], 186.0), np.full(count[1], 180.0)]
    P = grading.Profiles(geoms, np.array([3.75, 1.5]), start, count, length, h, shapely.STRtree(geoms))
    P.rail = np.array([False, True])
    p = Portal(0.0, 0.0, 0.0, 1.0, 4.5, 1, track=183.0, cover=False, level=189.0)
    P.portals = [p]
    return P, p


def test_a_street_over_an_underpass_lies_flat_over_the_crown_and_eases_back():
    """Těšnov (user 2026-12-08): the street right behind the tram mouth was graded under the tube's
    crown; it is raised over the tube and eases back at UNDER_RAISE_GRADE, the track stays."""
    from prague_pipeline.pack.portals import DECK_M

    P, p = _street_and_tube()
    out = grading.raise_roads_over_underpasses(P)
    assert out["roads"] == 1
    road, track = _profile(P, 0), _profile(P, 1)
    s = np.arange(len(road)) * grading.STEP_M - 60.0  # x along the street
    need = p.crown + DECK_M
    over = np.abs(s) <= p.half + 1.2 + 3.75
    assert np.allclose(road[over], need)  # flat over the tube
    assert np.abs(np.diff(road)).max() / grading.STEP_M <= grading.UNDER_RAISE_GRADE + 1e-9
    assert road[0] == 186.0 and road[-1] == 186.0 and (track == 180.0).all()


def test_near_an_underpass_the_carriageway_takes_the_roads_level_not_the_terrace():
    P, p = _street_and_tube()
    xs, zs = np.meshgrid(np.arange(-30.0, 31.0, 5.0), np.arange(-10.0, 21.0, 5.0))
    x, z = xs.ravel(), zs.ravel()
    h = np.where(np.arange(len(x)) % 2 == 0, 189.0, 186.0)  # terrace and street levels alternating
    n = grading.roads_on_their_level(P, h, x, z, 5.0)
    assert n > 0
    on_road = (np.abs(z - 6.0) <= 3.75 + 0.75 * 5.0) & (np.abs(x - 20.0) - 1.5 > np.abs(z - 6.0) - 3.75)
    assert np.allclose(h[on_road], 186.0)  # under the headwall top: the margin over the tube too
    beside_track = np.abs(x - 20.0) <= 1.5
    assert not np.allclose(h[beside_track], 186.0)  # the track's own vertices are left alone


def test_over_the_tube_a_higher_road_alongside_keeps_its_margin_off_the_backfill():
    """Těšnov north mouth: a street alongside the tube at the higher level claimed the backfill's
    vertices beside it, 2.25 m over the headwall top. Its carriageway still lies on its profile."""
    P, p = _street_and_tube()
    P.h[: P.count[0]] = p.top + 3.0
    xs, zs = np.meshgrid(np.arange(-30.0, 31.0, 5.0), np.arange(-10.0, 21.0, 5.0))
    x, z = xs.ravel(), zs.ravel()
    h = np.full(len(x), p.top)
    grading.roads_on_their_level(P, h, x, z, 5.0)
    margin_over_tube = (np.abs(x) <= p.half) & (z >= 0) & (np.abs(z - 6.0) > 3.75)
    carriageway = (np.abs(z - 6.0) <= 3.75) & (np.abs(x) <= 15)
    assert margin_over_tube.any() and np.allclose(h[margin_over_tube], p.top)
    assert np.allclose(h[carriageway], p.top + 3.0)
