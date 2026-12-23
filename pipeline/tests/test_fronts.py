"""Composed fronts on every outer wall (landmarks/fronts.py)."""

import numpy as np
import shapely

from prague_pipeline.landmarks import fronts, schema
from prague_pipeline.landmarks.crest import crest

TIERS = [
    {"from": 0, "to": 5, "kind": "rect", "w": 1.4, "h": 2.4, "sill": 1.2},
    {"from": 5, "to": 10, "kind": "arch", "w": 1.4, "h": 3.0, "sill": 1.0},
]


def _flat(x0, z0, x1, z1, y):
    return shapely.Polygon([(x0, z0, y), (x1, z0, y), (x1, z1, y), (x0, z1, y)])


def _expand(fp, eaves, roofs, rows=(0,), **p):
    start = np.r_[0, np.cumsum([len(r) for r in roofs])]
    faces = np.array([f for r in roofs for f in r], dtype=object)
    fp = np.array(fp, dtype=object)
    part = {"type": "fronts", "eave": 10.0, "bay": 4.0, "tiers": TIERS} | p
    return fronts.expand(
        part,
        list(rows),
        fp,
        shapely.STRtree(fp),
        np.full(len(fp), 200.0),
        np.array(eaves) + 200.0,
        (faces, start),
    )


def test_every_free_wall_gets_a_front_as_high_as_its_roof_edge():
    out = _expand([shapely.box(0, 0, 20, 12)], [10], [[_flat(0, 0, 20, 12, 211.0)]])
    assert len(out) == 4
    assert {q["eave"] for q in out} == {11.0}
    for q in out:
        assert max(t["to"] for t in q["tiers"]) == 11.0  # the tiers fill the wall
        mid = np.array([(q["x0"] + q["x1"]) / 2, (q["z0"] + q["z1"]) / 2])
        away = mid - [10, 6]
        assert away @ [q["nx"], q["nz"]] > 0  # facing out, just in front of the wall
        assert 0.1 < shapely.distance(shapely.box(0, 0, 20, 12), shapely.Point(mid)) < 0.2


def test_party_wall_is_left_out_but_not_beside_a_low_shed():
    house, high, low = shapely.box(0, 0, 20, 12), shapely.box(20, 0, 30, 12), shapely.box(-8, 0, 0, 12)
    roofs = [[_flat(0, 0, 20, 12, 210.0)], [_flat(20, 0, 30, 12, 212.0)], [_flat(-8, 0, 0, 12, 203.0)]]
    out = _expand([house, high, low], [10, 12, 3], roofs)
    assert len(out) == 3
    assert all(q["nx"] < 0.5 for q in out)


def test_low_aisle_gets_only_the_tiers_that_fit():
    out = _expand([shapely.box(0, 0, 20, 12)], [5], [[_flat(0, 0, 20, 12, 205.5)]])
    assert all([t["kind"] for t in q["tiers"]] == ["rect"] for q in out)


def test_no_second_front_where_the_record_has_one_and_none_up_a_tower_model():
    roof = [[_flat(0, 0, 20, 12, 210.0)]]
    taken = [[(0.0, -0.15), (12.0, -0.15)]]
    out = _expand([shapely.box(0, 0, 20, 12)], [10], roof, _taken=taken)
    north = [q for q in out if q["nz"] < -0.5]
    assert len(north) == 1 and abs(abs(north[0]["x1"] - north[0]["x0"]) - 8.0) < 0.05
    # a tower model stands on the corner from 206 up: its walls below that keep a front, not above
    tower = [(shapely.box(14, -1, 21, 6), 206.0)]
    out = _expand([shapely.box(0, 0, 20, 12)], [10], roof, _towers=tower)
    assert sorted({q["eave"] for q in out}) == [6.0, 10.0]
    from_ground = [(shapely.box(14, -1, 21, 6), None)]
    out = _expand([shapely.box(0, 0, 20, 12)], [10], roof, _towers=from_ground)
    assert {q["eave"] for q in out} == {10.0}


def test_crest_lies_on_the_roof_faces():
    slope = shapely.Polygon([(0, 0, 210), (20, 0, 210), (20, 5, 216), (0, 5, 216)])
    faces = np.array([slope, _flat(0, 5, 20, 15, 216.0)], dtype=object)
    q = crest({"above": 9.0, "grid": 2.5}, [0], (faces, np.array([0, 2])), 200.0)
    assert len(q["lines"]) == 1 and len(q["studs"]) > 5
    for _x, z, y, *n in q["studs"]:
        assert abs(y - (210 + z * 6 / 5)) < 0.05
        assert abs(np.linalg.norm(n) - 1) < 0.02


def test_tiers_are_checked():
    ok = [{"from": 0, "to": 5, "kind": "rect"}]
    assert schema.check_tiers(ok, 0, True) == []
    assert schema.check_tiers(ok, 0, None)  # must be marked as an estimate
    assert schema.check_tiers([{"from": 5, "to": 5}], 0, True)
    assert schema.check_tiers([{"from": 0, "to": 5, "kind": "nope", "wall": "red", "zz": 1}], 0, True)
