"""Bridge decks across a valley (pack/lines.bridge_heights layers, pack/deck_surface.py) and the metro's
underground profile (pack/metro_profile.py). Synthetic Nusle: a 600 m road bridge (layer 2) over a
valley 40 m deep, a footbridge on the valley floor (layer 1) and a metro (layer 1) inside the deck."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import LineString, Polygon

from prague_pipeline.pack import deck_surface as ds
from prague_pipeline.pack import lines as ln
from prague_pipeline.pack import metro_profile as mp
from prague_pipeline.pack.frame import krovak_to_scene, scene_to_krovak
from prague_pipeline.terrain import Grid

RIM, FLOOR = 236.0, 195.0


def _valley_dem() -> Grid:
    """5 m DEM: RIM outside |x| > 250 (scene), FLOOR inside, with 30 m slopes."""
    e0, n0 = scene_to_krovak(np.array([-400.0]), np.array([200.0]))
    e1, n1 = scene_to_krovak(np.array([400.0]), np.array([-200.0]))
    w, s = float(min(e0[0], e1[0])) - 50, float(min(n0[0], n1[0])) - 50
    ea, no = float(max(e0[0], e1[0])) + 50, float(max(n0[0], n1[0])) + 50
    cols, rows = int((ea - w) / 5), int((no - s) / 5)
    E, N = np.meshgrid(w + (np.arange(cols) + 0.5) * 5, no - (np.arange(rows) + 0.5) * 5)
    x, _ = krovak_to_scene(E.ravel(), N.ravel())
    t = np.clip((np.abs(x) - 220.0) / 30.0, 0.0, 1.0)
    h = FLOOR + (RIM - FLOOR) * t
    return Grid(h.reshape(rows, cols).astype(np.float32), w, no, 5.0)


def _lines(rows: list[tuple]) -> pd.DataFrame:
    """rows: (coords, kind, cls, width, layer); every row is a bridge."""
    return pd.DataFrame(
        {
            "geometry": [LineString(c) for c, *_ in rows],
            "kind": [r[1] for r in rows],
            "cls": [r[2] for r in rows],
            "bridge": True,
            "drivable": [r[1] == ln.KIND_ROAD for r in rows],
            "width_m": [float(r[3]) for r in rows],
            "layer": [r[4] for r in rows],
        }
    )


ROAD = ([(-300.0, 0.0), (0.0, 0.0), (300.0, 0.0)], ln.KIND_ROAD, 3, 15.0, 2)
FOOT = ([(-40.0, 5.0), (40.0, 5.0)], ln.KIND_ROAD, 11, 2.0, 1)  # on the valley floor, under the deck edge
METRO = ([(-290.0, -3.0), (290.0, -3.0)], ln.KIND_RAIL, 3, 3.2, 1)  # 8 m from the footbridge


def test_footbridge_under_a_viaduct_does_not_pull_its_deck_down():
    dem = _valley_dem()
    df = _lines([ROAD, FOOT])
    bh = ln.bridge_heights(df, dem)
    assert bh.group[0] != bh.group[1]  # other layer: not one structure
    mid = bh.heights(0, np.array([[0.0, 0.0]]), dem)[0]
    assert abs(mid - (RIM + ln.BRIDGE_CLEARANCE)) < 0.2  # level between the rims, not down in the valley
    assert bh.heights(1, np.array([[0.0, 5.0]]), dem)[0] < FLOOR + 1.0


def test_same_layer_side_by_side_decks_still_share_a_group():
    df = _lines([ROAD, ([(-300.0, 12.0), (300.0, 12.0)], ln.KIND_ROAD, 3, 8.0, 2)])
    bh = ln.bridge_heights(df, _valley_dem())
    assert bh.group[0] == bh.group[1]


def test_metro_inside_the_deck_hangs_under_the_road_and_the_footbridge_does_not():
    dem = _valley_dem()
    df = _lines([ROAD, FOOT, METRO])
    bh = ln.bridge_heights(df, dem)
    counts = ds.hang_decks(df, bh, dem)
    assert set(bh.hung) == {2} and bh.hung[2][0] == 0
    assert counts["hung_skipped_far_below"] == 1  # the footbridge: 40 m under the deck
    xz = np.array([[-100.0, -3.0], [0.0, -3.0], [150.0, -3.0]])
    assert np.allclose(bh.heights(2, xz, dem), bh.heights(0, xz, dem) - ds.HUNG_DROP_M)
    # things standing on the bridge find the road deck, not the metro inside it
    assert (
        abs(ln.deck_height(df, bh, dem)(0.0, -3.0) - (bh.heights(0, xz[1:2], dem)[0] + ln.DECK_LIFT_M)) < 1e-6
    )


def _face(x0, x1, z0, z1, y0, slope_x=0.0):
    ring = [(x0, z0), (x1, z0), (x1, z1), (x0, z1), (x0, z0)]
    return Polygon([(x, z, y0 + slope_x * x) for x, z in ring])


def test_ipr_faces_lift_the_deck_and_the_land_ends_stay_put():
    dem = _valley_dem()
    df = _lines([ROAD])
    bh = ln.bridge_heights(df, dem)
    faces = np.array(
        [
            _face(-240, 240, -12, 12, 240.0, 0.005),  # the deck top: 3.5 m above the land-end estimate
            _face(-240, 240, -12, 12, 233.0),  # its underside
            _face(-240, 240, 7.0, 7.4, 241.2),  # a parapet top (too narrow)
            _face(-20, 20, -12, 12, 260.0),  # something far above (another structure)
        ],
        dtype=object,
    )
    surf = ds.faces_to_surface(faces)
    assert len(surf) == 3  # the parapet is dropped
    counts = ds.fit_decks(df, bh, dem, surf)
    assert counts["decks_fitted"] == 1
    h = bh.heights(0, np.array([[-300.0, 0.0], [0.0, 0.0], [100.0, 0.0], [300.0, 0.0]]), dem)
    assert abs(h[0] - (RIM + ln.BRIDGE_CLEARANCE)) < 0.05 and abs(h[3] - (RIM + ln.BRIDGE_CLEARANCE)) < 0.05
    assert abs(h[1] - 240.0) < 0.1 and abs(h[2] - 240.5) < 0.1


def test_no_model_under_a_deck_keeps_the_land_end_interpolation():
    dem = _valley_dem()
    df = _lines([ROAD])
    bh = ln.bridge_heights(df, dem)
    surf = ds.faces_to_surface(np.array([_face(500, 600, -10, 10, 300.0)], dtype=object))
    assert ds.fit_decks(df, bh, dem, surf)["decks_without_model"] == 1 and not bh.fit


def test_metro_profile_is_smooth_and_eases_into_the_deck():
    x = np.arange(0.0, 2000.0, 10.0)
    xz = np.column_stack([x, np.zeros_like(x)])
    ground = 230.0 + 8.0 * np.sin(x / 60.0)  # bumpy streets above
    anchor = x >= 1700.0  # a bridge deck at the end
    anchor_y = np.where(anchor, 232.0, np.nan)
    y = mp.underground(xz, ground, np.full(len(x), mp.METRO_DEPTH_M["C"]), anchor, anchor_y)
    assert np.allclose(y[anchor], 232.0)
    grade = np.abs(np.diff(y)) / 10.0
    assert grade.max() <= mp.MAX_GRADE + 1e-6
    under = x < 1000.0
    assert (y[under] <= ground[under] - mp.MIN_COVER_M + 1e-6).all()
    assert np.ptp(y[under]) < 6.0  # the surface rises and falls by 16 m; the track far less
    assert abs(np.median(y[under]) - (230.0 - mp.METRO_DEPTH_M["C"])) < 2.0


def test_line_letter():
    assert mp.line_letter("Metro C") == "C" and mp.line_letter("Metro A") == "A"
    assert mp.line_letter(None) is None and mp.line_letter("Vlečka") is None


def test_surface_candidates_report_every_face_over_a_point():
    surf = ds.faces_to_surface(np.array([_face(0, 10, 0, 10, 5.0), _face(0, 10, 0, 10, 9.0)], dtype=object))
    pi, h = surf.candidates(np.array([[5.0, 5.0], [50.0, 50.0]]))
    assert np.allclose(sorted(h.tolist()), [5.0, 9.0]) and set(pi.tolist()) == {0}
    assert shapely.get_num_geometries(surf.polys).sum() == 2


def test_short_lower_layer_stub_inside_a_deck_is_not_hung():
    dem = _valley_dem()
    stub = ([(280.0, 1.0), (290.0, 1.0)], ln.KIND_ROAD, 5, 6.0, 1)  # a ramp piece at the deck's end
    df = _lines([ROAD, stub])
    bh = ln.bridge_heights(df, dem)
    ds.hang_decks(df, bh, dem)
    assert not bh.hung


def _river_dem(bank: float, water: float) -> Grid:
    """The valley DEM rescaled to a shallow river: `bank` outside, `water` between the banks."""
    g = _valley_dem()
    h = water + (g.data - FLOOR) * (bank - water) / (RIM - FLOOR)
    return Grid(h.astype(np.float32), g.origin_e, g.origin_n, g.cell)


def test_pier_footings_at_the_water_line_are_not_the_deck():
    # Charles Bridge: banks 190 m, river 185 m, deck 197.8 m mid-span (above the estimate's window);
    # the pier footings on the water lie inside the window and must not pull the deck into the river
    dem = _river_dem(190.0, 185.0)
    df = _lines([ROAD])
    bh = ln.bridge_heights(df, dem)
    est = bh.heights(0, np.array([[0.0, 0.0]]), dem, lift=False)[0]
    DECK = 197.8
    assert DECK > est + ds.ABOVE_M  # out of the land-end window
    faces = [_face(-240, -150, -12, 12, est + 3.0), _face(150, 240, -12, 12, est + 3.0)]  # deck near the ends
    faces += [_face(x - 4, x + 4, -12, 12, 185.2) for x in (-100.0, -50.0, 0.0, 50.0, 100.0)]
    faces += [_face(-148, 148, -12, 12, DECK)]  # the deck mid-span
    surf = ds.faces_to_surface(np.array(faces, dtype=object))
    xz = np.array([[x, 0.0] for x in (-100.0, -50.0, 0.0, 50.0, 100.0)])
    assert (ds.deck_at(surf, xz, np.full(len(xz), est)) < 186).all()  # without the river: the footings
    river = np.array([shapely.box(-215.0, -100.0, 215.0, 100.0)], dtype=object)
    on = ds.deck_at(surf, xz, np.full(len(xz), est), river, dem, True)  # over the water: the deck
    assert np.abs(on - DECK).max() < 0.01
    ds.fit_decks(df, bh, dem, surf, river)
    h = bh.heights(0, xz, dem)
    assert np.abs(h - DECK).max() < 0.6  # high over the river, not on it
    # on land the window is unchanged: without water nothing above it counts
    bh2 = ln.bridge_heights(df, dem)
    ds.fit_decks(df, bh2, dem, surf)
    assert (bh2.heights(0, xz, dem) < est + 4.0).all()


def test_a_walkway_beside_the_deck_stays_on_the_bridge():
    # a sidewalk mapped as its own bridge footway 12 m off the carriageway's centre (beyond the deck's
    # half width + slack) draped onto the valley floor: people walked under the bridge
    from prague_pipeline.pack import sim_heights as sh

    dem = _valley_dem()
    df = _lines([ROAD]).assign(geometry=lambda d: d.geometry)
    bh = ln.bridge_heights(df, dem)
    hm = sh.HeightModel(df, bh, None, dem)
    xz = np.array([[x, 12.0] for x in np.linspace(-260.0, 260.0, 27)])
    y_old, _ = sh.annotate(hm, xz, "road", road_edge_bridge=True)
    assert (y_old[1:-1] == sh.DRAPE).all()  # the old lookup found no deck
    y, f, off, filled = sh.walk_heights(hm, xz, True)
    deck = bh.heights(0, np.array([[0.0, 0.0]]), dem)[0] + ln.DECK_LIFT_M
    mid = (y[1:-1].astype(float) / 100) + sh.H_OFFSET_M
    assert off == len(xz) and filled == 0 and (f & sh.V_DECK).all()
    assert np.abs(mid - deck).max() < 0.5  # on the deck all the way, never down in the valley
    # off the bridge nothing changes, and a gap between two decks is interpolated, not draped
    y2, f2, off2, _ = sh.walk_heights(hm, xz, False)
    assert (y2 == sh.DRAPE).all() and off2 == 0
    far = np.array([[-200.0, 30.0], [0.0, 30.0], [200.0, 30.0]])
    far[[0, 2], 1] = 12.0
    y3, _, _, filled3 = sh.walk_heights(hm, far, True)
    assert filled3 == 1 and abs(int(y3[1]) - int(y3[0])) < 50


def test_a_bridge_walkway_ending_mid_span_off_the_deck_stays_up():
    # Nuselský most (user 2026-12-16): a walkway's end node 25 m off the deck mid-span (by a pier or a
    # stair) was taken for the land and pulled the walkway down into the valley
    from prague_pipeline.pack import sim_heights as sh

    dem = _valley_dem()
    df = _lines([ROAD])
    bh = ln.bridge_heights(df, dem)
    hm = sh.HeightModel(df, bh, None, dem)
    xz = np.array([[-60.0, 12.0], [-40.0, 12.0], [-20.0, 12.0], [0.0, 25.0]])  # the last one off every deck
    y, f, _, _ = sh.walk_heights(hm, xz, True)
    m = y.astype(float) / 100 + sh.H_OFFSET_M
    assert abs(m[-1] - m[-2]) < 0.5 and (f[-1] & sh.V_DECK)
    # at the land end (on the rim past the abutment, the ground near the deck) it still drapes
    land = np.array([[-240.0, 12.0], [-255.0, 12.0], [-300.0, 30.0]])
    y2, _, _, _ = sh.walk_heights(hm, land, True)
    assert float(hm.ground(land[-1:])[0]) > float(y2[0]) / 100 + sh.H_OFFSET_M - sh.END_LAND_M
    assert y2[-1] == sh.DRAPE


def test_a_line_under_a_road_bridge_keeps_its_own_street():
    # a tram or bus in the valley crossing under a road bridge: its own street and the bridge are both
    # about 0 m away at the crossing; the street it runs along wins (it zigzagged up to the deck), and a
    # line running along the bridge keeps the bridge where a valley street crosses under it
    from prague_pipeline.pack import sim_heights as sh

    bridge = shapely.linestrings([[0.0, -200.0], [0.0, 200.0]])  # north-south deck
    street = shapely.linestrings([[-200.0, 0.0], [200.0, 0.0]])  # east-west valley street
    geoms = np.array([bridge, street], dtype=object)
    gate = sh.road_bridge_gate(geoms, np.array([True, False]))
    under = np.array([[x, 0.3] for x in np.arange(-20.0, 21.0, 5.0)])  # along the valley street
    assert not gate(under).any()
    over = np.array([[0.3, z] for z in np.arange(-20.0, 21.0, 5.0)])  # along the deck
    assert gate(over).all()


def test_a_line_along_a_high_bridge_ignores_a_low_bridge_crossing_under_it():
    # Nuselský most (user 2026-12-16): a bus along the deck took the height of a small Botič bridge
    # straight below at one vertex, and its path dropped 43 m to the valley and back
    from prague_pipeline.pack import sim_heights as sh

    dem = _valley_dem()
    high = ([(x, 0.0) for x in np.linspace(-300.0, 300.0, 61)], ln.KIND_ROAD, 3, 20.0, 1)
    low = ([(0.0, -40.0), (0.0, 40.0)], ln.KIND_ROAD, 3, 10.0, 1)  # a creek bridge in the valley
    df = _lines([high, low])
    bh = ln.bridge_heights(df, dem)
    hm = sh.HeightModel(df, bh, None, dem)
    xz = np.array([[x, 0.5] for x in np.arange(-40.0, 41.0, 10.0)])
    y, on = hm.deck_heights(xz, ln.KIND_ROAD, np.ones(len(xz), bool))
    assert on.all() and np.ptp(y) < 1.0  # all on the high deck
    walk = np.array([[x, 12.0] for x in np.arange(-40.0, 41.0, 10.0)])
    yw, _ = hm.deck_near(walk, ln.KIND_ROAD, sh.WALK_DECK_M)
    assert np.ptp(yw) < 1.0


def test_a_short_draped_run_on_a_high_bridge_keeps_the_deck_line():
    # Nuselský most (user 2026-12-16): the gate lost the bridge over 90 m (a valley street right below
    # was taken for the bus's own) and the bus path dropped 40 m to the valley and climbed back
    from prague_pipeline.pack import sim_heights as sh

    dem = _valley_dem()
    df = _lines([ROAD])
    bh = ln.bridge_heights(df, dem)
    hm = sh.HeightModel(df, bh, None, dem)
    xz = np.array([[x, 0.0] for x in np.arange(-100.0, 101.0, 10.0)])

    def gate(p):
        return ~((p[:, 0] > -50) & (p[:, 0] < 40))  # 90 m in the middle lost

    y, f = sh.annotate(hm, xz, "road", road_gate=gate)
    m = y.astype(float) / 100 + sh.H_OFFSET_M
    assert (y != sh.DRAPE).all() and (f & sh.V_DECK).all()
    assert np.abs(np.diff(m)).max() < 1.0  # no drop to the valley floor
    # a gap whose ground is up at the deck (a street between two bridges) stays draped
    y2 = np.full(5, np.nan)
    f2 = np.array([sh.V_DECK, 0, 0, 0, sh.V_DECK], dtype=np.uint8)
    rim = np.array([[-300.0, 0.0], [-290.0, 0.0], [-280.0, 0.0], [-270.0, 0.0], [-260.0, 0.0]])
    g = hm.ground(rim)
    y2[[0, 4]] = g[[0, 4]]
    assert sh._fill_deck_gaps(hm, rim, y2, f2) == 0
