"""11_demand_assignment on tiny synthetic graphs: conservation, determinism, MSA convergence,
distribution marginals, section matching, calibration fit and the macro_flows encoding."""

from __future__ import annotations

import re
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pytest
from shapely.geometry import Point

from prague_pipeline.demand import constants as K
from prague_pipeline.demand.assign import Problem, Sections, Use, bpr_speed, build_graph, msa
from prague_pipeline.demand.distribute import distribute, furness, through_direction
from prague_pipeline.demand.matrix import estimate, section_flow
from prague_pipeline.demand.network import from_frames, norm_name
from prague_pipeline.demand.profile import hourly
from prague_pipeline.demand.sections import Matcher, group_values
from prague_pipeline.demand.tsk import CountNetwork, Row, pattern
from prague_pipeline.demand.zones import cordon
from prague_pipeline.pack import binfmt, sim_flows


def _two_routes() -> Problem:
    # node 0 -> 1 by link a (10 min, 1000 veh/h) or link b (12 min, 3000 veh/h); zones sit at the nodes
    return Problem(
        2,
        np.array([0, 0]),
        np.array([1, 1]),
        np.array([10.0, 12.0]),
        np.array([1000.0, 3000.0]),
        [np.array([0]), np.array([1])],
        [np.zeros(1), np.zeros(1)],
    )


def _equilibrium(demand: float) -> tuple[float, float]:
    lo, hi = 0.0, demand
    for _ in range(80):
        qa = (lo + hi) / 2
        ta = 10 * (1 + K.BPR_ALPHA * (qa / 1000) ** K.BPR_BETA)
        tb = 12 * (1 + K.BPR_ALPHA * ((demand - qa) / 3000) ** K.BPR_BETA)
        lo, hi = (qa, hi) if ta < tb else (lo, qa)
    return lo, demand - lo


def test_msa_converges_on_two_routes():
    od = np.zeros((1, 2, 2))
    od[0, 0, 1] = 4000.0
    a = msa(_two_routes(), od, iterations=200, workers=1)
    qa, qb = _equilibrium(4000.0)
    assert a.flow[0, 0] == pytest.approx(qa, rel=0.03)
    assert a.flow[0, 1] == pytest.approx(qb, rel=0.03)
    assert a.flow[0].sum() == pytest.approx(4000.0)
    assert a.unreachable == 0


def _ring() -> tuple[Problem, np.ndarray]:
    # 6 nodes in a ring, both directions, 3 zones; zone z connects to nodes z and z + 3
    n = 6
    frm = np.array([i for i in range(n)] + [(i + 1) % n for i in range(n)])
    to = np.array([(i + 1) % n for i in range(n)] + [i for i in range(n)])
    pr = Problem(
        n,
        frm,
        to,
        np.full(2 * n, 2.0),
        np.full(2 * n, 500.0),
        [np.array([z, z + 3]) for z in range(3)],
        [np.array([0.5, 1.0]) for _ in range(3)],
    )
    od = np.zeros((2, 3, 3))
    od[0, 0, 1], od[0, 1, 2], od[0, 2, 0] = 300.0, 200.0, 100.0
    od[1, 0, 2], od[1, 1, 0] = 150.0, 50.0
    return pr, od


def test_flow_conserved_at_every_node():
    pr, od = _ring()
    a = msa(pr, od, iterations=8, workers=1)
    z, nl = pr.n_zones, pr.n_links
    n_conn = sum(len(c) for c in pr.conn_node)
    net_in = np.zeros(pr.n_nodes)
    for g in range(od.shape[0]):
        f_link, f_conn = a.flow[g], a.conn_flow[g]
        inflow = np.bincount(pr.to, weights=f_link, minlength=pr.n_nodes)
        outflow = np.bincount(pr.frm, weights=f_link, minlength=pr.n_nodes)
        k = 0
        for i in range(z):  # origin connectors: zone -> node (a source at the node)
            for node in pr.conn_node[i]:
                inflow[node] += f_conn[k]
                k += 1
        assert k == n_conn
        for i in range(z):  # destination connectors: node -> zone (a sink)
            for node in pr.conn_node[i]:
                outflow[node] += f_conn[k]
                k += 1
        net_in += inflow - outflow
        assert np.allclose(inflow, outflow, atol=1e-8)
        assert f_conn[:n_conn].sum() == pytest.approx(od[g].sum())
        assert f_conn[n_conn:].sum() == pytest.approx(od[g].sum())
    assert nl == len(a.flow[0])
    assert np.abs(net_in).max() < 1e-8


