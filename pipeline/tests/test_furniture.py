"""Benches, bins, lamps and trunks: nothing stands in a vehicle's way, in a walkway or in each other."""

import json

import numpy as np
import pytest
import shapely

from prague_pipeline.areas import WEB_DATA
from prague_pipeline.pack import bench_rows, fairs, street_trees, vehicle_room
from prague_pipeline.pack import furniture as fu
from prague_pipeline.pack import stop_posts as sp


def _street():
    """A street along x, 6.4 m of lanes, a pavement walked at z = 5, a house from z = 9 on."""
    road = shapely.LineString([(-60, 0), (60, 0)])
    house = shapely.box(-60, 9, 60, 20)
    walk = shapely.LineString([(-60, 5), (60, 5)])
    parts = {"road": [road.buffer(3.55)], "walkway": [walk.buffer(0.45)], "house": [house]}
    return road, house, walk, sp.areas(parts)


def test_a_bench_turns_its_back_to_the_wall_and_leaves_the_way_free():
    road, house, walk, blocked = _street()
    yard = fu.Yard(blocked, lambda x, z: np.zeros(len(x)))
    look = tuple(fu.Lines(np.array(q, dtype=object)) for q in ([house], [walk, road], []))
    rows, n = fu.benches(yard, [(np.array([3.0, 8.4]), None, fu.WOOD, 1.8)] * 2, np.array([]), look)
    assert n["drawn"] == 2 and n["own"] == 0
    a, b = (fu.bench_shape(np.array(r[:2]), r[3], r[5]) for r in rows)
    assert not a.intersects(b)  # two mapped in one place stand side by side
    for r, shape in zip(rows, (a, b), strict=True):
        assert np.sin(r[3]) == pytest.approx(-1, abs=0.01)  # it looks away from the house, to the street
        assert not blocked.why(shape)


def test_a_bench_looks_where_the_map_says():
    assert fu.heading("N") == pytest.approx(-np.pi / 2)
    assert fu.heading("90") == pytest.approx(0)
    assert fu.heading(None) is None and fu.heading(float("nan")) is None and fu.heading("clockwise") is None


def test_no_bench_on_a_slope():
    yard = fu.Yard(sp.areas({"house": [shapely.box(90, 90, 91, 91)]}), lambda x, z: 0.5 * x)
    assert yard.bench(np.array([0.0, 0.0]), np.pi / 2, 1.8) is None  # along the fall
    assert yard.bench(np.array([0.0, 0.0]), 0.0, 1.8) is not None  # across it


def _yard():
    return fu.Yard(sp.Blocked(np.array([], dtype=object), np.array([], dtype=object)), lambda x, z: 0 * x)


def test_benches_round_a_fountain_all_look_at_it():
    """Paths lead to the fountain: the benches beside one were turned to it (user 2026-12-28)."""
    th = np.concatenate([np.radians(np.arange(4) * 13 + q) for q in (20, 110, 200, 290)])
    noise = np.random.default_rng(1).uniform(-0.15, 0.15, (16, 2))
    at = np.column_stack([np.cos(th), np.sin(th)]) * 11 + noise + 3000.0
    circle = shapely.Point(3000, 3000).buffer(9).exterior
    paths = [shapely.LineString([(3000, 3000), (3000 + 40 * np.cos(q), 3000 + 40 * np.sin(q))])
             for q in np.radians([10, 70, 100, 190, 250, 280])]  # fmt: skip
    look = tuple(fu.Lines(np.array(q, dtype=object)) for q in ([], [circle, *paths], []))
    rows, n = fu.benches(_yard(), [(p, None, fu.WOOD, 1.8) for p in at], np.array([]), look)
    assert n["drawn"] == 16 and n["patterns"] == [1, 0]
    for x, z, _, a, *_ in rows:
        to = np.arctan2(3000 - z, 3000 - x)
        assert abs(np.angle(np.exp(1j * (a - to)))) < 0.03


def test_no_second_row_of_benches_behind_the_first():
    way = shapely.LineString([(-60, 0), (60, 0)])
    look = tuple(fu.Lines(np.array(q, dtype=object)) for q in ([], [way], []))
    at = [(x, z) for z in (2.0, 4.0) for x in (0.0, 2.6, 5.2)] + [(1.0, -2.0)]
    rows, n = fu.benches(_yard(), [(np.array(p), None, fu.WOOD, 1.8) for p in at], np.array([]), look)
    assert n["second_row"] == 3 and n["drawn"] == 4  # (the one across the path looks the other way)
    assert max(r[1] for r in rows) < 2.6


