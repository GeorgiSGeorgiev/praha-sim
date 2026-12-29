"""water.drop_submerged: lines drawn under the river surface are dropped (synthetic data only)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import LineString

from prague_pipeline.pack import water
from prague_pipeline.pack.frame import scene_to_krovak
from prague_pipeline.terrain import Grid


def _flat_dem(elev: float = 200.0) -> Grid:
    e, n = scene_to_krovak(np.array([0.0]), np.array([0.0]))
    w, no = float(np.floor(e[0] / 10) * 10 - 2000), float(np.ceil(n[0] / 10) * 10 + 2000)
    return Grid(np.full((400, 400), elev, dtype=np.float32), w, no, 10.0)


def _lines(rows: list[tuple]) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "geometry": [LineString(r[0]) for r in rows],
            "kind": [r[1] for r in rows],
            "cls": [r[2] for r in rows],
            "bridge": [r[3] for r in rows],
        }
    )


def test_jetties_and_drowned_walls_go_but_bridges_and_river_walls_stay():
    river = shapely.box(0, 0, 100, 400)  # the DEM reads 200 over it, the water stands at 201
    pieces = {(0, 0): [(river, 201.0)]}
    lines = _lines(
        [
            ([(20, 50), (80, 50)], 0, 13, False),  # footway on a pontoon: drowned
            ([(20, 90), (80, 90)], 0, 13, True),  # footbridge: stays
            ([(-80, 50), (-20, 50)], 0, 13, False),  # street on the bank: stays
            ([(-30, 120), (10, 120)], 0, 13, False),  # a quay path a quarter in the water: stays
            ([(50, 150), (50, 250)], 4, 4, False),  # 1 m wall on the river bed: drowned
            ([(60, 150), (60, 250)], 4, 16, False),  # 4 m river wall standing out of the water: stays
            ([(70, 150), (70, 250)], 1, 1, False),  # rail track in the river: drowned
        ]
    )
    out, counts = water.drop_submerged(lines, pieces, _flat_dem())
    assert counts["lines"] == 2 and counts["walls"] == 1
    kept = [(int(k), int(c), bool(b)) for k, c, b in zip(out["kind"], out["cls"], out["bridge"], strict=True)]
    assert kept == [(0, 13, True), (0, 13, False), (0, 13, False), (4, 16, False)]


def test_walls_that_enter_the_water_twice_or_only_touch_it():
    bays = shapely.union(shapely.box(0, 0, 100, 60), shapely.box(0, 61, 100, 200))  # a pier 1 m wide between
    pieces = {(0, 0): [(bays, 201.0)]}
    lines = _lines([([(50, 10), (50, 190)], 4, 4, False), ([(0, -50), (0, 0)], 4, 4, False)])
    out, counts = water.drop_submerged(lines, pieces, _flat_dem())
    assert counts["walls"] == 1 and len(out) == 1


def test_nothing_to_do_without_water():
    lines = _lines([([(0, 0), (10, 0)], 0, 13, False)])
    out, counts = water.drop_submerged(lines, {}, _flat_dem())
    assert len(out) == 1 and counts["lines"] == 0


def test_a_gangway_to_a_boat_goes_and_real_footbridges_stay():
    river = np.array([shapely.box(0, 0, 100, 400)], dtype=object)
    rows = [
        ([(-20, 50), (0, 50)], False),  # path on the quay
        ([(0, 50), (6, 50)], True),  # gangway in two pieces ...
        ([(6, 50), (12, 50)], True),
        ([(12, 50), (12, 80)], False),  # ... to a pontoon, which is not drawn
        ([(0, 200), (40, 200)], True),  # a footbridge over the river, mapped in three pieces
        ([(40, 200), (70, 200)], True),
        ([(70, 200), (100, 200)], True),
        ([(-1, 300), (0.5, 300)], True),  # a landing that ends at the quay's edge
    ]
    g = np.array([LineString(r[0]) for r in rows], dtype=object)
    br = np.array([r[1] for r in rows])
    drop = water.gangways(g, br, np.ones(len(g), dtype=bool), river)
    assert drop.tolist() == [False, True, True, False, False, False, False, False]
