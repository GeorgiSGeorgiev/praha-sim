"""Traffic assignment: BPR link times, igraph shortest paths from each origin zone, MSA averaging.

Zones are not in the road graph itself: each zone has an origin vertex (edges out to its connector
nodes) and a destination vertex (edges in from them), so no route passes through a zone.
"""

from __future__ import annotations

import multiprocessing as mp
import os
import warnings
from dataclasses import dataclass
from itertools import chain

import igraph as ig
import numpy as np

from . import constants as K


@dataclass
class Problem:
    n_nodes: int
    frm: np.ndarray  # (L,) node index of each (valid) link
    to: np.ndarray
    t0: np.ndarray  # (L,) free-flow minutes
    cap: np.ndarray  # (L,) veh/h
    conn_node: list[np.ndarray]  # per zone
    conn_min: list[np.ndarray]

    @property
    def n_links(self) -> int:
        return len(self.frm)

    @property
    def n_zones(self) -> int:
        return len(self.conn_node)


@dataclass
class Assignment:
    flow: np.ndarray  # (G, L) veh/h per demand group
    conn_flow: np.ndarray  # (G, C) veh/h on the connectors: origin ones first, then destination ones
    gap: float  # relative change of the total link flow at the last iteration
    unreachable: float  # veh/h of demand without a path


def bpr_time(t0: np.ndarray, flow: np.ndarray, cap: np.ndarray) -> np.ndarray:
    return t0 * (1.0 + K.BPR_ALPHA * (flow / cap) ** K.BPR_BETA)


def bpr_speed(v0_kmh: np.ndarray, flow: np.ndarray, cap: np.ndarray) -> np.ndarray:
    """Speed at `flow`: free-flow speed over the BPR delay factor, clamped to [3 km/h, v0]."""
    v = v0_kmh / (1.0 + K.BPR_ALPHA * (flow / cap) ** K.BPR_BETA)
    return np.clip(v, np.minimum(K.MIN_SPEED_KMH, v0_kmh), v0_kmh)


def build_graph(pr: Problem) -> tuple[ig.Graph, np.ndarray]:
    """igraph: links first, then origin connectors, then destination connectors. Returns the graph and
    the connector weights (minutes)."""
    z, nn = pr.n_zones, pr.n_nodes
    edges = list(zip(pr.frm.tolist(), pr.to.tolist(), strict=True))
    cw = []
    for i in range(z):
        for node, m in zip(pr.conn_node[i], pr.conn_min[i], strict=True):
            edges.append((nn + i, int(node)))
            cw.append(float(m))
    for i in range(z):
        for node, m in zip(pr.conn_node[i], pr.conn_min[i], strict=True):
            edges.append((int(node), nn + z + i))
            cw.append(float(m))
    g = ig.Graph(n=nn + 2 * z, edges=edges, directed=True)
    return g, np.array(cw)


def free_flow_matrix(pr: Problem, g: ig.Graph, cw: np.ndarray) -> np.ndarray:
    """Zone-to-zone free-flow minutes (unreachable pairs get 999)."""
    z, nn = pr.n_zones, pr.n_nodes
    w = np.concatenate([pr.t0, cw]).tolist()
    d = np.array(
        g.distances(source=list(range(nn, nn + z)), target=list(range(nn + z, nn + 2 * z)), weights=w)
    )
    return np.where(np.isfinite(d), d, 999.0)


CHUNK = 16  # origins per task: fixed, so the summation order (and the result) does not depend on workers
_W: dict = {}  # per-process state of the worker pool: graph and sizes


def _init(n_vertices: int, edges: list, nn: int, z: int, n_edges: int) -> None:
    _W.update(g=ig.Graph(n=n_vertices, edges=edges, directed=True), nn=nn, z=z, n_edges=n_edges)


def _aon_chunk(task: tuple) -> tuple[np.ndarray, float]:
    """All-or-nothing loads (G, n_edges) of the origins in `task` = (origins, od rows (G, k, Z), weights)."""
    origins, od, w = task
    g, nn, z, n_edges = _W["g"], _W["nn"], _W["z"], _W["n_edges"]
    ids_all, dem_all = [], [[] for _ in range(od.shape[0])]
    lost = 0.0
    tot = od.sum(axis=0)
    for r, i in enumerate(origins):
        d = np.flatnonzero(tot[r] > 0)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            paths = g.get_shortest_paths(nn + i, to=(nn + z + d).tolist(), weights=w, output="epath")
        lens = np.fromiter((len(p) for p in paths), dtype=np.int64, count=len(paths))
        ids_all.append(np.fromiter(chain.from_iterable(paths), dtype=np.int64, count=int(lens.sum())))
        lost += float(tot[r, d][lens == 0].sum())
        for gi in range(od.shape[0]):
            dem_all[gi].append(np.repeat(od[gi, r, d], lens))
    ids = np.concatenate(ids_all)
    out = np.stack([np.bincount(ids, weights=np.concatenate(dm), minlength=n_edges) for dm in dem_all])
    return out, lost


def msa(
    pr: Problem, od: np.ndarray, iterations: int = K.MSA_ITERATIONS, graph=None, workers: int | None = None
) -> Assignment:
    """MSA assignment of `od` (G, Z, Z) peak-hour veh/h; each group's flow is averaged with the same steps.
    Origins are processed in fixed chunks, in parallel when there are many (same result for any `workers`)."""
    g, cw = graph if graph is not None else build_graph(pr)
    n_groups, z, nn, nl = od.shape[0], pr.n_zones, pr.n_nodes, pr.n_links
    n_edges = nl + len(cw)
    total = od.sum(axis=0)
    flow = np.zeros((n_groups, n_edges))
    gap, unreachable = 1.0, 0.0
    origins = [i for i in range(z) if total[i].sum() > 0]
    chunks = [origins[j : j + CHUNK] for j in range(0, len(origins), CHUNK)]
    if workers is None:
        env = os.environ.get("PP_DEMAND_WORKERS")  # to time a smaller machine (CI has 2 cores)
        workers = int(env) if env else min(8, os.cpu_count() or 1)
        workers = workers if len(origins) >= 8 * CHUNK else 1
    init = (g.vcount(), g.get_edgelist(), nn, z, n_edges)
    pool = mp.get_context("spawn").Pool(workers, _init, init) if workers > 1 else None
    if pool is None:
        _init(*init)
    try:
        for k in range(1, iterations + 1):
            cur = flow[:, :nl].sum(axis=0)
            w = np.concatenate([bpr_time(pr.t0, cur, pr.cap), cw]).tolist()
            tasks = [(c, od[:, c, :], w) for c in chunks]
            res = pool.map(_aon_chunk, tasks) if pool else [_aon_chunk(t) for t in tasks]
            aon = np.zeros_like(flow)
            for a, _ in res:  # fixed order: deterministic sums
                aon += a
            unreachable = sum(lost for _, lost in res)
            new = flow + (aon - flow) / k
            gap = float(np.abs(new[:, :nl] - flow[:, :nl]).sum() / max(float(new[:, :nl].sum()), 1e-9))
            flow = new
    finally:
        if pool:
            pool.close()
            pool.join()
    return Assignment(flow[:, :nl], flow[:, nl:], gap, unreachable)
