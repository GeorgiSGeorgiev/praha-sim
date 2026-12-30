"""Gardens round the houses: which ground belongs to which house, fences, gates and paths."""

import json

import numpy as np
import pandas as pd
import pytest
import shapely
import shapely.affinity
from shapely.geometry import LineString, Point, box

from prague_pipeline.gardens import access as ac
from prague_pipeline.gardens import cells, colony, zoo_ground
from prague_pipeline.gardens import drives as dr
from prague_pipeline.gardens import fences as fe
from prague_pipeline.gardens import lanes as la
from prague_pipeline.gardens import plots as pl
from prague_pipeline.gardens import shrubs as sh
from prague_pipeline.gardens import surfaces as su
from prague_pipeline.gardens import things as th
from prague_pipeline.pack import walls

NONE = np.empty(0, dtype=object)


def _houses(**over):
    row = dict(
        footprint_m2=100.0,
        floors=2,
        flats=1,
        party=0.0,
        residential=True,
        public=False,
        old=False,
        ancient=False,
    )
    return pd.DataFrame([row | over])


def _street(fence=None):
    """Two houses side by side, each on its own plot in a garden plot; the street to the north."""
    geoms, land = [], []
    for x in (0, 20):
        hole = box(x + 5, 10, x + 15, 20)
        geoms += [hole, box(x, 0, x + 20, 40).difference(hole)]
        land += [pl.BUILT, pl.GARDEN]
    geoms.append(box(0, -8, 40, 0))
    land.append(pl.OTHER)
    plots = pd.DataFrame({"id": [11, 12, 21, 22, 90], "land": land})
    h = pd.concat([_houses(), _houses()], ignore_index=True)
    hg = np.array([geoms[0], geoms[2]], dtype=object)
    f = np.array(fence or [], dtype=object)
    return pl.build(
        plots,
        np.array(geoms, dtype=object),
        h,
        hg,
        f,
        np.array([geoms[-1]], dtype=object),
        np.zeros(len(h), bool),
    )


def test_a_house_gets_its_garden_but_not_the_street():
    p = _street()
    assert len(p.ground) == 2 and p.of_plot.tolist() == [0, 0, 1, 1, -1]
    assert np.allclose(shapely.area(p.ground), 800) and p.ident.tolist() == [11, 21]
    assert p.kind.tolist() == [pl.FAMILY, pl.FAMILY]


def test_a_real_fence_parts_two_properties():
    # a third garden behind, fenced off from the first house's garden, open to the second's
    a, b = box(0, 0, 10, 10), box(10, 0, 20, 10)
    c = box(0, 10, 20, 20)
    owner = np.array([0, 1, -1])
    i, j, line = pl.borders(np.array([a, b, c], dtype=object))
    f = np.array([LineString([(0, 10.1), (10, 10.1)])], dtype=object)
    open_ = pl.fenced(line, f) < pl.FENCED_SHARE
    got = pl.join(owner, np.ones(3, bool), i, j, shapely.length(line), open_)
    assert got.tolist() == [0, 1, 1]


def test_kinds_of_places():
    def kind(area=600.0, allot=False, **over):
        return int(pl.kind_of(_houses(**over), np.array([area]), np.array([allot]))[0])

    assert kind() == pl.FAMILY
    assert kind(party=0.5) == pl.TERRACED
    assert kind(footprint_m2=220, floors=3, old=True, area=1500.0) == pl.VILLA
    # Juliska: a house of flats on a plot of its own; a closed block; a slab in the open green
    assert kind(footprint_m2=260, floors=4, flats=8, area=1000.0) == pl.FLATS
    assert kind(footprint_m2=300, floors=5, flats=15, party=0.5, area=500.0) == pl.BLOCK
    assert kind(footprint_m2=700, floors=8, flats=64, area=760.0) == pl.ESTATE
    assert kind(ancient=True) == pl.VILLAGE
    assert kind(public=True, flats=1) == pl.INSTITUTION
    assert kind(footprint_m2=25, residential=False, allot=True, area=300.0) == pl.HUT


