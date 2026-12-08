"""Passages through buildings on roads (pack/passages.py) and barriers across roads (pack/crossings.py).

Synthetic data only: a flat DEM at 200 m, roads along x, buildings as boxes.
"""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import LineString, box

from prague_pipeline.pack import crossings, passages
from prague_pipeline.pack.frame import scene_to_krovak
from prague_pipeline.terrain import Grid


def _flat_dem(elev: float = 200.0) -> Grid:
    e, n = scene_to_krovak(np.array([0.0]), np.array([0.0]))
    w, no = float(np.floor(e[0] / 10) * 10 - 2000), float(np.ceil(n[0] / 10) * 10 + 2000)
    return Grid(np.full((400, 400), elev, dtype=np.float32), w, no, 10.0)


def _lines(rows):
    """rows: (coords, kind, cls, width)."""
    return pd.DataFrame(
        {
            "geometry": [LineString(c) for c, *_ in rows],
            "kind": [r[1] for r in rows],
            "cls": [r[2] for r in rows],
            "bridge": False,
            "width_m": [float(r[3]) for r in rows],
        }
    )


def _buildings(polys, eaves):
    return pd.DataFrame(
        {
            "fp": np.array(polys, dtype=object),
            "eave_abs": [200.0 + e for e in eaves],
            "wall_bottom": 199.5,
        }
    )


ROAD = ([(-50.0, 0.0), (50.0, 0.0)], 0, 7, 8.0)  # corridor z -4.5 .. 4.5


def test_a_road_through_a_house_gets_a_passage_as_wide_as_the_road():
    out, counts = passages.find(_lines([ROAD]), _buildings([box(-5, -10, 5, 10)], [15.0]), _flat_dem())
    assert counts["passages"] == 1
    x, z, a, w, h = out[0]
    assert box(-5, -10, 5, 10).contains(shapely.Point(x, z))
    assert abs(math.cos(a)) > 0.99  # along the road
    assert abs(w - 9.0) < 0.2  # width 8 m plus the kerbs
    assert abs(h - (passages.CLEAR_ROAD_M + 0.5)) < 0.2  # crown over the road, above the wall bottom


def test_two_houses_meeting_over_the_road_get_two_tunnels_of_one_height():
    north, south = box(-5, 0, 5, 10), box(-5, -10, 5, 0)  # party wall on the road axis
    b = _buildings([north, south], [15.0, 5.0])  # the low one limits the crown: 205 - 1.5
    out, counts = passages.find(_lines([ROAD]), b, _flat_dem())
    assert counts["passages"] == 2
    assert out[0][4] == out[1][4] and abs(out[0][4] - 4.0) < 0.2  # 203.5 over the wall bottom 199.5
    assert all(abs(p[3] - 4.5) < 0.2 for p in out)  # each covers its half of the road
    assert {north.contains(shapely.Point(p[0], p[1])) for p in out} == {True, False}


def test_a_wall_grazing_the_kerb_is_a_mapping_offset_a_shed_stays_and_a_canopy_keeps_its_roof():
    graze = box(-5, 3.6, 5, 12)  # reaches 0.9 m into the corridor
    shed = box(20, -6, 26, 6)  # eave 2.4 m over the road: too low even for a canopy
    out, counts = passages.find(_lines([ROAD]), _buildings([graze, shed], [15.0, 2.4]), _flat_dem())
    assert out == [] and counts["grazing"] == 1 and counts["too_low"] == 1
    out, counts = passages.find(_lines([ROAD]), _buildings([shed], [3.0]), _flat_dem())  # a canopy
    assert counts["canopies"] == 1 and abs(out[0][4] - (3.0 - passages.CANOPY_ROOF_M + 0.5)) < 0.05


def test_a_sidewalk_mapped_inside_a_row_of_facades_is_no_arcade():
    row = [box(-30, 3, -10, 15), box(-10, 3, 10, 15), box(10, 3, 30, 15)]  # touching houses
    walk = ([(-50.0, 3.5), (50.0, 3.5)], 0, 11, 2.0)  # 0.5 m inside the facade line z = 3
    out, counts = passages.find(_lines([walk]), _buildings(row, [15.0] * 3), _flat_dem())
    assert out == [] and counts["grazing"] == 3


def test_walls_across_a_road_are_cut_but_walls_along_its_edge_stay():
    lines = _lines([ROAD])
    wl = pd.DataFrame(
        {
            "geometry": [
                LineString([(0, 20), (0, -1.5)]),  # ends inside the carriageway
                LineString([(-30, 3.9), (30, 3.9)]),  # along the kerb, inside the drawn edge
            ],
            "cls": [9, 9],
        }
    )
    out, cuts = crossings.cut_walls(wl, lines, 0.5, 2.0)
    assert cuts == 1
    g = out["geometry"].to_numpy()
    assert len(g) == 2
    assert shapely.get_coordinates(g[0])[:, 1].min() >= 4.5  # cut back to the edge plus clearance
    assert shapely.length(g[1]) == 60.0


def test_doors_in_a_passage_opening_are_dropped_and_the_rest_of_the_facade_keeps_its_doors():
    from prague_pipeline.pack import entrances

    house = box(0, 0, 20, 12)  # a passage 4 m wide runs north-south through it at x = 10
    ops = passages.openings([[10.0, 6.0, math.pi / 2, 4.0, 4.5]], np.array([house], dtype=object))
    assert len(ops) == 1
    x0, z0, x1, z1 = ops[0].bounds
    assert (x0, x1) == (8.0, 12.0) and z0 == -passages.OPEN_OUT_M and z1 == 12 + passages.OPEN_OUT_M
    rows = [
        [10.0, 0.0, 200.0, -1.57, 1.6, 0],  # in the opening
        [12.5, 12.0, 200.0, 1.57, 1.6, 1],  # beside it, its door reaching in (0.5 m from the edge)
        [16.0, 0.0, 200.0, -1.57, 1.6, 0],  # further along the same front
        [0.0, 6.0, 200.0, 3.14, 1.6, 2],  # on the side wall
    ]
    kept, dropped = entrances.outside(rows, ops)
    assert dropped == 2
    assert [r[0] for r in kept] == [16.0, 0.0]
