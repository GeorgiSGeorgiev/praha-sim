"""One model run: zones + network + group factors -> trip matrix -> assigned link flows."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from . import constants as K
from .assign import Problem, build_graph, free_flow_matrix, msa
from .distribute import distribute
from .network import Net
from .zones import Zones


@dataclass
class Prepared:
    net: Net
    zones: Zones
    problem: Problem
    link_ids: np.ndarray  # compact link -> index in the 2E link order
    graph: tuple
    t_min: np.ndarray  # zone-to-zone free-flow minutes
    group_of_zone: np.ndarray  # (Z,) 0 internal, 1 cordon major, 2 cordon minor


@dataclass
class Run:
    peak: np.ndarray  # (G, 2E) peak-hour veh/h by demand group (0 on invalid links)
    gap: float
    unreachable: float
    info: dict
    conn_flow: np.ndarray  # (G, C)

    @property
    def daily(self) -> np.ndarray:
        """(G, 2E) daily veh/day: peak-hour flow / peak share."""
        return self.peak / K.PEAK_SHARE


def prepare(net: Net, zones: Zones) -> Prepared:
    ids = np.flatnonzero(net.valid)
    pr = Problem(
        net.n_nodes,
        net.link_from()[ids],
        net.link_to()[ids],
        net.free_flow_min()[ids],
        net.capacity()[ids],
        zones.conn_node,
        zones.conn_min,
    )
    graph = build_graph(pr)
    t = free_flow_matrix(pr, *graph)
    zg = np.concatenate([np.zeros(zones.n_int, dtype=int), zones.ext_group])
    return Prepared(net, zones, pr, ids, graph, t, zg)


def trip_matrix(prep: Prepared, factors: np.ndarray) -> tuple[np.ndarray, dict]:
    """Daily trips (Z, Z) for group factors (internal, cordon major, cordon minor)."""
    z = prep.zones
    ext = z.ext_base * factors[prep.group_of_zone[z.n_int :]]
    daily, info = distribute(prep.t_min, z.pop * K.CAR_TRIPS_PER_RESIDENT * factors[0], z.attr, ext)
    both = (prep.group_of_zone[:, None] > 0) & (prep.group_of_zone[None, :] > 0)
    return np.where(both, daily * factors[3], daily), info  # factor 3 scales the through trips


def group_od(prep: Prepared, daily: np.ndarray) -> np.ndarray:
    """(4, Z, Z) peak-hour OD: a trip belongs to the cordon group of its cordon end, else internal;
    cordon to cordon trips are the through group."""
    g = prep.group_of_zone
    gi = np.where(g[:, None] > 0, g[:, None], g[None, :])
    gi = np.where((g[:, None] > 0) & (g[None, :] > 0), 3, gi)
    return np.stack([np.where(gi == k, daily, 0.0) * K.PEAK_SHARE for k in range(len(K.GROUPS))])


def run(prep: Prepared, factors: np.ndarray, iterations: int = K.MSA_ITERATIONS) -> Run:
    daily, info = trip_matrix(prep, np.asarray(factors, dtype=float))
    a = msa(prep.problem, group_od(prep, daily), iterations, prep.graph)
    peak = np.zeros((a.flow.shape[0], prep.net.n_links))
    peak[:, prep.link_ids] = a.flow
    info = info | {"msa_gap": round(a.gap, 5), "unreachable_veh_h": round(a.unreachable, 2)}
    return Run(peak, a.gap, a.unreachable, info, a.conn_flow)