def test_our_own_lamps_stand_at_the_kerb_and_hang_over_the_road():
    road, _, _, blocked = _street()
    yard = fu.Yard(blocked, lambda x, z: np.zeros(len(x)))
    rows, n = fu.lamps(yard, [], [(road, 3.2 + 0.45)], [], [], shapely.Polygon())
    assert n["own"] >= 3
    for x, z, _, a, *_ in rows:
        assert not blocked.why(shapely.Point(x, z).buffer(0.09))
        assert np.sin(a) * z < 0  # the arm to the road


def test_a_trunk_in_the_lane_goes_to_the_verge_and_its_crown_is_pruned():
    road = shapely.LineString([(-60, 0), (60, 0)])
    lanes = np.array([road.buffer(3.1, cap_style="flat")], dtype=object)
    house = np.array([shapely.box(-60, 9, 60, 20)], dtype=object)
    trees = np.array([[0.0, 2.6, 10.0, 0, 5.0], [0.5, 4.0, 10.0, 0, 5.0], [0.0, 40.0, 10.0, 0, 5.0]])
    out, n = street_trees.settle(trees, lanes, house, np.array([shapely.Point(0, -90)], dtype=object))
    assert n["in_the_way"] == 1 and n["moved"] == 1 and len(out) == 3
    assert abs(out[0, 1]) >= 3.1 + street_trees.TRUNK_M - 1e-6
    assert np.hypot(*(out[0, :2] - out[1, :2])) >= street_trees.APART_M - 1e-6
    assert int(out[0, 3]) & street_trees.RAISED and not int(out[2, 3]) & street_trees.RAISED


def test_a_turn_takes_the_room_of_a_lorry():
    """At a crossing of two streets the inside of the right turn is kept free, its far corner is not."""
    g = np.array(
        [shapely.LineString(q) for q in ([(-50, 0), (0, 0)], [(0, 0), (50, 0)], [(0, 0), (0, 50)])],
        dtype=object,
    )
    one = np.ones(3, dtype=int)
    near = shapely.STRtree([shapely.Point(-4, 4)])
    room = shapely.union_all(vehicle_room.turns(g, one, one, near, 30.0))
    assert room.distance(shapely.Point(-3.6, 3.6)) < 0.8  # beside the corner a lorry's tail cuts
    assert room.distance(shapely.Point(-9, 9)) > 2


@pytest.mark.data
def test_the_city_has_its_benches_bins_and_lamps():
    f = WEB_DATA / "furniture.json"
    if not f.exists():
        pytest.skip("not packed")
    d = json.loads(f.read_text(encoding="utf-8"))
    mapped = {
        k: sum(1 for r in d[k] if not r[d["fields"][k].index("own")]) for k in ("benches", "bins", "lamps")
    }
    assert mapped["benches"] > 3700 and mapped["bins"] > 1200 and mapped["lamps"] > 2000
    rings = [fu.bench_shape(np.array(r[:2]), r[3], r[5]) for r in d["benches"]]
    i, j = shapely.STRtree(rings).query(rings, predicate="intersects")
    clash = [
        (a, b) for a, b in zip(i, j, strict=True) if a < b and rings[a].intersection(rings[b]).area > 0.02
    ]
    assert len(clash) <= 1  # (two benches mapped into each other)
    # (nobody looks at another one's back)
    at = np.array([r[:2] for r in d["benches"]])
    a, long = (np.array([r[k] for r in d["benches"]]) for k in (3, 5))
    assert bench_rows.second(at, a, long).sum() <= 5


def test_nothing_stands_where_the_ground_has_no_height():
    def ground(x, z):
        return np.where(np.asarray(x) < 0, np.nan, 200.0)

    yard = fu.Yard(sp.Blocked(np.array([], dtype=object), np.array([], dtype=object)), ground)
    got = yard.bench(np.array([-0.5, 0.0]), np.pi / 2, 1.8)
    assert got is None or np.isfinite(got[1])
    q, y = yard.post(np.array([-0.4, 5.0]), 0.1, 2.0)
    assert q[0] >= 0 and np.isfinite(y)


@pytest.mark.data
def test_no_market_stall_stands_in_a_bench():
    """The new benches round the Hus monument stood in the stalls (user 2026-12-28)."""
    if not (WEB_DATA / "fairs.json").exists():
        pytest.skip("not packed")
    d = json.loads((WEB_DATA / "furniture.json").read_text(encoding="utf-8"))
    benches = shapely.STRtree([fu.bench_shape(np.array(r[:2]), r[3], r[5]) for r in d["benches"]])
    markets = json.loads((WEB_DATA / "fairs.json").read_text(encoding="utf-8"))["fairs"]
    stalls = np.concatenate([np.reshape(f["stalls"], (-1, 3)) for f in markets if f.get("stalls")])
    assert len(stalls) > 500
    huts = fairs._boxes(stalls[:, :2], stalls[:, 2], fairs.STALL_W, fairs.STALL_D / 2, fairs.STALL_D / 2)
    assert not len(benches.query(huts, predicate="intersects")[0])
