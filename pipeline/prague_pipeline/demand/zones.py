"""Traffic zones: a 250 m grid of internal zones (population, jobs, visitors) and one external
(cordon) zone per road leaving the area, each linked to the graph by connectors."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from . import constants as K
from .network import Net
from .tsk import CountNetwork


@dataclass
class Zones:
    xy: np.ndarray  # (Zi, 2) demand-weighted centroids, EPSG:5514
    pop: np.ndarray  # (Zi,) residents
    jobs: np.ndarray  # (Zi,) estimated jobs
    attr: np.ndarray  # (Zi,) raw one-way attractions per day (jobs + visitors), not yet balanced
    ext_node: np.ndarray  # (Ze,) a node of each cordon zone (gate)
    ext_base: np.ndarray  # (Ze,) daily vehicles entering there
    ext_group: np.ndarray  # (Ze,) K.MAJOR or K.MINOR
    ext_counted: np.ndarray  # (Ze,) bool: ext_base is a TSK count, else an estimate
    conn_node: list[np.ndarray]  # per zone (internal first, then cordon): connector node indices
    conn_min: list[np.ndarray]  # per zone: connector cost in minutes

    @property
    def n_int(self) -> int:
        return len(self.pop)

    @property
    def n_ext(self) -> int:
        return len(self.ext_node)

    @property
    def n(self) -> int:
        return self.n_int + self.n_ext


def building_jobs(use_class: np.ndarray, floor_m2: np.ndarray) -> np.ndarray:
    """Estimated jobs per building from floor area by use class (constants.M2_PER_JOB)."""
    jobs = np.zeros(len(use_class))
    for c in np.unique(use_class):
        sel = use_class == c
        if c == 1:
            jobs[sel] = floor_m2[sel] * K.RESIDENTIAL_JOB_SHARE / K.RESIDENTIAL_M2_PER_JOB
        elif c == 6:
            jobs[sel] = floor_m2[sel] * K.MIXED_NONRESIDENTIAL_SHARE / K.M2_PER_JOB[6]
        else:
            jobs[sel] = floor_m2[sel] / K.M2_PER_JOB.get(int(c), K.M2_PER_JOB[0])
    return jobs


def floor_area(floor_area_ruian: np.ndarray, footprint: np.ndarray, floors: np.ndarray) -> np.ndarray:
    fa = np.nan_to_num(floor_area_ruian, nan=0.0)
    est = (
        np.nan_to_num(footprint, nan=0.0)
        * np.maximum(1.0, np.nan_to_num(floors, nan=1.0))
        * K.NET_FLOOR_FACTOR
    )
    return np.where(fa > 0, fa, est)


def internal_zones(
    xy: np.ndarray, pop: np.ndarray, jobs: np.ndarray, visitors: np.ndarray, cell: float = K.ZONE_CELL_M
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Group points (buildings, places) into grid cells; returns xy, pop, jobs, attr per non-empty zone.
    Zone order is by cell key, so it is deterministic."""
    attr_pt = jobs * K.CAR_TRIPS_PER_JOB + visitors
    w = pop + attr_pt
    keep = w > 0
    xy, pop, jobs, attr_pt, w = xy[keep], pop[keep], jobs[keep], attr_pt[keep], w[keep]
    ij = np.floor(xy / cell).astype(np.int64)
    key = ij[:, 0] * 1_000_003 + ij[:, 1]
    uniq, inv = np.unique(key, return_inverse=True)
    m = len(uniq)

    def tot(v: np.ndarray) -> np.ndarray:
        return np.bincount(inv, weights=v, minlength=m)

    sw = tot(w)
    cxy = np.column_stack([tot(xy[:, 0] * w) / sw, tot(xy[:, 1] * w) / sw])
    return cxy, tot(pop), tot(jobs), tot(attr_pt)


def connectors(
    zone_xy: np.ndarray, net: Net, k: int = K.ZONE_CONNECTORS
) -> tuple[list[np.ndarray], list[np.ndarray]]:
    """The k nearest nodes on edges of class <= CONNECTOR_MAX_CLASS; cost = distance at CONNECTOR_KMH."""
    ok = np.zeros(net.n_nodes, dtype=bool)
    sel = net.edge_cls <= K.CONNECTOR_MAX_CLASS
    ok[net.edge_u[sel]] = True
    ok[net.edge_v[sel]] = True
    cand = np.flatnonzero(ok)
    nodes, mins = [], []
    for z in zone_xy:
        d = np.hypot(*(net.node_xy[cand] - z).T)
        near = np.argsort(d, kind="stable")[:k]
        nodes.append(cand[near])
        mins.append(d[near] / (K.CONNECTOR_KMH / 3.6) / 60.0)
    return nodes, mins