def test_assignment_is_deterministic_for_any_worker_count():
    pr, od = _ring()
    a = msa(pr, od, iterations=5, workers=1)
    b = msa(pr, od, iterations=5, workers=1)
    c = msa(pr, od, iterations=5, workers=2)
    assert a.flow.tobytes() == b.flow.tobytes() == c.flow.tobytes()
    assert build_graph(pr)[0].ecount() == pr.n_links + 2 * sum(len(x) for x in pr.conn_node)


def test_furness_marginals():
    rng = np.random.default_rng(1)
    f = rng.random((6, 6)) + 0.1
    p, a = rng.random(6) * 100, rng.random(6) * 50
    t = furness(f, p, a, 200)
    assert np.allclose(t.sum(1), p, rtol=1e-6)
    assert np.allclose(t.sum(0), a * p.sum() / a.sum(), rtol=1e-6)


def test_distribute_keeps_entry_volumes_and_residents_trips():
    rng = np.random.default_rng(2)
    zi, ze = 5, 4
    t = rng.random((zi + ze, zi + ze)) * 20 + 1
    p_int, a_int = rng.random(zi) * 100 + 10, rng.random(zi) * 100 + 10
    ext = np.array([5000.0, 3000.0, 4000.0, 2000.0])  # far more than the residents' trips
    m, info = distribute(t, p_int, a_int, ext)
    assert np.allclose(m, m.T)
    assert np.allclose(m.sum(axis=1)[zi:], ext, rtol=1e-3)  # leave = enter = the count of the entry
    assert (
        m[zi:, :zi].sum() >= K.CORDON_TO_AREA * ext.sum()
    )  # people from outside, however few residents there are
    assert info["through_trips_per_day"] == pytest.approx(m[zi:, zi:].sum(), abs=0.1)
    assert (m >= 0).all() and np.isfinite(m).all()


def test_through_trips_prefer_opposite_entries():
    d = through_direction(np.array([[0.0, 100.0], [5.0, 100.0], [0.0, -100.0]]), np.zeros(2))
    assert d[0, 2] == pytest.approx(1.0) and d[0, 1] == K.THROUGH_MIN_DIRECTION


def test_hourly_profile_and_speed():
    assert K.HOURLY_SHARE.sum() == pytest.approx(1.0)
    assert K.PEAK_SHARE == pytest.approx(K.HOURLY_SHARE.max())
    flow, speed = hourly(np.array([0.0, 20000.0, 5.0]), np.array([1000.0, 1000.0, 0.0]), np.array([50.0] * 3))
    assert flow.shape == speed.shape == (24, 3) and flow.dtype == np.uint16 and speed.dtype == np.uint8
    assert (speed[:, 0] == 50).all() and (speed[:, 2] == 50).all()  # empty and invalid links: free flow
    assert 3 <= speed[:, 1].min() < 50 and speed[8, 1] <= speed[3, 1]
    assert bpr_speed(np.array([50.0]), np.array([1e9]), np.array([100.0]))[0] == K.MIN_SPEED_KMH


def test_profile_matches_the_web():
    ts = Path(__file__).resolve().parents[2] / "web/src/sim/traffic/demand.ts"
    if not ts.exists():
        pytest.skip("web sources not present")
    m = re.search(r"const HOURLY = \[(.*?)\];", ts.read_text(encoding="utf-8"), re.S)
    assert m
    assert [float(x) for x in re.findall(r"[\d.]+", m.group(1))] == K.HOURLY


