"""The room between the houses along a street (pack/house_room.py)."""

import numpy as np
import shapely

from prague_pipeline.pack import house_room as hr

LINE = [np.array([[0.0, 0.0], [30.0, 0.0]])]
ONE = np.array([1])
NO = np.zeros(1, bool)


def _rows(foot, open_=(), back=ONE):
    return hr.rows(LINE, NO, ONE, back, hr.Walls(np.array(foot, object), np.array(open_, object)))


def test_a_house_corner_beside_the_line_is_the_room_there():
    # (z points south: right of travel along +x is +z)
    e, start, right, left = _rows([shapely.box(12, 2.0, 18, 9)])
    assert e.tolist() == [0] and start.tolist() == [0, 11]
    assert right[5] == 200 and right[3] == 200  # a car's length before the corner too
    assert right[0] == hr.NONE and (left == hr.NONE).all()


def test_a_wide_street_needs_no_rows():
    assert len(_rows([shapely.box(0, 4.0, 30, 9)])[0]) == 0


def test_a_line_a_little_inside_a_house_leads_out_of_it():
    _, _, right, left = _rows([shapely.box(-5, -0.5, 40, 9)])
    assert right[5] == -50 or left[5] == -50
    assert left[5] == -50 if right[5] == hr.NONE else right[5] == -50


def test_the_opening_of_a_passage_is_free_and_its_sides_are_walls():
    house = shapely.box(10, -8, 20, 8)
    _, _, right, left = _rows([house], [shapely.box(9, -2.2, 21, 2.2)])
    assert right[5] == 220 and left[5] == 220


def test_far_inside_a_house_nothing_is_said():
    _, _, right, _ = _rows([shapely.box(-50, -8, 80, 8), shapely.box(5, 50, 6, 51)]) or (0, 0, [hr.NONE], 0)
    assert all(v == hr.NONE for v in right)


def test_the_corner_house_of_a_turn_is_given_as_points():
    ways = [np.array([[-30.0, 0.0], [0.0, 0.0]]), np.array([[0.0, 0.0], [0.0, 30.0]])]
    two = np.array([1, 1])
    ends = (np.array([0, 1]), np.array([1, 2]))
    nodes = np.array([[-30.0, 0.0], [0.0, 0.0], [0.0, 30.0]])
    walls = hr.Walls(np.array([shapely.box(-20, 3.0, -3.0, 20)], object), np.zeros(0, object))
    node, start, dx, dz = hr.corners(ways, np.zeros(2, bool), two, two, ends, nodes, walls)
    assert node.tolist() == [1] and start[-1] == len(dx) == len(dz) > 5
    x, z = (dx.astype(int) - 128) * hr.CORNER_UNIT_M, (dz.astype(int) - 128) * hr.CORNER_UNIT_M
    assert np.hypot(x + 3, z - 3).min() < 0.1
    far = hr.Walls(np.array([shapely.box(-20, 9.0, -9.0, 20)], object), np.zeros(0, object))
    assert len(hr.corners(ways, np.zeros(2, bool), two, two, ends, nodes, far)[0]) == 0


def test_a_garden_wall_opposite_a_house_keeps_the_lane_from_ending_in_it():
    house, wall = shapely.box(-5, 2.0, 40, 9), shapely.box(-5, -2.8, 40, -2.4)
    _, _, right, left = _rows([house, wall])
    assert right[5] == 200 and left[5] == 240