@dataclass
class Gates:
    """Where roads leave the area: one gate per street, both carriageways together."""

    nodes: list[np.ndarray]  # per gate: its boundary nodes
    base: np.ndarray  # daily vehicles entering (and leaving) there
    group: np.ndarray  # calibration group (constants.GROUPS): major = class <= 3, else minor
    counted: np.ndarray  # bool: from a TSK count, else estimated from the lane capacity


def gate_nodes(net: Net) -> list[np.ndarray]:
    """Boundary nodes grouped into gates: the nodes of one street within GATE_M of each other."""
    cut = np.flatnonzero(net.node_boundary)
    at = np.zeros(net.n_nodes, dtype=bool)
    at[cut] = True
    names = [set() for _ in range(net.n_nodes)]
    best = np.full(net.n_nodes, 99)
    for e in np.flatnonzero(at[net.edge_u] | at[net.edge_v]):  # the street a node ends is its best one
        for n in (int(net.edge_u[e]), int(net.edge_v[e])):
            if net.edge_cls[e] < best[n]:
                best[n], names[n] = net.edge_cls[e], set()
            if net.edge_cls[e] == best[n]:
                names[n].add(net.edge_name[e])
    parent = {int(n): int(n) for n in cut}

    def find(n: int) -> int:
        while parent[n] != n:
            n = parent[n]
        return n

    for i, a in enumerate(cut.tolist()):
        away = np.hypot(*(net.node_xy[cut[i + 1 :]] - net.node_xy[a]).T)
        for b, d in zip(cut[i + 1 :].tolist(), away.tolist(), strict=True):
            both = names[a] & names[b]
            if d <= K.GATE_M and (both - {""} or (both and d <= K.GATE_UNNAMED_M)):
                parent[find(b)] = find(a)
    out: dict[int, list[int]] = {}
    for n in cut.tolist():
        out.setdefault(find(n), []).append(n)
    return [np.array(v, dtype=np.int64) for v in out.values()]


def cordon(net: Net, counts: CountNetwork | None = None) -> Gates:
    """The gates and the daily vehicles entering at each: half the TSK two-way count of the street that
    leaves there, else lane capacity x class factor (averaged over the out- and in-links)."""
    per_cap = np.array([0] + [K.CORDON_DAILY_PER_CAP[c] for c in range(1, 10)])[net.link_cls()]
    cap = net.capacity() * per_cap
    out = np.bincount(net.link_from(), weights=cap, minlength=net.n_nodes)
    inn = np.bincount(net.link_to(), weights=cap, minlength=net.n_nodes)
    best = np.full(net.n_nodes, 99)
    np.minimum.at(best, net.edge_u, net.edge_cls)
    np.minimum.at(best, net.edge_v, net.edge_cls)
    # a one-way street that leaves the area alone is no entry: its trips would have no way back
    nodes = [n for n in gate_nodes(net) if out[n].sum() > 0 and inn[n].sum() > 0]
    base = np.array([0.5 * (out[n] + inn[n]).sum() for n in nodes])
    counted = np.zeros(len(nodes), dtype=bool)
    if counts is not None:
        for i, n in enumerate(nodes):
            v = counts.gate_volume(n)
            if v:
                base[i], counted[i] = v / 2.0, True
    major = np.array([best[n].min() <= K.CORDON_MAJOR_MAX_CLASS for n in nodes])
    return Gates(nodes, base, np.where(major, K.MAJOR, K.MINOR), counted)


def build(
    net: Net,
    b_xy: np.ndarray,
    b_pop: np.ndarray,
    b_use: np.ndarray,
    b_floor_m2: np.ndarray,
    p_xy: np.ndarray,
    p_visitors: np.ndarray,
    counts: CountNetwork | None = None,
) -> Zones:
    """Zones from buildings (xy, residents, use class, floor area) and places (xy, visitors per day)."""
    jobs = building_jobs(b_use, b_floor_m2)
    xy = np.vstack([b_xy, p_xy])
    pop = np.concatenate([b_pop.astype(float), np.zeros(len(p_xy))])
    jb = np.concatenate([jobs, np.zeros(len(p_xy))])
    vis = np.concatenate([np.zeros(len(b_xy)), p_visitors])
    cxy, zpop, zjobs, zattr = internal_zones(xy, pop, jb, vis)
    g = cordon(net, counts)
    cn, cm = connectors(cxy, net)
    cn += g.nodes
    cm += [np.zeros(len(n)) for n in g.nodes]
    first = np.array([n[0] for n in g.nodes], dtype=np.int64)
    return Zones(cxy, zpop, zjobs, zattr, first, g.base, g.group, g.counted, cn, cm)
