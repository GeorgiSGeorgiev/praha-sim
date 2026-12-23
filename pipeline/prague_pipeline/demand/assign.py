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
class Use:
    """Sparse table of how much of a count section one trip of an origin-destination pair drives."""

    pair: np.ndarray  # origin * Z + destination
    sect: np.ndarray
    part: np.ndarray

    @staticmethod
    def total(tables: list[Use], n_sect: int) -> Use:
        """The sum of the tables."""
        key = np.concatenate([t.pair * n_sect + t.sect for t in tables])
        uniq, inv = np.unique(key, return_inverse=True)
        part = np.bincount(inv, weights=np.concatenate([t.part for t in tables]), minlength=len(uniq))
        return Use(uniq // n_sect, uniq % n_sect, part)


@dataclass
class Sections:
    """The count sections by graph edge (compressed rows): edge e has entries ptr[e] to ptr[e + 1]."""

    n: int
    ptr: np.ndarray
    sect: np.ndarray
    part: np.ndarray

    @staticmethod
    def of(n: int, n_edges: int, edge: np.ndarray, sect: np.ndarray, part: np.ndarray) -> Sections:
        o = np.argsort(edge, kind="stable")
        ptr = np.concatenate([[0], np.cumsum(np.bincount(edge, minlength=n_edges))])
        return Sections(n, ptr, sect[o], part[o])

    def used(self, ids: np.ndarray, pair: np.ndarray) -> Use:
        """By paths whose edges are `ids`, each edge driven by the trip `pair`."""
        k = self.ptr[ids + 1] - self.ptr[ids]
        hit = np.flatnonzero(k)
        k, first = k[hit], self.ptr[ids[hit]]
        at = np.repeat(first - np.concatenate([[0], np.cumsum(k)[:-1]]), k) + np.arange(int(k.sum()))
        return Use.total([Use(np.repeat(pair[hit], k), self.sect[at], self.part[at])], self.n)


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
    use: Use | None = None  # which count sections each pair's trips drive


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


def _init(n_vertices: int, edges: list, nn: int, z: int, n_edges: int, sect=None, lead: bool = False) -> None:
    g = ig.Graph(n=n_vertices, edges=edges, directed=True)
    _W.update(g=g, nn=nn, z=z, n_edges=n_edges, sect=sect, lead=lead)


def _aon_chunk(task: tuple) -> tuple[np.ndarray, float, Use | None]:
    """All-or-nothing loads (G, n_edges) of the origins in `task` = (origins, od rows (G, k, Z), link and
    connector weights, noise seed), with each driver group's own idea of the link times (K.PERCEPTION_CV)."""
    origins, od, w, seed = task
    g, nn, z, n_edges = _W["g"], _W["nn"], _W["z"], _W["n_edges"]
    if seed is not None and K.PERCEPTION_CV > 0:
        rng = np.random.default_rng(seed)
        w = w * rng.lognormal(-(K.PERCEPTION_CV**2) / 2, K.PERCEPTION_CV, len(w))
    w = w.tolist()
    ids_all, pair_all, dem_all = [], [], [[] for _ in range(od.shape[0])]
    lost = 0.0
    tot = od.sum(axis=0)
    for r, i in enumerate(origins):
        d = np.flatnonzero(tot[r] > 0)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            paths = g.get_shortest_paths(nn + i, to=(nn + z + d).tolist(), weights=w, output="epath")
        lens = np.fromiter((len(p) for p in paths), dtype=np.int64, count=len(paths))
        ids_all.append(np.fromiter(chain.from_iterable(paths), dtype=np.int64, count=int(lens.sum())))
        pair_all.append(np.repeat(i * z + d, lens))
        lost += float((od[0] if _W["lead"] else tot)[r, d][lens == 0].sum())
        for gi in range(od.shape[0]):
            dem_all[gi].append(np.repeat(od[gi, r, d], lens))
    ids = np.concatenate(ids_all)
    out = np.stack([np.bincount(ids, weights=np.concatenate(dm), minlength=n_edges) for dm in dem_all])
    sect = _W["sect"]
    use = None if sect is None else sect.used(ids, np.concatenate(pair_all))
    return out, lost, use


def msa(
    pr: Problem,
    od: np.ndarray,
    iterations: int = K.MSA_ITERATIONS,
    graph=None,
    workers: int | None = None,
    sections: Sections | None = None,
    perceive: bool = False,
    lead: bool = False,
) -> Assignment:
    """MSA assignment of `od` (G, Z, Z) peak-hour veh/h; each group's flow is averaged with the same steps.
    `sections`: also returns which of them each pair's trips drive, averaged over the iterations.
    `perceive`: every chunk of origins sees link times with its own noise in each iteration, so parallel
    streets share the traffic instead of the fastest one taking all of it.
    `lead`: the first group alone sets the link times and is not part of the demand (model.run).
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
    init = (g.vcount(), g.get_edgelist(), nn, z, n_edges, sections, lead)
    use = []
    pool = mp.get_context("spawn").Pool(workers, _init, init) if workers > 1 else None
    if pool is None:
        _init(*init)
    try:
        for k in range(1, iterations + 1):
            cur = flow[: 1 if lead else None, :nl].sum(axis=0)
            w = np.concatenate([bpr_time(pr.t0, cur, pr.cap), cw])
            tasks = [(c, od[:, c, :], w, 1000 * k + i if perceive else None) for i, c in enumerate(chunks)]
            res = pool.map(_aon_chunk, tasks) if pool else [_aon_chunk(t) for t in tasks]
            aon = np.zeros_like(flow)
            for a, _, _ in res:  # fixed order: deterministic sums
                aon += a
            unreachable = sum(lost for _, lost, _ in res)
            new = flow + (aon - flow) / k
            gap = float(np.abs(new[:, :nl] - flow[:, :nl]).sum() / max(float(new[:, :nl].sum()), 1e-9))
            flow = new
            if sections is not None:
                use = [Use.total([*use, *(u for _, _, u in res)], sections.n)]
    finally:
        if pool:
            pool.close()
            pool.join()
    mean = Use(use[0].pair, use[0].sect, use[0].part / iterations) if use else None
    return Assignment(flow[:, :nl], flow[:, nl:], gap, unreachable, mean)
