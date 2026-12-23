"""One railing along a whole bridge's outline; decks side by side at one level (pack/deck_outline.py)."""

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.pack import deck_outline as do
from prague_pipeline.pack import lines as ln
from prague_pipeline.pack import outline_gaps
from prague_pipeline.pack.frame import krovak_to_scene, scene_to_krovak
from prague_pipeline.terrain import Grid

LAND, RIVER = 200.0, 180.0


def _dem() -> Grid:
    """5 m DEM: a river (RIVER) for |x| < 100, land (LAND) beyond."""
    e0, n0 = scene_to_krovak(np.array([-300.0]), np.array([200.0]))
    e1, n1 = scene_to_krovak(np.array([300.0]), np.array([-200.0]))
    w, s = float(min(e0[0], e1[0])) - 50, float(min(n0[0], n1[0])) - 50
    ea, no = float(max(e0[0], e1[0])) + 50, float(max(n0[0], n1[0])) + 50
    cols, rows = int((ea - w) / 5), int((no - s) / 5)
    E, N = np.meshgrid(w + (np.arange(cols) + 0.5) * 5, no - (np.arange(rows) + 0.5) * 5)
    x, _ = krovak_to_scene(E.ravel(), N.ravel())
    h = np.where(np.abs(x) < 100, RIVER, LAND)
    return Grid(h.reshape(rows, cols).astype(np.float32), w, no, 5.0)


class _Heights:
    """Fake lines.BridgeHeights: the carriageway at LAND, the pavement a metre below it."""

    def __init__(self, level):
        self.group = np.zeros(len(level), dtype=int)
        self.hung = {}
        self.level = level

    def heights(self, row, xz, dem, lift=True):
        return np.full(len(xz), self.level[row])


def _decks():
    lines = pd.DataFrame(
        {
            "geometry": [
                shapely.LineString([(-110, 0), (110, 0)]),  # carriageway, edges at z -5 .. 5
                shapely.LineString([(-110, 7), (110, 7)]),  # pavement deck, edges at z 5.5 .. 8.5
            ],
            "kind": [ln.KIND_ROAD, ln.KIND_ROAD],
            "cls": [3, 13],
            "bridge": [True, True],
            "width_m": [10.0, 3.0],
            "deck_drop": [False, False],
            "deck_flags": [0, 0],
        }
    )
    return lines, _Heights([LAND, LAND - 1.0])


def test_one_railing_on_the_outer_edges_none_between_the_decks_nor_on_land():
    lines, bh = _decks()
    o = do.build(lines, bh, _dem(), None)
    assert len(o.rows) == 2 and o.runs
    pts = np.vstack([xz for _, xz, _ in o.runs])
    assert not ((pts[:, 1] > -4.0) & (pts[:, 1] < 8.0)).any()  # nothing across the deck
    assert ((pts[:, 1] < -4.5).any()) and ((pts[:, 1] > 8.0).any())  # both outer edges
    assert np.abs(pts[:, 0]).max() < 105  # stops where the bridge lands
    for _, xz, _h in o.runs:  # the deck lies on the left of travel
        d = xz[1] - xz[0]
        mid = (xz[0] + xz[1]) / 2 + np.array([-d[1], d[0]]) / np.hypot(*d)
        assert -5 < mid[1] < 8.5


def test_decks_side_by_side_meet_at_one_level():
    lines, bh = _decks()
    o = do.build(lines, bh, _dem(), None)
    assert np.abs(o.h[0] - o.h[1]).max() < 0.3  # the pavement no longer a step below the road
    do.switch_off_parapets(lines, o)
    assert (lines["deck_flags"] & (ln.FLAG_NO_PARAPET_LEFT | ln.FLAG_NO_PARAPET_RIGHT)).all()


def test_a_small_hole_enclosed_by_the_deck_is_paved_with_no_railing_round_it():
    # a carriageway and a slip lane leaving and rejoining it: a 40 x 12 m island between them
    lines = pd.DataFrame(
        {
            "geometry": [
                shapely.LineString([(-60, 0), (60, 0)]),
                shapely.LineString([(-40, 0), (-20, 18), (20, 18), (40, 0)]),
            ],
            "kind": [ln.KIND_ROAD, ln.KIND_ROAD],
            "cls": [3, 3],
            "bridge": [True, True],
            "width_m": [10.0, 8.0],
            "deck_drop": [False, False],
            "deck_flags": [0, 0],
        }
    )
    o = do.build(lines, _Heights([190.0, 190.0]), _dem(), None)
    assert len(o.fills) == 1
    ring, h = o.fills[0]
    assert np.allclose(h, 190.0)
    island = shapely.Polygon(ring)
    assert island.contains(shapely.Point(0, 9))
    for _, xz, _h in o.runs:  # no railing runs round the island
        assert not shapely.LineString(xz).intersects(island.buffer(-0.5))
    assert not any(shapely.LineString(xz).distance(shapely.Point(0, 9)) < 4.0 for _, xz, _h in o.runs)
    tiles = {}
    do.add_to_tiles(tiles, o)
    slabs = [t for v in tiles.values() for t in v if t.kind == do.KIND_SLAB]
    assert len(slabs) == 1 and slabs[0].cls == do.CLS_PAVED


