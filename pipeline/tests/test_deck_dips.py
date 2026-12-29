"""Dips and humps at bridge ends and tunnel mouths (user report 2026-12-17): ends under IPR's deck model
(pack/deck_ends.lift_model_ends), ramps into deck ends capped at their grade (deck_ends.meet_deck_ends),
trams kept on their own track under a road bridge and short dips off a deck filled (pack/sim_heights.py,
pack/deck_gaps.py), streets beside a tunnel mouth evened out over the cutting (pack/grading.py)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import LineString, Polygon

from prague_pipeline.pack import deck_ends as de
from prague_pipeline.pack import deck_surface as ds
from prague_pipeline.pack import grading
from prague_pipeline.pack import lines as ln
from prague_pipeline.pack import sim_heights as sh
from prague_pipeline.pack import under as under_ground
from prague_pipeline.pack.frame import krovak_to_scene, scene_to_krovak
from prague_pipeline.terrain import Grid


def _dem(height) -> Grid:
    """5 m DEM over scene x, z in [-400, 400] x [-200, 200]; `height(x, z)` in metres."""
    e0, n0 = scene_to_krovak(np.array([-400.0]), np.array([200.0]))
    e1, n1 = scene_to_krovak(np.array([400.0]), np.array([-200.0]))
    w, s = float(min(e0[0], e1[0])) - 50, float(min(n0[0], n1[0])) - 50
    ea, no = float(max(e0[0], e1[0])) + 50, float(max(n0[0], n1[0])) + 50
    cols, rows = int((ea - w) / 5), int((no - s) / 5)
    E, N = np.meshgrid(w + (np.arange(cols) + 0.5) * 5, no - (np.arange(rows) + 0.5) * 5)
    x, z = krovak_to_scene(E.ravel(), N.ravel())
    return Grid(np.asarray(height(x, z), dtype=np.float32).reshape(rows, cols), w, no, 5.0)


def _lines(rows: list[tuple]) -> pd.DataFrame:
    """rows: (coords, kind, cls, width, bridge, layer)."""
    return pd.DataFrame(
        {
            "geometry": [LineString(c) for c, *_ in rows],
            "kind": [r[1] for r in rows],
            "cls": [r[2] for r in rows],
            "bridge": [r[4] for r in rows],
            "drivable": [r[1] == ln.KIND_ROAD for r in rows],
            "width_m": [float(r[3]) for r in rows],
            "layer": [r[5] for r in rows],
        }
    )


RIVER, BANK = 181.0, 194.0


def _river(x, z):
    return np.where(np.abs(x) > 300.0, BANK, RIVER)


def test_a_bridge_way_ending_mid_river_takes_the_deck_height_of_the_model():
    # Holešovický železniční most: a track way ended mid-river and pulled the deck 13 m down to the water
    dem = _river
    grid = _dem(dem)
    west = ([(-350.0, 0.0), (-10.0, 0.0)], ln.KIND_RAIL, 1, 3.2, True, 1)
    east = ([(10.0, 0.0), (350.0, 0.0)], ln.KIND_RAIL, 1, 3.2, True, 1)
    df = _lines([west, east])
    bh = ln.bridge_heights(df, grid)
    assert bh.group[0] != bh.group[1]
    top = BANK + ln.BRIDGE_CLEARANCE
    face = Polygon([(x, z, top) for x, z in [(-360, -6), (360, -6), (360, 6), (-360, 6), (-360, -6)]])
    surf = ds.faces_to_surface(np.array([face], dtype=object))
    counts = de.lift_model_ends(df, bh, grid, surf)
    assert counts["model_ends_lifted"] == 2
    mid = bh.heights(0, np.array([[-10.0, 0.0], [-180.0, 0.0]]), grid)
    assert np.abs(mid - top).max() < 0.3  # level across, no dip to the water


def test_a_footbridge_in_the_valley_under_a_deck_keeps_its_ends():
    grid = _dem(_river)
    foot = ([(-40.0, 5.0), (40.0, 5.0)], ln.KIND_ROAD, 11, 2.0, True, 1)
    df = _lines([foot])
    bh = ln.bridge_heights(df, grid)
    before = bh.ends[0][1].copy()
    face = Polygon([(x, z, 210.0) for x, z in [(-360, -6), (360, -6), (360, 6), (-360, 6), (-360, -6)]])
    de.lift_model_ends(df, bh, grid, ds.faces_to_surface(np.array([face], dtype=object)))
    assert np.allclose(bh.ends[0][1], before)  # the deck far above is another bridge


def test_a_track_at_the_deck_level_keeps_it_beside_a_piece_dipping_at_the_abutment():
    # Smíchov (user 2026-12-17): a 9 m track piece dipping at the abutment asked 5.4 m of the ramp, and
    # the track already at the deck's level beyond it rose 5 m
    top = 197.0
    grid = _dem(lambda x, z: np.where((x > 0) & (x < 10), 189.0, top))
    deck = ([(-300.0, 0.0), (2.0, 0.0)], ln.KIND_RAIL, 1, 3.2, True, 1)
    stub = ([(2.0, 0.0), (11.0, 0.0)], ln.KIND_RAIL, 1, 3.2, False, 0)
    track = ([(11.0, 0.0), (120.0, 0.0)], ln.KIND_RAIL, 1, 3.2, False, 0)
    df = _lines([deck, stub, track])
    bh = ln.bridge_heights(df, grid)
    P = grading.profiles(df, grid)
    de.meet_deck_ends(P, df, bh, grid)
    k = int(np.flatnonzero(P.row == 2)[0])
    h = P.h[P.start[k] : P.start[k] + P.count[k]]
    assert h.max() < top + 1.0


def test_a_tram_on_its_own_track_under_a_road_bridge_keeps_to_the_track():
    # Bubenská (user 2026-12-17): the tram ran along under the road bridge and took its deck height
    grid = _dem(lambda x, z: np.where(np.abs(x) > 200.0, 200.0, 188.0))
    road = ([(-250.0, 0.0), (250.0, 0.0)], ln.KIND_ROAD, 4, 8.0, True, 1)
    track = ([(-150.0, 1.0), (150.0, 1.0)], ln.KIND_RAIL, 2, 3.2, False, 0)
    df = _lines([road, track])
    bh = ln.bridge_heights(df, grid)
    hm = sh.HeightModel(df, bh, None, grid)
    xz = np.array([[x, 1.0] for x in np.arange(-100.0, 101.0, 20.0)])
    y, f = sh.annotate(hm, xz, "tram", road_gate=lambda p: np.ones(len(p), dtype=bool))
    assert not (f & sh.V_DECK).any() and (y == sh.DRAPE).all()
    assert hm.tram_kept_off_road_decks == len(xz)
    bus_y, bus_f = sh.annotate(hm, xz, "road", road_gate=lambda p: np.ones(len(p), dtype=bool))
    assert (bus_f & sh.V_DECK).all()  # a bus on the bridge still rides the deck


def test_a_short_dip_off_a_deck_is_filled_but_a_ramp_down_stays():
    grid = _dem(lambda x, z: np.full(np.shape(x), 195.0))
    df = _lines([([(-250.0, 0.0), (250.0, 0.0)], ln.KIND_ROAD, 4, 8.0, True, 1)])
    hm = sh.HeightModel(df, ln.bridge_heights(df, grid), None, grid)
    xz = np.array([[x, 0.0] for x in np.arange(0.0, 51.0, 10.0)])
    y = np.array([236.0, 236.2, 195.9, 196.1, 236.6, 236.8])  # two vertices took a valley deck
    f = np.full(6, sh.V_DECK, dtype=np.uint8)
    assert sh.fill_deck_dips(hm, xz, y, f) == 2
    assert np.abs(np.diff(y)).max() < 0.5
    ramp = np.array([236.0, 230.0, 222.0, 214.0, 206.0, 198.0])  # down a ramp: no climb back
    assert sh.fill_deck_dips(hm, xz, ramp, f.copy()) == 0


def _mouth_dem(x, z):
    """A street climbing 2.7 % with a 2.5 m dip at x = 0 (a cutting) and the same dip at x = 300."""
    base = 188.0 + 0.027 * (x + 100.0)
    dip = 2.5 * (np.exp(-(x**2) / 400.0) + np.exp(-((x - 300.0) ** 2) / 400.0))
    return base - dip


def test_a_street_beside_a_tunnel_mouth_runs_over_the_cutting_but_others_keep_their_dips():
    grid = _dem(_mouth_dem)
    near = ([(-100.0, 10.0), (100.0, 10.0)], ln.KIND_ROAD, 3, 8.0, False, 0)
    far = ([(200.0, 10.0), (390.0, 10.0)], ln.KIND_ROAD, 3, 8.0, False, 0)
    tram = ([(5.0, -120.0), (5.0, 0.0)], ln.KIND_RAIL, 2, 3.2, False, 0)  # ends at the mouth
    df = _lines([near, far, tram])
    df["portal_start"] = False
    df["portal_end"] = [False, False, True]
    P = grading.profiles(df, grid)
    assert P.mouth_loose == 1

    def dip(row: int) -> float:
        k = int(np.flatnonzero(P.row == row)[0])
        h = P.h[P.start[k] : P.start[k] + P.count[k]]
        chord = np.linspace(h[0], h[-1], len(h))
        return float((chord - h).max())

    assert dip(0) < 0.3  # an even grade over the cutting
    assert dip(1) > 1.5  # a street far from any mouth keeps what the DEM shows


def test_a_shape_starting_on_a_lower_deck_inside_the_bridge_starts_on_the_road():
    # Nuselský most: a bus shape's first vertex took the Metro C deck hung inside the bridge, 6 m down
    grid = _dem(lambda x, z: np.full(np.shape(x), 195.0))
    df = _lines([([(-250.0, 0.0), (250.0, 0.0)], ln.KIND_ROAD, 4, 8.0, True, 1)])
    hm = sh.HeightModel(df, ln.bridge_heights(df, grid), None, grid)
    xz = np.array([[x, 0.0] for x in (0.0, 9.0, 18.0, 27.0)])
    y = np.array([234.2, 240.1, 239.3, 238.3])
    f = np.full(4, sh.V_DECK, dtype=np.uint8)
    assert sh.fill_deck_dips(hm, xz, y, f) == 1 and y[0] == 240.1
    ramp = np.array([230.0, 232.5, 235.0, 237.5])  # a ramp off the end: no jump
    assert sh.fill_deck_dips(hm, xz, ramp, f.copy()) == 0


def test_one_vertex_jumping_off_both_neighbours_takes_the_line_between_them():
    # a tram at the south Těšnov mouth rose 3.7 m onto the headwall for one vertex (user 2026-12-17)
    grid = _dem(lambda x, z: np.full(np.shape(x), 186.6))
    df = _lines([([(-250.0, 50.0), (250.0, 50.0)], ln.KIND_ROAD, 4, 8.0, False, 0)])
    hm = sh.HeightModel(df, ln.bridge_heights(df, grid), None, grid)
    xz = np.array([[x, 0.0] for x in (0.0, 4.0, 8.0, 12.0)])
    y = np.array([183.0, np.nan, 183.0, 183.2])  # the draped vertex reads the ground, 3.6 m up
    f = np.array([sh.V_UNDER, 0, sh.V_UNDER, sh.V_UNDER], dtype=np.uint8)
    assert sh.fill_deck_dips(hm, xz, y, f) == 1 and abs(y[1] - 183.0) < 0.01
    hill = np.array([183.0, 185.0, 187.0, 189.0])  # a steady climb is no spike
    assert sh.fill_deck_dips(hm, xz, hill, np.zeros(4, dtype=np.uint8)) == 0


def test_a_bus_goes_underground_only_through_a_mouth():
    # Milady Horákové lies over the Blanka tunnel: shapes a few metres off the street sank in its middle
    from types import SimpleNamespace

    df = _lines(
        [
            ([(-300.0, 0.0), (300.0, 0.0)], ln.KIND_ROAD, 4, 8.0, False, 0),  # the street on top
            ([(-200.0, -8.0), (200.0, -8.0)], ln.KIND_ROAD_TUNNEL, 4, 8.0, False, -1),
            ([(200.0, -8.0), (330.0, -8.0)], ln.KIND_ROAD, 4, 8.0, False, 0),  # the way into it
            ([(-200.0, -8.0), (-330.0, -8.0)], ln.KIND_ROAD, 4, 8.0, False, 0),
        ]
    )
    grid = _dem(lambda x, z: np.full(np.shape(x), 195.0))
    th = SimpleNamespace(heights=lambda r, xz: np.full(len(xz), 185.0))
    hm = sh.HeightModel(df, ln.bridge_heights(df, grid), th, grid)
    gate = sh.road_bridge_gate(
        df["geometry"].to_numpy(), np.zeros(4, bool), np.array([False, True, False, False])
    )
    x = np.arange(-300.0, 301.0, 20.0)
    street = np.column_stack([x, np.where(np.abs(x) < 90, -8.0, 0.0)])  # strays over the tunnel for 160 m
    assert not (sh.annotate(hm, street, "road", road_gate=gate)[1] & sh.V_UNDER).any()
    assert hm.kept_on_street > 5
    through = np.column_stack([x, np.full(len(x), -8.0)])
    assert (sh.annotate(hm, through, "road", road_gate=gate)[1] & sh.V_UNDER).sum() > 15
    # a line that leaves the street for the tunnel under a park, its mouth not found: it stays underground
    lost = np.column_stack([x, np.full(len(x), -8.0)])[8:-8]
    under = np.ones(len(lost), bool)
    under[[0, 6, -1]] = False  # (a gap: a street crosses above)
    whole = under.copy()
    whole[6] = True  # ... all the way: it cannot come up where there is no mouth
    hm.open[ln.KIND_ROAD] = None
    assert (hm.driven_in(lost, under) == whole).all()
    # ... also where streets of the blocks above only cross it
    cross = _lines(
        [
            ([(float(k), -60.0), (float(k), 60.0)], ln.KIND_ROAD, 4, 8.0, False, 0)
            for k in range(-300, 301, 30)
        ]
    )
    hm.open[ln.KIND_ROAD] = shapely.STRtree(cross["geometry"].to_numpy())
    assert (hm.driven_in(lost, under) == whole).all()


def test_a_bus_between_the_tubes_stays_in_the_tunnel():
    # the timetable's line through Blanka runs between the two tubes for hundreds of metres: buses came up
    # there and drove through Stromovka and the Vltava (user 2026-12-29)
    from types import SimpleNamespace

    x0 = 800.0
    tube = [(-x0, 0.0), (-300.0, 0.0), (-200.0, 20.0), (200.0, 20.0), (300.0, 0.0), (x0, 0.0)]
    df = _lines(
        [
            (tube, ln.KIND_ROAD_TUNNEL, 4, 8.0, False, -1),
            ([(-x0 - 200, 0.0), (-x0, 0.0)], ln.KIND_ROAD, 4, 8.0, False, 0),
            ([(x0, 0.0), (x0 + 200, 0.0)], ln.KIND_ROAD, 4, 8.0, False, 0),
        ]
    )
    grid = _dem(lambda x, z: np.full(np.shape(x), 195.0))
    th = SimpleNamespace(heights=lambda r, xz: np.full(len(xz), 180.0))
    hm = sh.HeightModel(df, ln.bridge_heights(df, grid), th, grid)
    gate = sh.road_bridge_gate(df["geometry"].to_numpy(), np.zeros(3, bool), np.array([True, False, False]))
    x = np.arange(-x0 - 100, x0 + 101, 20.0)
    y, f = sh.annotate(hm, np.column_stack([x, np.zeros(len(x))]), "road", road_gate=gate)
    inside = np.abs(x) < x0 - 20
    assert (f[inside] & sh.V_UNDER).all() and not (f[np.abs(x) > x0 + 20] & sh.V_UNDER).any()
    assert (np.abs(y[inside] / 100 + sh.H_OFFSET_M - 180.0) < 0.1).all()
    assert hm.driven_on > 15
    # ... and where the tube's estimated axis lies hardly under the river
    shallow = SimpleNamespace(heights=lambda r, xz: np.where(np.abs(xz[:, 0]) < 200, 193.5, 180.0))
    hm = sh.HeightModel(df, ln.bridge_heights(df, grid), shallow, grid)
    y, f = sh.annotate(hm, np.column_stack([x, np.zeros(len(x))]), "road", road_gate=gate)
    y, f, _ = under_ground.settle(np.column_stack([x, np.zeros(len(x))]), y, f, hm.ground)
    assert (f[np.abs(x) < x0 - 60] & sh.V_UNDER).all()
