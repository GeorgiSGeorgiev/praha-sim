"""The model's parts put together: zones + network -> prior trip table -> assigned link flows."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from . import constants as K
from .assign import Assignment, Problem, Sections, build_graph, free_flow_matrix, msa
from .distribute import distribute, through_direction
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
    group_of_zone: np.ndarray  # (Z,) 0 internal, else the cordon group (constants.GROUPS)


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


def trip_matrix(prep: Prepared) -> tuple[np.ndarray, dict]:
    """The prior: daily trips (Z, Z) before any fit to counts."""
    z, xy = prep.zones, prep.net.node_xy
    way = through_direction(xy[z.ext_node], (xy.min(axis=0) + xy.max(axis=0)) / 2) if z.n_ext else None
    return distribute(prep.t_min, z.pop * K.CAR_TRIPS_PER_RESIDENT, z.attr, z.ext_base, way)


def group_od(prep: Prepared, daily: np.ndarray) -> np.ndarray:
    """(G, Z, Z) peak-hour OD: a trip belongs to the cordon group of its cordon end, else internal;
    cordon to cordon trips are the through group."""
    g = prep.group_of_zone
    gi = np.where(g[:, None] > 0, g[:, None], g[None, :])
    gi = np.where((g[:, None] > 0) & (g[None, :] > 0), K.THROUGH, gi)
    return np.stack([np.where(gi == k, daily, 0.0) * K.PEAK_SHARE for k in range(len(K.GROUPS))])


def assign_total(prep: Prepared, daily: np.ndarray, sections: Sections) -> Assignment:
    """The whole trip table as one group, with the count sections every pair drives."""
    od = daily[None] * K.PEAK_SHARE
    return msa(prep.problem, od, graph=prep.graph, sections=sections, perceive=True)


def run(
    prep: Prepared,
    daily: np.ndarray,
    routes_of: np.ndarray | None = None,
    iterations: int = K.MSA_ITERATIONS,
    info: dict | None = None,
) -> Run:
    """Link flows of the trip table by demand group. `routes_of`: another trip table whose traffic sets
    the link times, so that `daily` drives on its routes (else on those of its own traffic)."""
    lead = daily if routes_of is None else routes_of
    od = np.concatenate([lead[None] * K.PEAK_SHARE, group_od(prep, daily)])
    a = msa(prep.problem, od, iterations, prep.graph, perceive=True, lead=True)
    peak = np.zeros((len(K.GROUPS), prep.net.n_links))
    peak[:, prep.link_ids] = a.flow[1:]
    info = (info or {}) | {
        "trips_per_day": round(float(daily.sum()), 1),
        "msa_gap": round(a.gap, 5),
        "unreachable_veh_h": round(a.unreachable, 2),
    }
    return Run(peak, a.gap, a.unreachable, info, a.conn_flow[1:])
