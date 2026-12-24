"""One door in one bay (pack/house_doors.py)."""

import math

import numpy as np

from prague_pipeline.pack.house_doors import HouseDoors

A, B = np.array([0.0, 0.0]), np.array([12.0, 0.0])  # a street front of four 3 m bays, facing north (-z)
UP = -math.pi / 2


def _door(x, z=0.0, a=UP, w=1.6, k=0):
    return [x, z, 200.0, a, w, k]


def _flat(xz):
    return np.full(len(xz), 200.0)


def test_the_facades_own_door_takes_the_bay_of_the_mapped_entrance_and_no_panel_is_left_over_it():
    d = HouseDoors([_door(7.9)])
    assert d.give([(5, A, B, 4, True)], True) == (5, 2)
    rows, fates = d.rows(_flat)
    assert rows == [] and fates["drawn_by_facade"] == 1


def test_other_doors_stand_in_the_middle_of_their_bays_and_never_two_in_one():
    d = HouseDoors([_door(1.0), _door(5.8, w=4.0, k=1), _door(3.9, k=2), _door(1.9, k=1)])
    assert d.give([(0, A, B, 4, True)], True) == (0, 0)
    rows, fates = d.rows(_flat)
    assert [(r[0], r[4]) for r in rows] == [(4.5, 2.3)]
    assert fates["same_bay_dropped"] == 2


def test_a_door_facing_the_other_way_or_on_a_wall_without_bays_stays_where_it_is():
    d = HouseDoors([_door(5.0, a=0.0), _door(20.2)])
    assert d.give([(0, A, B, 4, True), (1, B, np.array([30.0, 0.0]), 0, False)], True) is None
    rows, _ = d.rows(_flat)
    assert [r[0] for r in rows] == [5.0, 20.2]


def test_a_seeded_facade_door_clears_the_panel_in_its_bay():
    d = HouseDoors([_door(4.0, k=3)])
    assert d.give([(0, A, B, 4, True)], True) is None
    d.seeded(1, A, B, 4)
    assert d.rows(_flat)[0] == []