def test_a_narrow_notch_between_forking_lanes_is_paved_with_no_railing_in_it():
    # a slip lane forks off the carriageway: the wedge between them is under NOTCH_M wide near the fork
    lines = pd.DataFrame(
        {
            "geometry": [shapely.LineString([(-60, 0), (60, 0)]), shapely.LineString([(0, 0), (60, 14)])],
            "kind": [ln.KIND_ROAD, ln.KIND_ROAD],
            "cls": [3, 5],
            "bridge": [True, True],
            "width_m": [10.0, 6.0],
            "deck_drop": [False, False],
            "deck_flags": [0, 0],
        }
    )
    o = do.build(lines, _Heights([190.0, 190.0]), _dem(), None)
    assert o.fills, "the wedge near the fork is paved"
    wedge = shapely.Point(50, 6.9)  # in the 3.75 m gap between the carriageway (edge z 5) and the lane
    assert any(shapely.Polygon(r).distance(wedge) < 1.0 for r, _ in o.fills)
    assert all(shapely.LineString(xz).distance(wedge) > 1.0 for _, xz, _h in o.runs)


def test_a_gap_between_lanes_inside_the_outline_is_paved():
    """Jiráskův most (user 2026-12-08): the outline closes a 2.5 m gap between the carriageway and the
    pavement, so no railing stands there, and the gap is paved, not left open to the water."""
    lines, bh = _decks()
    lines.loc[1, "geometry"] = shapely.LineString([(-110, 9), (110, 9)])  # pavement 7.5 .. 10.5
    o = do.build(lines, bh, _dem(), None)
    paved = shapely.union_all([shapely.Polygon(c) for c, _ in o.fills])
    gap = shapely.box(-100, 5.2, 100, 7.3)
    assert shapely.area(shapely.intersection(paved, gap)) > 0.95 * gap.area
    assert all(np.isfinite(h).all() for _, h in o.fills)


def test_a_one_metre_footbridge_has_the_deck_on_the_left_of_its_railings():
    """The deck side is probed inside a 1 m footbridge, not past its far edge (CI 2026-12-08: such
    railings were turned round, so the deck lay outside them)."""
    lines, _ = _decks()
    lines = lines.iloc[:1].copy()
    lines.loc[0, "width_m"] = 1.0
    bh = _Heights([LAND])
    o = do.build(lines, bh, _dem(), None)
    assert o.runs
    for _, xz, _h in o.runs:
        d = xz[1] - xz[0]
        mid = (xz[0] + xz[1]) / 2 + 0.2 * np.array([-d[1], d[0]]) / np.hypot(*d)
        assert abs(mid[1]) < 0.5


def test_a_long_straight_bridge_gets_parallel_sides_between_its_flares():
    # Jiráskův most (user 2026-12-16): the carriageway 300 m long and 16 m wide, a pavement mapped only
    # along part of it: the outline stepped out and in; between the end flares it is now one band
    road = shapely.linestrings([[0.0, 0.0], [300.0, 0.0]])
    walk = shapely.linestrings([[40.0, 10.0], [180.0, 10.0]])
    pads = shapely.union_all(
        [shapely.buffer(road, 8.0, cap_style="flat"), shapely.buffer(walk, 2.0, cap_style="flat")]
    )
    flare = shapely.box(0.0, -14.0, 20.0, 14.0)  # wider at the west end
    shape = shapely.union(pads, flare)
    out, why = do._straighten(shape, np.array([road, walk], dtype=object))
    assert why == "straight"
    # across the middle (well past the flares) the width is constant: the widest part, 8 + 12 m
    for x in (60.0, 150.0, 200.0, 250.0):
        cut = shapely.intersection(out, shapely.linestrings([[x, -50.0], [x, 50.0]]))
        assert abs(cut.length - 20.0) < 0.01, x
    assert out.contains(shape.buffer(-0.01))  # nothing of the decks is cut off
    assert (
        abs(shapely.intersection(out, shapely.box(0.0, -50.0, 5.0, 50.0)).area - 5.0 * 28.0) < 1.0
    )  # flare kept
    # a curved deck is left alone
    arc = shapely.linestrings([[100.0 * np.cos(t), 100.0 * np.sin(t)] for t in np.linspace(0, np.pi, 40)])
    curved = shapely.buffer(arc, 8.0, cap_style="flat")
    assert do._straighten(curved, np.array([arc], dtype=object))[0].equals(curved)


def test_a_gap_beside_a_railway_slab_or_under_a_crossing_deck_is_paved():
    """Two level pads 2 m apart, a third deck passing 8 m over them, and a slab 2 m beside a pad."""
    box = shapely.box
    pads = np.array([box(0, 0, 10, 4), box(0, 6, 10, 10), box(4, -20, 6, 30)], dtype=object)
    heights = [lambda p, z=z: np.full(len(p), z) for z in (200.0, 200.4, 208.0)]
    slab = (np.array([[12.0, 0.0], [20.0, 0.0], [20.0, 4.0], [12.0, 4.0]]), np.full(4, 200.2))
    out = do.Outline(np.arange(3))
    gaps = outline_gaps.level_gaps(pads, heights, out, [slab])
    area = shapely.union_all([g for g, _ in gaps]).area
    assert area > 20.0  # 2 x (10 - 2) between the pads, 2 x 4 beside the slab
    for g, h_at in gaps:
        c = shapely.get_coordinates(shapely.point_on_surface(g))
        assert abs(float(h_at(c)[0]) - 200.2) < 0.3  # never at the crossing deck's height


def test_a_gap_with_a_hair_thin_strip_is_paved_and_stays_valid_on_the_tile_grid():
    gap = shapely.box(0, 0, 3, 3).union(shapely.Polygon([(3, 1), (60, 1.0), (60, 1.01), (3, 1.05)]))
    rings = outline_gaps.paving(gap)
    assert abs(sum(shapely.Polygon(r).area for r in rings) - 9.0) < 0.5
    for r in rings:
        assert np.allclose(r * 32, np.round(r * 32))
        assert shapely.Polygon(r).is_valid