def test_macro_flows_container_roundtrip():
    flow, speed = hourly(np.array([100.0, 0.0, 900.0, 40.0]), np.full(4, 600.0), np.full(4, 30.0))
    blob = sim_flows.encode(flow, speed)
    kind, s = binfmt.decode_container(blob)
    assert kind == binfmt.KIND_MACRO == 4
    assert s[0][0].tolist() == [1, 4, 24] and s[0][0].dtype == np.int32
    assert np.array_equal(s[1][0].reshape(24, 4), flow) and np.array_equal(s[1][1].reshape(24, 4), speed)
    assert blob == sim_flows.encode(flow, speed)  # deterministic bytes


def test_section_use_and_matrix_fit():
    # one trip 0 -> 1 on link 0 (section 0), 0 -> 2 on links 0 and 1 (sections 0 and 1)
    table = Sections.of(3, 4, np.array([0, 1, 1]), np.array([0, 1, 2]), np.array([1.0, 0.5, 1.0]))
    use = table.used(np.array([0, 0, 1, 3]), np.array([1, 2, 2, 2]))
    assert use.pair.tolist() == [1, 2, 2, 2] and use.sect.tolist() == [0, 0, 1, 2]
    assert use.part.tolist() == [1.0, 1.0, 0.5, 1.0]
    prior = np.array([[0.0, 100.0, 100.0], [0.0] * 3, [0.0] * 3])
    assert section_flow(prior, use, 3).tolist() == [200.0, 50.0, 100.0]
    trips, x = estimate(prior, use, np.array([300.0, 75.0, 7.0]), np.array([True, True, False]))
    got = section_flow(trips, use, 3)
    assert got[0] == pytest.approx(300.0, rel=0.05) and got[1] == pytest.approx(75.0, rel=0.05)
    assert x[2] == 0.0  # a section kept out of the fit has no say
    twice = Use.total([use, use], 3)
    assert np.allclose(twice.part, 2 * use.part)


def _street_net():
    # Wilsonova: two one-way carriageways between node 0 (Legerova) and node 2 (Anglicka) via node 1
    pts = {0: (0, 0), 1: (100, 0), 2: (200, 0), 3: (0, 50), 4: (200, 50)}
    nodes = gpd.GeoDataFrame(
        {"node_id": list(pts), "signals": False}, geometry=[Point(p) for p in pts.values()], crs=5514
    )
    rows = [  # u, v, name, oneway, length
        (0, 1, "Wilsonova", 1, 100.0),
        (1, 2, "Wilsonova", 1, 100.0),
        (2, 1, "Wilsonova", 1, 100.0),
        (1, 0, "Wilsonova", 1, 100.0),
        (3, 0, "Legerova", 0, 50.0),
        (4, 2, "Anglická", 0, 50.0),
    ]
    edges = pd.DataFrame(
        {
            "edge_id": range(len(rows)),
            "u": [r[0] for r in rows],
            "v": [r[1] for r in rows],
            "name": [r[2] for r in rows],
            "oneway": [r[3] for r in rows],
            "length_m": [r[4] for r in rows],
            "lanes_fwd": 2,
            "lanes_bwd": 2,
            "speed_mps": 13.9,
            "class_id": 2,
            "link": False,
        }
    )
    return from_frames(edges, nodes, np.zeros(len(nodes), dtype=bool))


def test_norm_name_ignores_case_and_diacritics():
    assert norm_name("Křižovnická") == norm_name("KRIZOVNICKA") == "krizovnicka"
    assert norm_name(None) == ""


