"""Cycle paths, lanes and parking (pack/cycling.py)."""

from __future__ import annotations

import numpy as np
import pandas as pd
from shapely.geometry import LineString

from prague_pipeline.pack import cycling as cy


def test_cycleways_and_paths_open_to_bicycles_are_rideable():
    df = pd.DataFrame(
        {
            "highway": ["cycleway", "footway", "footway", "path", "cycleway", "residential"],
            "bicycle": [None, None, "designated", "yes", "dismount", "yes"],
        }
    )
    assert cy.rideable(df).tolist() == [True, False, True, True, False, False]


def test_a_lane_lies_on_the_side_it_is_mapped_on():
    df = pd.DataFrame(
        {
            "cycleway": ["lane", "lane", None, None, "no"],
            "cycleway_right": [None, None, "lane", None, None],
            "cycleway_left": [None, None, None, "track", None],
            "oneway": [None, "yes", None, None, None],
        }
    )
    right, left = cy.lane_sides(df)
    assert right.tolist() == [True, True, True, False, False]
    assert left.tolist() == [True, False, False, True, False]


def test_an_edge_finds_the_way_it_lies_on_and_its_direction():
    way = np.array([LineString([(0, 0), (100, 0)]), LineString([(0, 5), (100, 5)])], dtype=object)
    edges = np.array([LineString([(20, 5.1), (60, 5.1)]), LineString([(60, 0), (20, 0)])], dtype=object)
    crossing = LineString([(50, -40), (50, 40)])
    assert cy.on_ways(np.append(edges, crossing), way).tolist() == [1, 0, -1]
    assert cy.same_way(edges[0], way[1])
    assert not cy.same_way(edges[1], way[0])


def test_capacity_is_marked_when_it_is_a_guess():
    cap, est = cy._capacity(pd.Series(["12", None, "200", "x"]), np.array([0, 2, 0, 1]))
    assert cap.tolist() == [12, 4, cy.MAX_CAPACITY, 6]
    assert est.tolist() == [False, True, False, True]


def test_shares_carry_the_names_the_worker_reads():
    v = {"motorcycle": 0.02, "lane_factor": 2, "bicycle_hour": [0.1] * 24, "path_per_m": 0.006}
    got = cy.shares([{"id": "tw-sim-shares", "values": v}])
    assert got["laneFactor"] == 2 and got["pathPerM"] == 0.006
    assert len(got["bicycleHour"]) == 24 and got["motorcycle"] == 0.02
