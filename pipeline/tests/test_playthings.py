"""Drinking fountains, boards, playgrounds and piers in the parks (pack/playthings.py)."""

import numpy as np
import shapely

from prague_pipeline.pack import furniture as fu
from prague_pipeline.pack import playthings as pt
from prague_pipeline.pack import stop_posts as sp


def _yard():
    return fu.Yard(sp.Blocked(np.array([], dtype=object), np.array([], dtype=object)),
                   lambda x, z: np.zeros(len(x)))  # fmt: skip


def _got(**kw):
    none = np.zeros((0, 2))
    return {"fountains": none, "boards": none, "grounds": [], "things": [], "piers": []} | kw


def test_a_playground_gets_things_of_its_own_only_where_none_is_mapped():
    a, b = shapely.box(0, 0, 24, 20), shapely.box(100, 0, 124, 20)
    got = _got(grounds=[a, b], things=[(np.array([110.0, 10.0]), pt.SWING)])
    ways = fu.Lines(np.array([], dtype=object))
    rows, n = pt.places(_yard(), got, ways, [], fu.noise)
    own = [r for r in rows if r[6]]
    assert len(own) >= 3 and len(rows) == len(own) + 1 and n["grounds_empty"] == 0
    assert all(a.contains(shapely.Point(r[:2])) for r in own)
    rings = [shapely.Point(r[:2]).buffer(pt.ROOM_M[r[4]]) for r in own]
    assert not any(p.intersection(q).area > 0.05 for i, p in enumerate(rings) for q in rings[i + 1 :])
    assert rows == pt.places(_yard(), got, ways, [], fu.noise)[0]


def test_a_pier_is_level_and_stands_only_on_ponds():
    pond, river = shapely.box(0, 0, 50, 50), shapely.box(200, 0, 700, 500)
    lines = [shapely.LineString([(x, 20), (x + 12, 20)]) for x in (-2, 195)]
    got = _got(piers=[(g, 2.0) for g in lines])
    yard = _yard()
    yard.ground = lambda x, z: np.where(np.asarray(x) < 0, 1.0, -0.5)
    rows, n = pt.places(yard, got, fu.Lines(np.array([], dtype=object)), [pond, river], fu.noise)
    assert n["piers"] == 1 and len(rows) == 12
    assert {r[2] for r in rows} == {1.0 + pt.PIER_OVER_M}
    ring = shapely.LineString([(0, 0), (10, 0), (10, 2), (0, 2), (0, 0)])
    assert all(r[5] == 2.0 for r in pt.pier(ring, 9.0, yard.ground))


def test_a_fountain_faces_the_way():
    ways = fu.Lines(np.array([shapely.LineString([(-9, 4), (9, 4)])], dtype=object))
    rows, _ = pt.places(_yard(), _got(fountains=np.array([[0.0, 0.0]])), ways, [], fu.noise)
    assert abs(rows[0][3] - np.pi / 2) < 0.01 and rows[0][4] == pt.FOUNTAIN
