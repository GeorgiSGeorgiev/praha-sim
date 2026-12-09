"""Pedestrian graph rules (pack/peds_rules.py): dual carriageways, one-sided sidewalks, tram offset,
water and walls."""

import numpy as np
import shapely

from prague_pipeline.pack import peds_rules as pr


def _line(*pts):
    return shapely.LineString(pts)


def test_dual_carriageway_inner_side_has_no_sidewalk():
    east = _line((0, 0), (200, 0))  # one-way east
    west = _line((200, 20), (0, 20))  # one-way west, 20 m to its left (north)
    far = _line((200, 80), (0, 80))  # too far to count
    g = np.array([east, west, far], dtype=object)
    left, right = pr.dual_carriageway_sides(g, np.array([1, 1, 1]), np.array([4, 4, 4]))
    assert left.tolist() == [True, True, False]  # the other carriageway is on the left of both
    assert not right.any()
    # a carriageway on its right: the pair mirrored
    south = _line((200, -20), (0, -20))
    _, rgt = pr.dual_carriageway_sides(
        np.array([east, south], dtype=object), np.array([1, 1]), np.array([4, 4])
    )
    assert rgt[0]
    # too close (< 6 m), a two-way road, or a minor class: no exclusion
    near = _line((200, 3), (0, 3))
    for geoms, ow, cl in (
        (np.array([east, near], dtype=object), [1, 1], [4, 4]),
        (np.array([east, west], dtype=object), [1, 0], [4, 4]),
        (np.array([east, west], dtype=object), [1, 1], [4, 2]),
    ):
        lft, rgt = pr.dual_carriageway_sides(geoms, np.array(ow), np.array(cl))
        assert not lft.any() and not rgt.any()
    # parallel one-way the same way is no carriageway pair
    same = _line((0, 20), (200, 20))
    lft, rgt = pr.dual_carriageway_sides(
        np.array([east, same], dtype=object), np.array([1, 1]), np.array([4, 4])
    )
    assert not lft.any() and not rgt.any()


def test_dual_needs_most_of_the_edge():
    east = _line((0, 0), (200, 0))
    short = _line((60, 20), (0, 20))  # beside only 30 % of it
    lft, _ = pr.dual_carriageway_sides(
        np.array([east, short], dtype=object), np.array([1, 1]), np.array([4, 4])
    )
    assert not lft[0]


def test_sidewalk_sides_combine_tags_and_dual():
    tag = np.array([-1, -1, 1, 2, 3, 1])
    dl = np.array([False, True, False, False, False, False])
    dr = np.array([False, False, False, False, True, True])
    al, ar = pr.sidewalk_sides(tag, dl, dr)
    assert al.tolist() == [True, False, False, True, True, False]
    assert ar.tolist() == [True, True, True, False, False, False]  # tag right only + dual right: nothing left


def test_obstacles_water_and_walls_with_gates():
    river = shapely.box(0, 0, 100, 40)
    walls = [np.array([[50.0, 100], [50, 200]])]
    gates = np.array([[50.0, 150.0, 4.0]])
    ob = pr.Obstacles(np.array([river], dtype=object), walls, gates)
    assert ob.inside_water_m(_line((-20, 20), (120, 20))) > 90
    assert ob.inside_water_m(_line((-20, 41), (120, 41))) == 0  # along the bank
    assert (
        ob.inside_water_m(_line((-20, 39.5), (120, 39.5))) == 0
    )  # tolerance: the shrunk water keeps 1.5 m off
    assert ob.crosses_wall(_line((40, 120), (60, 120)))
    assert not ob.crosses_wall(_line((40, 150), (60, 150)))  # through the gate
    assert not ob.crosses_wall(_line((40, 250), (60, 250)))
    none = pr.Obstacles(np.empty(0, dtype=object), None, None)
    assert none.inside_water_m(_line((0, 0), (1, 1))) == 0 and not none.crosses_wall(_line((0, 0), (1, 1)))


def test_tram_offset_constant_is_the_two_track_gauge_estimate():
    assert pr.TRAM_EXTRA_HALF_M == 3.3