def test_section_sums_both_carriageways():
    net = _street_net()
    rec = {"id": "t", "street": "wilsonova", "between": ["Legerova", "Anglická"], "length_m": 200}
    sec, note = Matcher(net).match(rec)
    assert sec is not None, note
    assert sorted(sec.edges.tolist()) == [0, 1, 2, 3]
    edge_daily = np.array([1000.0, 1000.0, 400.0, 400.0, 5.0, 5.0])
    total, by = group_values(sec, edge_daily[None, :])
    assert total == pytest.approx(1400.0) and by[0] == pytest.approx(1400.0)


def test_unmatched_records_say_why():
    net = _street_net()
    m = Matcher(net)
    assert m.match({"id": "a", "street": "Nowhere", "between": ["x", "y"], "length_m": 100})[0] is None
    sec, why = m.match({"id": "b", "street": "Wilsonova", "between": ["Muzeum", "Nic"], "length_m": 100})
    assert sec is None and "junction" in why
    sec, _ = m.match({"id": "c", "street": "Wilsonova", "between": ["Legerova", "Muzeum"], "length_m": 190})
    assert sec is not None  # one end named, the other found by the length


def test_section_value_is_the_length_weighted_mean():
    net = _street_net()
    sec, note = Matcher(net).match(
        {"id": "m", "street": "Wilsonova", "between": ["Legerova", "Anglická"], "length_m": 200}
    )
    assert sec is not None, note
    edge_daily = np.array([1000.0, 0.0, 0.0, 0.0, 5.0, 5.0])  # one carriageway loaded on its first half
    total, by = group_values(sec, edge_daily[None, :])
    assert total == pytest.approx(500.0) and by.sum() == pytest.approx(total)


def test_tram_streets_and_expressways():
    net = _street_net()
    net.node_signal = np.zeros(net.n_nodes, dtype=bool)
    express = net.capacity().copy()
    assert express[0] == 2 * K.EXPRESS_CAP  # a one-way carriageway, two lanes, no signals
    net.node_signal = ~net.node_signal
    plain = net.capacity().copy()
    assert plain[0] == 2 * K.CAP_PER_LANE[2]
    net.edge_tram = np.array([True] + [False] * (net.n_edges - 1))
    assert net.capacity()[0] == pytest.approx(plain[0] * K.TRAM_CAP_FACTOR) and net.capacity()[2] == plain[2]


def test_abbreviated_names():
    assert pattern("MALOSTRAN.N.").match("malostranske namesti")
    assert pattern("28.ŘÍJNA").match("28. rijna") and pattern("NÁB.E.BENEŠE").match("nabrezi edvarda benese")
    assert not pattern("ŽITNÁ").match("zitna brana")


def test_count_network_places_junctions_sections_and_entries():
    net = _street_net()
    rows = [
        Row(1, 2, "WILSON.", "LEGEROVA", "ANGLICKÁ", 200.0, 40000.0, 900.0),
        Row(1, 3, "LEGEROVA", "WILSON.", "ELSEWHERE", 60.0, 12000.0, 100.0),  # its other end lies outside
    ]
    c = CountNetwork(net, rows)
    assert {k: v.tolist() for k, v in c.junction.items()} == {1: [0], 2: [2]}
    ok, bad = c.match()
    assert not bad and [r.id for r, _ in ok] == ["tsk25-1-2"]
    assert sorted(ok[0][1].edges.tolist()) == [0, 1, 2, 3]
    assert c.counted_edges(ok).tolist() == [True, True, True, True, True, False]
    net.node_boundary = np.array([False, False, False, True, True])
    g = cordon(net, c)
    assert [n.tolist() for n in g.nodes] == [[3], [4]]
    assert g.counted.tolist() == [True, False] and g.base[0] == 6000.0  # half of it enters


def test_counted_side_street_ranks_as_a_city_street():
    net = _street_net()
    net.edge_cls = np.where(np.arange(net.n_edges) == 4, 7, net.edge_cls)
    slow = net.free_flow_min()[8]
    net.edge_counted = np.arange(net.n_edges) == 4
    assert net.free_flow_min()[8] < slow and net.link_rank()[8] == K.COUNTED_CLASS
