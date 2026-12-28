"""Walls, parapets and the water's edge as things nobody walks through (pack/solids.py)."""

import json

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.pack import lines as ln
from prague_pipeline.pack import solids, statues


def _build(monkeypatch, ways, runs=(), walls=(), water=(), things=()):
    """`ways`: (line, half width, flags)."""
    g = np.array([shapely.LineString(w[0]) for w in ways], dtype=object)
    half, flags = np.array([w[1] for w in ways], float), np.array([w[2] for w in ways], int)
    monkeypatch.setattr(solids, "walk_lines", lambda _: (g, half, flags))
    monkeypatch.setattr(solids, "sample_dem", lambda _, x, z: np.zeros(len(x)))
    table = pd.DataFrame(
        {"kind": [ln.KIND_WALL] * len(walls), "geometry": [shapely.LineString(w) for w in walls]}
    ).assign(width_m=0.4)
    area = shapely.box(-100, -100, 100, 100)
    data, count = solids.build(table, [], list(runs), None, b"", area, np.array(water, dtype=object), things)
    return solids.segments(json.loads(data)), count


def _dist(seg, x, z):
    return min(shapely.LineString([s[:2], s[2:4]]).distance(shapely.Point(x, z)) for s in seg)


def test_a_wall_opens_only_where_a_walkway_crosses_it(monkeypatch):
    seg, n = _build(monkeypatch, [([(0, -9), (0, 9)], 1.0, 0)], walls=[[(-20, 0), (20, 0)]])
    assert n["openings"] == 1 and _dist(seg, 0, 0) > 1.2
    assert _dist(seg, 5, 0) < 0.1 and _dist(seg, -5, 0) < 0.1


def test_a_parapet_stays_shut_for_the_bridge_and_for_the_street_under_it(monkeypatch):
    ways = [([(0, -9), (0, 9)], 1.0, solids.BRIDGE), ([(5, -9), (5, 9)], 1.0, 0)]
    xz = np.array([(-20.0, 0.0), (0.0, 0.0), (20.0, 0.0)])
    high, n = _build(monkeypatch, ways, runs=[(0, xz, np.full(3, 6.0))])
    assert n["openings"] == 0 and not high[:, 6].any()
    low, n = _build(monkeypatch, ways, runs=[(0, xz, np.full(3, 0.5))])
    assert n["openings"] == 1 and low[:, 6].all()


def test_the_land_is_on_the_left_of_the_waters_edge(monkeypatch):
    lake = shapely.box(-30, -30, 30, 30).difference(shapely.box(-5, -5, 5, 5))
    seg, n = _build(monkeypatch, [([(0, 0), (60, 0)], 1.0, 0)], water=[lake])
    assert n["openings"] == 0 and (seg[:, 6] == solids.WATER).all() and len(seg) == 8
    d = seg[:, 2:4] - seg[:, :2]
    mid = (seg[:, :2] + seg[:, 2:4]) / 2
    left = mid + np.column_stack([-d[:, 1], d[:, 0]]) / np.hypot(*d.T)[:, None]
    assert not shapely.contains_xy(lake, left[:, 0], left[:, 1]).any()


def test_a_walkway_mapped_in_the_wall_itself_has_a_free_middle(monkeypatch):
    seg, _ = _build(monkeypatch, [([(-9, 0.1), (9, 0.1)], 1.0, 0)], walls=[[(-20, 0), (20, 0)]])
    assert min(_dist(seg, x, 0.1) for x in np.linspace(-9, 9, 40)) >= 0.2 + solids.CLEAR_M - 0.05
    assert _dist(seg, 15, 0) < 0.1


def test_the_waters_edge_is_open_under_a_footbridge_only(monkeypatch):
    lake = shapely.box(-30, -30, 30, 30)
    ways = [([(-40, 0), (40, 0)], 1.0, solids.BRIDGE), ([(-40, 15), (40, 15)], 1.0, 0)]
    seg, _ = _build(monkeypatch, ways, water=[lake])
    assert _dist(seg, 30, 0) > 1.0 + solids.WATER_HALF_M and _dist(seg, 30, 15) < 0.1


def test_the_plinths_of_a_bridge_are_met_on_its_deck_only(monkeypatch):
    bridge = {"type": "parapet", "statues": [[4.6, 0.0, -1.0, 0.0, 6.0]]}
    square = {"type": "statue", "x": -3.0, "z": 0.0, "w": 2.0, "d": 2.0, "az": 0.0, "base": 0.0}
    on_roof = {**square, "x": 3.0, "onRoof": True}
    got = statues.things([{"parts": [bridge, square, on_roof]}])
    assert len(got) == 2
    ways = [([(0, -9), (0, 9)], 4.0, solids.BRIDGE)]
    seg, _ = _build(monkeypatch, ways, things=got)
    deck, ground = seg[seg[:, 6] == 0], seg[seg[:, 6] == 1]
    assert np.allclose(deck[:, 5], 6.0) and np.allclose(ground[:, 5], 0.0)
    # its face stands 0.75 m into the walkway, along 1.9 m of it
    assert abs(_dist(deck, 3.0, 0.0) - 1.6) < 0.1 and _dist(deck, 4.6, 0.5) < 0.1
