"""Traffic zones: a 250 m grid of internal zones (population, jobs, visitors) and one external
(cordon) zone per network boundary node, each linked to the graph by connectors."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from . import constants as K
from .network import Net


@dataclass
class Zones:
    xy: np.ndarray  # (Zi, 2) demand-weighted centroids, EPSG:5514
    pop: np.ndarray  # (Zi,) residents
    jobs: np.ndarray  # (Zi,) estimated jobs
    attr: np.ndarray  # (Zi,) raw one-way attractions per day (jobs + visitors), not yet balanced
    ext_node: np.ndarray  # (Ze,) node index of each cordon zone
    ext_base: np.ndarray  # (Ze,) estimated daily vehicles entering there (before calibration)
    ext_group: np.ndarray  # (Ze,) cordon group 1..8: kind (major = class <= 3, minor) x side (constants)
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


def cordon(net: Net) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Boundary nodes, the daily vehicles entering each (lane capacity x class factor, averaged over the
    node's out- and in-links) and its calibration group."""
    cap = net.capacity() * np.array([0] + [K.CORDON_DAILY_PER_CAP[c] for c in range(1, 10)])[net.link_cls()]
    frm, to = net.link_from(), net.link_to()
    out = np.bincount(frm, weights=cap, minlength=net.n_nodes)
    inn = np.bincount(to, weights=cap, minlength=net.n_nodes)
    best = np.full(net.n_nodes, 99)
    np.minimum.at(best, net.edge_u, net.edge_cls)
    np.minimum.at(best, net.edge_v, net.edge_cls)
    nodes = np.flatnonzero(net.node_boundary & (out + inn > 0))
    kind = np.where(best[nodes] <= K.CORDON_MAJOR_MAX_CLASS, 0, 1)
    return nodes, 0.5 * (out[nodes] + inn[nodes]), 1 + kind * len(K.SIDES) + side_of(net, nodes)


def side_of(net: Net, nodes: np.ndarray) -> np.ndarray:
    """0 north, 1 east, 2 south, 3 west: the quarter (by angle from the centre of the network's bounding
    box, EPSG:5514 x east / y north) a boundary node lies in."""
    lo, hi = net.node_xy.min(axis=0), net.node_xy.max(axis=0)
    d = net.node_xy[nodes] - (lo + hi) / 2
    ang = np.degrees(np.arctan2(d[:, 1] / max(hi[1] - lo[1], 1.0), d[:, 0] / max(hi[0] - lo[0], 1.0)))
    return np.select(
        [(ang >= 45) & (ang < 135), (ang >= -45) & (ang < 45), (ang >= -135) & (ang < -45)], [0, 1, 2], 3
    )


def build(
    net: Net,
    b_xy: np.ndarray,
    b_pop: np.ndarray,
    b_use: np.ndarray,
    b_floor_m2: np.ndarray,
    p_xy: np.ndarray,
    p_visitors: np.ndarray,
) -> Zones:
    """Zones from buildings (xy, residents, use class, floor area) and places (xy, visitors per day)."""
    jobs = building_jobs(b_use, b_floor_m2)
    xy = np.vstack([b_xy, p_xy])
    pop = np.concatenate([b_pop.astype(float), np.zeros(len(p_xy))])
    jb = np.concatenate([jobs, np.zeros(len(p_xy))])
    vis = np.concatenate([np.zeros(len(b_xy)), p_visitors])
    cxy, zpop, zjobs, zattr = internal_zones(xy, pop, jb, vis)
    en, base, group = cordon(net)
    cn, cm = connectors(cxy, net)
    cn += [np.array([n]) for n in en]
    cm += [np.zeros(1) for _ in en]
    return Zones(cxy, zpop, zjobs, zattr, en, base, group, cn, cm)
