"""Towers fitted onto the measured ones, walls of a drawn body, fronts on stepped roofs, lanes off houses."""

import numpy as np
import shapely

from prague_pipeline.landmarks import body, fronts, towerfit
from prague_pipeline.landmarks.cut import plane
from prague_pipeline.roads.clearance import CAR_M, Clearance


def box3(x0, z0, x1, z1, y):
    return shapely.Polygon([(x0, z0, y), (x1, z0, y), (x1, z1, y), (x0, z1, y)])


def arr(items):
    out = np.empty(len(items), dtype=object)
    out[:] = items
    return out


def church():
    """A nave 30 x 12 at 15 m and a tower 8 x 8 with eaves at 30 m and a pyramid to 40 m."""
    c = [(0, 2), (8, 2), (8, 10), (0, 10)]
    cap = [shapely.Polygon([(*a, 30), (*b, 30), (4, 6, 40)]) for a, b in zip(c, c[1:] + c[:1], strict=True)]
    return arr([box3(8, 0, 38, 12, 15), box3(0, 0, 8, 2, 15), box3(0, 10, 8, 12, 15), *cap])


def tower(**kw):
    p = {"type": "tower", "plan": "square", "x": 5.6, "z": 7.0, "w": 6.0, "d": 6.0, "az": 270.0}
    return p | {"bodyTop": 26.0, "roofTop": 40.0} | kw


def test_a_tower_beside_the_measured_one_moves_onto_it():
    f = church()
    p = tower()
    assert towerfit.fit(p, f, np.array([0, len(f)]), [0], 0.0)
    assert abs(p["x"] - 4) < 0.2 and abs(p["z"] - 6) < 0.2
    assert abs(p["w"] - 8) < 0.3 and abs(p["d"] - 8) < 0.3
    assert abs(p["bodyTop"] - 30) < 0.2


def test_a_hand_measured_tower_stays():
    f = church()
    p = tower(measured=True)
    assert towerfit.fit(p, f, np.array([0, len(f)]), [0], 0.0) is None
    assert p["x"] == 5.6


def test_walls_close_a_long_edge_with_two_neighbours():
    # one high roof along two lower ones of different height: the wall reaches each of them
    faces = [box3(0, 0, 20, 5, 20), box3(0, 5, 10, 10, 8), box3(10, 5, 20, 10, 14)]
    roof = [(shapely.force_2d(q), plane(shapely.get_coordinates(q.exterior, include_z=True))) for q in faces]
    walls = body._walls(roof, 0.0)
    on = [w for w in walls if w[1] == 5 and w[4] == 5 and w[2] == 20]
    low = {round((w[0] + w[3]) / 2): min(w[6], w[7]) for w in on}
    assert low[5] <= 8 and 8 < low[15] <= 14


def test_a_front_is_cut_where_the_roof_jumps():
    faces = arr([box3(0, 0, 10, 5, 10), box3(10, 0, 30, 5, 25)])
    a, b, n = np.array([0.0, 5.0]), np.array([30.0, 5.0]), np.array([0.0, 1.0])
    runs = fronts._level_runs(faces, a, b, n, 0.0, 30.0)
    assert len(runs) == 2 and abs(runs[0][1] - 10) < 0.6
    assert len(fronts._level_runs(faces[1:], a, b, n, 10.0, 30.0)) == 1


def test_bare_upper_walls_of_a_church_get_windows():
    made = {"walls": [[0, 0, 22, 30, 0, 22, 10, 10], [0, 0, 9, 0, 9, 9, 0, 0]]}
    ups = body.auto_upper(made, 0.0, "lancet", 5.0)
    assert len(ups) == 1
    t = ups[0]["tiers"][0]
    assert t["from"] == 10 and t["to"] == 22 and t["sill"] + t["h"] < 12


def test_lanes_leave_the_house_and_joints_hold():
    house = shapely.box(20, -10, 40, 1.0)  # reaches a metre over the middle of the line y = 0
    lines = arr([shapely.LineString([(0, 0), (60, 0)]), shapely.LineString([(60, 0), (60, 50)])])
    c = Clearance(lines, np.array([1, 1]), np.array([False, False]), arr([house]))
    a, b = c.move(lines)
    assert a.distance(house) > CAR_M - 0.25
    assert shapely.Point(a.coords[-1]).distance(shapely.Point(b.coords[0])) < 1e-6
    assert shapely.hausdorff_distance(a, lines[0]) < 3.7


def test_tunnels_stay_under_the_house():
    house = shapely.box(20, -10, 40, 1.0)
    lines = arr([shapely.LineString([(0, 0), (60, 0)])])
    c = Clearance(lines, np.array([1]), np.array([True]), arr([house]))
    assert shapely.equals(c.move(lines)[0], lines[0])
