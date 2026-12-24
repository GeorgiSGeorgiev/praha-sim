"""content/animals.py: places clear of what stands there, and runs that touch no other trunk."""

import numpy as np
import shapely

from prague_pipeline.content import animals
from prague_pipeline.pack.fairs import Ground


def ground(trees, houses=(), roads=()) -> Ground:
    none = np.empty(0, dtype=object)
    t = np.array([shapely.Point(p) for p in trees], dtype=object)
    r = np.array([shapely.LineString(p) for p in roads], dtype=object)
    h = np.array(list(houses) or [shapely.box(500, 500, 510, 510)], dtype=object)
    g = Ground(h, np.ones(len(h), bool), r, np.full(len(r), 3.0), none, none, np.empty(0), t,
               np.full(len(t), 10.0), none, none, None)  # fmt: skip
    g.monuments = []
    return g


def test_pigeons_keep_off_houses_trees_and_roads():
    house, tree = shapely.box(-10, 4, 10, 12), (3.0, -3.0)
    g = ground([tree], [house], [[(-20, -8), (20, -8)]])
    p = np.reshape(animals.spots(animals.room(g, 0, 0, 14), 20, np.random.default_rng(1)), (-1, 2))
    assert len(p) == 20
    assert shapely.distance(shapely.points(p), house).min() >= animals.HOUSE_M - 0.02
    assert np.hypot(*(p - tree).T).min() >= animals.TRUNK_M - 0.05
    assert (p[:, 1] > -8 + 3).all()


def test_squirrels_run_neither_through_a_house_nor_over_a_road():
    trees = [(0, 0), (6, 0), (12, 0), (18, 0), (0, 8), (6, 8), (24, 0)]
    g = ground(trees, [shapely.box(8, -1, 10, 1)], [[(21, -20), (21, 20)]])
    runs = animals.runs(g, 8, 2, 40, 3, np.random.default_rng(2))
    assert runs
    for r in runs:
        at = np.reshape(r, (-1, 3))[:, :2]
        line = shapely.LineString(at)
        assert line.distance(g.houses[0]) > 1 and line.distance(g.roads[0]) > 3


def test_a_run_goes_round_no_other_trunk():
    g = ground([(0, 0), (5, 0.1), (10, 0), (15, 0)])
    for r in animals.runs(g, 7, 0, 40, 2, np.random.default_rng(3)):
        steps = np.diff(np.reshape(r, (-1, 3))[:, 0])
        assert (np.abs(steps) < 6).all()