def test_the_same_fence_every_time_and_one_style_per_front():
    p = _street()
    runs = fe.Runs()
    lines = np.array([LineString([(0, 0), (12, 0)]), LineString([(15, 0), (20, 0)])], dtype=object)
    street = np.array([box(0, -8, 40, 0)], dtype=object)
    fe.dress(lines, np.array([99, 99]), True, p, street, runs)
    assert runs.front == [0, 0] and runs.style[0] == runs.style[1] and runs.height[0] == runs.height[1]
    again = fe.Runs()
    fe.dress(lines, np.array([99, 2]), True, p, street, again)
    assert again.style == [runs.style[0], fe.MESH]  # what the map knows wins


def test_generated_borders_leave_real_fences_houses_and_the_middle_line_once():
    p = _street()
    real = np.array([LineString([(0, 0), (40, 0)])], dtype=object)
    houses = np.array([box(4.7, 9.7, 15.3, 20.3), box(24.7, 9.7, 35.3, 20.3)], dtype=object)
    got = fe.missing(p, real, houses, NONE)
    # both outer sides, the back and one line in the middle, each up to the real fence
    assert abs(shapely.length(got).sum() - (3 * 40 + 40 - 3 * 1.3)) < 1.0


def test_a_wicket_and_a_path_to_the_door():
    p = _street()
    runs = fe.Runs()
    for x in (0, 20):
        runs.add(LineString([(x, 0), (x + 20, 0)]), fe.PLANK, 1.5, 3, True, x // 20)
    houses = np.array([box(5, 10, 15, 20), box(25, 10, 35, 20)], dtype=object)
    paving = np.array([box(29, 0, 31, 10)], dtype=object)  # the second house has a mapped path
    paths, n = ac.wickets(runs, p, houses, {}, paving, np.zeros(2, bool))
    assert n["wickets"] == 2 and n["paths_real"] == 1 and len(paths) == 1
    line, _, who = paths[0]
    assert who == 0 and shapely.get_coordinates(line)[-1].tolist() == [10, 10]
    gates = [g for g, s in zip(runs.line, runs.style, strict=True) if s & fe.WICKET]
    assert [round(g.centroid.x) for g in gates] == [10, 30]
    # the front stays closed but for the gates
    assert abs(sum(g.length for g in runs.line) - 40) < 1e-6


def test_a_path_goes_round_the_house():
    house = box(5, 10, 15, 20)
    way = ac.around(np.array([10.0, 0.0]), np.array([10.0, 20.0]), house)
    assert shapely.intersection(way, shapely.buffer(house, -0.3)).length == 0 and way.length < 45


def test_a_garden_is_furnished_the_same_every_time_and_in_its_place():
    ground, house = box(0, 0, 24, 40), box(7, 8, 17, 18)
    path = box(11.4, 0, 12.6, 8)
    taken = shapely.union_all([shapely.buffer(house, 0.4), path])
    front = LineString([(0, 0), (24, 0)])
    got = [th.furnish(k, pl.FAMILY, ground, house, taken, front, (12, 0), 0.0) for k in range(40)]
    again = th.furnish(3, pl.FAMILY, ground, house, taken, front, (12, 0), 0.0)
    assert again.things == got[3].things and [a[0].wkt for a in again.areas] == [
        a[0].wkt for a in got[3].areas
    ]
    # nothing on the house, on the path or on the neighbours' ground, and nothing in each other's way
    for g in got:
        shapes = [
            th.rect(x, z, a, th.SIZE[k])
            for x, z, k, a, _ in g.things
            if k not in (th.TABLE, th.PARASOL, th.CLIMBER)
        ]
        shapes += [a[0] for a in g.areas]
        for i, s in enumerate(shapes):
            assert ground.contains(s) and s.intersection(taken).area < 1e-6
            assert all(s.intersection(o).area < 1e-6 for o in shapes[:i])
    at = {k: [t for g in got for t in g.things if t[2] == k] for k in range(len(th.KINDS))}
    assert np.mean([t[1] for t in at[th.COMPOST]]) > 22  # at the back
    assert np.mean([np.hypot(t[0] - 12, t[1]) for t in at[th.BINS]]) < 4  # by the gate
    beds = [a[0].centroid.y for g in got for a in g.areas if a[1] == th.BED_AREA]
    assert np.mean(beds) > 18  # in the sun, south of the house
    assert len({tuple(sorted(t[2] for t in g.things)) for g in got}) > 25  # neighbours differ


def test_no_family_garden_round_a_school_or_an_estate():
    for kind in (pl.INSTITUTION, pl.ESTATE, pl.WORKS, pl.BLOCK):
        g = th.furnish(5, kind, box(0, 0, 60, 60), box(20, 20, 40, 40), box(20, 20, 40, 40), None, None, 0.0)
        assert not g.things and not g.areas


def test_a_pitch_of_the_right_size_is_a_tennis_court():
    marks, net = su.tennis(shapely.affinity.rotate(box(0, 0, 36, 18), 30))
    assert len(marks) == 9 and abs(net.length - (10.97 + 1.8)) < 1e-6
    assert abs(max(m.length for m in marks) / 2 - 23.77) < 0.3
    assert su.tennis(box(0, 0, 100, 60)) is None  # football
    assert su.tennis(box(0, 0, 28, 15)) is None  # basketball


def test_nobody_is_fenced_in():
    p = _street()
    runs = fe.Runs()
    ring = shapely.get_exterior_ring(p.ground[0])
    runs.add(ring, fe.MESH, 1.5, 0, True, -1)
    houses = np.array([box(5, 10, 15, 20), box(25, 10, 35, 20)], dtype=object)
    both = np.arange(2)
    assert ac.shut(p, runs, houses, both).tolist() == [0]  # the other has no fence on three sides
    assert ac.let_in(p, runs, np.array([0]), np.array([box(0, -8, 40, -1)], dtype=object)) == 1
    assert not len(ac.shut(p, runs, houses, both))
    gate = [g for g, s in zip(runs.line, runs.style, strict=True) if s & fe.WICKET]
    assert len(gate) == 1 and abs(gate[0].centroid.y) < 0.8  # on the street's side


def test_the_edge_of_a_crown_is_no_shrub():
    h = np.zeros((9, 9))
    h[4, 4] = 12.0
    near = sh.highest_near(h, 2)
    assert near[2, 2] == 12 and near[6, 4] == 12 and near[1, 4] == 0 and near.shape == h.shape


def test_a_street_surface_is_cut_at_the_plot_line_and_along_the_patches():
    street = np.array([shapely.box(-10, 0, 300, 10)], dtype=object)
    plot = np.array([shapely.box(0, 5, 40, 60)], dtype=object)
    got, row, own = su.split(street, plot)
    assert set(row) == {0}
    assert shapely.area(got[own]).sum() == pytest.approx(200)
    assert shapely.area(got[~own]).sum() == pytest.approx(2900)
    cut, of = su.in_patches(got[~own])
    assert shapely.area(cut).sum() == pytest.approx(2900)
    b = shapely.bounds(cut)
    assert (b[:, 2] - b[:, 0]).max() <= 125
    assert len(cut) == 4


def test_a_car_gate_gets_a_drive_to_the_garage_unless_paving_starts_there():
    ground = np.array([box(0, 0, 20, 30)], dtype=object)
    p = pl.Properties(ground, np.array([0]), np.array([pl.FAMILY]), np.array([7]), np.array([0]))
    houses = np.array([box(2, 10, 12, 20), box(15, 8, 19, 14)], dtype=object)
    gate = np.array([LineString([(15, 0), (18, 0)])], dtype=object)
    strips, cars, count = dr.drives(gate, np.array([0]), p, houses, NONE)
    assert count["drives_generated"] == 1
    strip, k = strips[0]
    assert k == 0
    assert strip.distance(houses[1]) < 0.05
    assert strip.within(ground[0].buffer(0.21))
    for x, z, a, _ in cars:
        assert not th.rect(x, z, a, (0.95, 2.3)).intersects(shapely.union_all(houses))
    _, _, count = dr.drives(gate, np.array([0]), p, houses, np.array([box(15, 0, 18, 8)], dtype=object))
    assert count["drives_real"] == 1
    assert count["drives_generated"] == 0


def test_the_kerb_is_the_strip_of_the_pavement_along_the_carriageway():
    pavement = np.array([box(0, 0, 50, 3)], dtype=object)
    road = np.array([box(0, 3, 50, 10), box(0, -40, 50, -30)], dtype=object)
    kerb, of = su.kerbs(pavement, road)
    assert of.tolist() == [0]
    assert kerb[0].bounds == pytest.approx((0, 3 - su.KERB_M, 50, 3))


def test_a_plot_line_just_inside_the_pavement_still_gets_its_street_fence():
    ground = np.array([box(0, 0, 20, 30)], dtype=object)
    p = pl.Properties(ground, np.array([0]), np.array([pl.VILLA]), np.array([7]), np.array([0]))
    pavement = np.array([box(-30, -3, 60, 0.3)], dtype=object)
    st, _, own = su.split(pavement, ground)
    street = st[~own]
    assert shapely.area(street).sum() == pytest.approx(pavement[0].area)
    house = np.array([box(6, 10, 14, 20)], dtype=object)
    got = fe.missing(p, NONE, np.concatenate([house, shapely.buffer(street, -0.1)]), street)
    assert sum(g.length for g in got) == pytest.approx(2 * 20 + 2 * 29.7, abs=0.5)


def test_lane_lines_lie_between_the_lanes():
    assert la.offsets(1, 1, 7.0) == [(0.0, False)]
    assert la.offsets(1, 1, 5.0) == []
    assert la.offsets(1, 0, 7.0) == []
    # two lanes one way, one back: the solid line is left of the driver's two
    assert la.offsets(2, 1, 9.0) == [(-1.5, True), (1.5, False)]
    got = la.dashes(LineString([(0, 0), (60, 0)]), False, 9.0, 9.0)
    assert [round(g.length, 2) for g in got] == [3.0] * 5
    assert got[-1].bounds[2] <= 51


def test_huts_of_a_colony_share_its_plot():
    plot = np.array([box(0, 0, 80, 30), box(100, 0, 120, 20)], dtype=object)
    hut_g = np.array([box(x, 12, x + 4, 16) for x in (10, 34, 58)], dtype=object)
    foot = shapely.area(hut_g)
    hut = colony.huts(hut_g, foot, np.array([box(-5, -5, 90, 40)], dtype=object))
    assert hut.all() and not colony.huts(hut_g, foot, NONE).any()
    plots = pd.DataFrame({"id": [7, 8], "land": [pl.GARDEN, pl.GARDEN]})
    got, geoms = colony.share_out(plots, plot, hut_g)
    assert len(got) == 4 and got["id"].is_unique and 7 not in got["id"].tolist()
    for i, g in enumerate(geoms[1:]):
        assert g.contains(hut_g[i]) and not any(g.intersects(o) for o in geoms[1:] if o is not g)


def test_a_wall_the_technical_map_has_too_is_drawn_once():
    osm = np.array([LineString([(0, 0), (20, 0)]), LineString([(0, 50), (20, 50)])], dtype=object)
    dtm = np.array([LineString([(-5, 1), (15, 1)]), LineString([(18, 50), (18, 90)])], dtype=object)
    none = np.zeros(2, bool)
    assert walls.not_in_the_technical_map(osm, none, dtm).tolist() == [False, True]
    assert walls.not_in_the_technical_map(osm, ~none, dtm).all()
    assert walls.not_in_the_technical_map(osm, none, NONE).all()


def test_two_neighbours_can_each_have_a_gate_in_the_fence_they_share():
    p = _street()
    runs = fe.Runs()
    runs.add(LineString([(0, 0), (40, 0)]), fe.MESH, 1.5, 0, True, -1)  # one fence along both fronts
    runs.add(LineString([(0, 0), (0, 40), (40, 40), (40, 0)]), fe.MESH, 1.5, 0, True, -1)
    runs.add(LineString([(20, 0), (20, 40)]), fe.MESH, 1.5, 0, True, -1)
    houses = np.array([box(5, 10, 15, 20), box(25, 10, 35, 20)], dtype=object)
    both = np.arange(2)
    assert ac.shut(p, runs, houses, both).tolist() == [0, 1]
    assert ac.let_in(p, runs, both, np.array([box(0, -8, 40, -1)], dtype=object)) == 2
    assert not len(ac.shut(p, runs, houses, both))
    gates = [g for g, s in zip(runs.line, runs.style, strict=True) if s >= fe.GATE]
    assert len(gates) == 2 and sorted(g.centroid.x > 20 for g in gates) == [False, True]
    assert all(g.centroid.y < 0.01 for g in gates)


def test_there_is_free_lawn_to_mow():
    house = box(10, 10, 20, 20)
    seen = 0
    for ident in range(8):
        g = th.furnish(ident, pl.FAMILY, box(0, 0, 30, 45), house, house, None, None, 0.0)
        lawn = [t for t in g.things if t[2] == th.LAWN]
        seen += len(lawn)
        for x, z, _, a, var in lawn:
            half = var // 100 / 10
            sq = th.rect(x, z, a, (half, half))
            assert (
                half >= th.LAWN_MIN_M - 0.05 and box(0, 0, 30, 45).contains(sq) and not sq.intersects(house)
            )
            assert not any(sq.intersects(a[0]) for a in g.areas)
    assert seen >= 5


def test_ivy_climbs_a_wall_of_the_house_and_no_path_runs_under_it():
    house, ground = box(10, 10, 20, 20), box(0, 0, 30, 45)
    path = box(14, 0, 16, 10)
    seen = 0
    for ident in range(60):
        g = th.furnish(ident, pl.VILLA, ground, house, house.union(path), None, None, 0.0)
        for x, z, what, a, _ in g.things:
            if what != th.CLIMBER:
                continue
            seen += 1
            at = Point(x, z)
            assert not house.contains(at) and at.distance(house) < 0.2 and at.distance(path) > 0.1
            # it looks away from the wall
            assert Point(x + np.cos(a), z + np.sin(a)).distance(house) > 1.0
    assert seen % 3 == 0 and seen >= 18


def test_the_gardens_hold_back_from_the_enclosures_of_the_zoo(tmp_path):
    f = tmp_path / "zoo.json"
    assert not len(zoo_ground.rings(f))
    f.write_text(json.dumps({"enclosures": [{"ring": [0, 0, 20, 0, 20, 20, 0, 20]}, {"ring": []}]}))
    rings = zoo_ground.rings(f)
    assert len(rings) == 1
    runs = fe.Runs()
    runs.add(LineString([(-1, -1), (21, -1)]), fe.MESH, 1.5, 0, True, -1)  # beside the yard: its own fence
    runs.add(LineString([(10, 10), (60, 10)]), fe.MESH, 1.5, 3, True, 7)  # leaves it
    runs.add(LineString([(22, 5), (25, 5)]), fe.MESH + fe.GATE, 1.5, 0, True, -1)
    runs.add(LineString([(0, 40), (20, 40)]), fe.WALL, 2.0, 0, True, -1)
    assert zoo_ground.hold_back(runs, rings) == pytest.approx(22 + 13.5 + 3)
    assert [round(g.length, 1) for g in runs.line] == [36.5, 20]
    assert (runs.tone[0], runs.front[0]) == (3, 7)
    c = cells.Cells(rings)
    c.thing(10, 10, th.SHRUB, 0, 0, True)
    c.thing(30, 10, th.SHRUB, 0, 0, True)
    c.area(box(5, 5, 9, 9), 0, 0, True)
    assert c.barred == 2 and [len(v["things"]) + len(v["areas"]) for v in c.at.values()] == [1]


def test_a_belt_of_evergreens_stands_inside_behind_the_fence_and_leaves_the_drive_free():
    front = LineString([(0, 0), (40, 0)])
    drive = box(18, -1, 22, 10)
    got = sh.belt(
        np.array([front], dtype=object), box(0, 0, 40, 30), np.array([drive], dtype=object), (3.5, 6)
    )
    assert len(got) > 30
    for x, z, h, own in got:
        assert 0.8 < z < 3 and not 17.7 < x < 22.3 and 3.5 <= h <= 6
        assert (own / 100 + 0.005) * 3.7 % 1 >= 0.75
