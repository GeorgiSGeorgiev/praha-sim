"""Heavy-vehicle class of 11_demand_assignment (demand/heavy.py) on a small grid."""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import pytest
from shapely.geometry import Point

from prague_pipeline.demand import constants as K
from prague_pipeline.demand import heavy, model, zones
from prague_pipeline.demand.network import from_frames

N = 5  # N x N grid, 200 m apart


def _grid():
    pts = [(i * 200.0, j * 200.0) for j in range(N) for i in range(N)]
    nodes = gpd.GeoDataFrame(
        {"node_id": range(len(pts)), "signals": False}, geometry=[Point(p) for p in pts], crs=5514
    )
    rows = []
    for j in range(N):
        for i in range(N):
            k = j * N + i
            if i + 1 < N:
                rows.append((k, k + 1))
            if j + 1 < N:
                rows.append((k, k + N))
    edges = pd.DataFrame(
        {
            "edge_id": range(len(rows)),
            "u": [r[0] for r in rows],
            "v": [r[1] for r in rows],
            "name": "",
            "oneway": 0,
            "length_m": 200.0,
            "lanes_fwd": 1,
            "lanes_bwd": 1,
            "speed_mps": 13.9,
            "class_id": 3,
            "link": False,
            "tram": False,
        }
    )
    xy = np.array(pts)
    boundary = (xy[:, 0] == 0) | (xy[:, 1] == 0) | (xy[:, 0] == 800) | (xy[:, 1] == 800)
    net = from_frames(edges, nodes, boundary)
    b_xy = np.array([[400.0, 400.0], [300.0, 500.0], [500.0, 300.0]])
    z = zones.build(
        net,
        b_xy,
        np.array([200, 100, 0]),
        np.array([1, 1, 3]),
        np.array([4000.0, 2000.0, 9000.0]),
        np.zeros((0, 2)),
        np.zeros(0),
    )
    return net, model.prepare(net, z)


def test_entries_face_the_distribution_centre():
    net, prep = _grid()
    east = np.array([[50_000.0, 400.0]])
    w = heavy.entry_weights(prep, east)
    assert w.sum() == pytest.approx(1.0)
    x = net.node_xy[prep.zones.ext_node, 0]
    assert w[x == 800].sum() > w[x == 0].sum() * 2
    assert heavy.entry_weights(prep, np.zeros((0, 2))) == pytest.approx(
        prep.zones.ext_base / prep.zones.ext_base.sum()
    )


def test_heavy_trips_and_assignment():
    net, prep = _grid()
    final = model.run(prep, np.ones(len(K.GROUPS)), iterations=2)
    entry = heavy.entry_weights(prep, np.array([[50_000.0, 400.0]]))
    deliver, through = heavy.trip_matrices(prep, 1000.0, entry)
    assert deliver.sum() + through.sum() == pytest.approx(1000.0)
    assert np.allclose(deliver, deliver.T) and np.allclose(through, through.T)
    zi = prep.zones.n_int
    assert deliver[:zi, :zi].sum() == 0 and deliver[zi:, zi:].sum() == 0 and through[:zi].sum() == 0
    free = heavy.assign(prep, final, np.zeros_like(deliver), through, np.zeros(net.n_links))
    # bar the middle column of links: through lorries go round it
    mid = (np.abs(net.node_xy[net.link_from(), 0] - 400) < 1) & (
        np.abs(net.node_xy[net.link_to(), 0] - 400) < 1
    )
    barred = heavy.assign(prep, final, np.zeros_like(deliver), through, mid.astype(float))
    assert free[mid].sum() > 0 and barred[mid].sum() < free[mid].sum()
    assert barred.sum() >= free.sum() * 0.99  # no trip is lost


def test_heavy_factor_is_the_median_ratio():
    class Sec:
        edges = np.array([0])
        overlap = np.ones((1, 1), dtype=bool)
        edge_len = np.ones(1)

    daily = np.array([100.0, 100.0])  # one edge, 200 lorries both ways
    recs = [
        ({"id": f"r{i}", "street": "s", "slow_vehicles_per_day": y}, Sec())
        for i, y in enumerate([400, 800, 0])
    ]
    factor, rows = heavy.calibrate(daily, recs)
    assert factor == pytest.approx(np.sqrt(2 * 4)) and len(rows) == 2
