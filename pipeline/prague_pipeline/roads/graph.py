"""OSM ways -> directed road graph.

GDAL's OSM driver gives way geometries without node ids, so topology comes from exact shared
coordinates: OSM stores 1e-7 degree integers, so two ways meet at a node iff they share a vertex.
Steps: split ways at nodes (shared vertices, way ends, forced nodes such as signals), merge chains
through degree-2 nodes whose two edges have equal attributes, keep the largest strongly connected
component.
"""

from __future__ import annotations

from dataclasses import dataclass

import igraph as ig
import numpy as np
import pandas as pd
import shapely

from ..crs import wgs84_to_5514


def coord_keys(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """int64 key of a WGS84 vertex at OSM precision (1e-7 degrees)."""
    return (np.round(lon * 1e7).astype(np.int64) << 32) | (np.round(lat * 1e7).astype(np.int64) & 0xFFFFFFFF)


def key_lonlat(keys: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    k = np.asarray(keys, dtype=np.int64)
    return (k >> 32) / 1e7, (k & 0xFFFFFFFF) / 1e7


@dataclass
class Segments:
    way: np.ndarray  # input row of each segment
    u: np.ndarray  # node key at the start
    v: np.ndarray  # node key at the end
    start: np.ndarray  # first coordinate index (into xy)
    stop: np.ndarray  # last coordinate index (inclusive)
    xy: np.ndarray  # all vertices in EPSG:5514


def split(geoms_wgs84: np.ndarray, forced: np.ndarray | None = None) -> Segments:
    """Split lines at shared vertices, line ends and `forced` node keys."""
    lonlat, wi = shapely.get_coordinates(geoms_wgs84, return_index=True)
    keys = coord_keys(lonlat[:, 0], lonlat[:, 1])
    _, inv, cnt = np.unique(keys, return_inverse=True, return_counts=True)
    first = np.r_[True, wi[1:] != wi[:-1]]
    last = np.r_[wi[1:] != wi[:-1], True]
    is_node = (cnt[inv] >= 2) | first | last
    if forced is not None and len(forced):
        is_node |= np.isin(keys, forced)
    pos = np.flatnonzero(is_node)
    a, b = pos[:-1], pos[1:]
    same = wi[a] == wi[b]
    a, b = a[same], b[same]
    keep = ~((b == a + 1) & (keys[a] == keys[b]))  # drop repeated vertices; loops (u == v) stay
    a, b = a[keep], b[keep]
    t = wgs84_to_5514()
    e, n = t.transform(lonlat[:, 0], lonlat[:, 1])
    return Segments(wi[a], keys[a], keys[b], a, b, np.column_stack([e, n]))


def merge_degree2(seg: Segments, attr_key: np.ndarray, oneway: np.ndarray, keep_nodes: np.ndarray):
    """Chains of segments through mergeable degree-2 nodes -> list of (segment ids, reversed flags).

    A node is mergeable if exactly two segment ends meet there, both segments have the same attribute
    key, it is not in `keep_nodes` and, for one-way segments, one enters and the other leaves it.
    `attr_key`/`oneway` are per segment (oneway 1 = forward only, 0 = both directions)."""
    n_seg = len(seg.u)
    ends = pd.DataFrame({"node": np.r_[seg.u, seg.v], "seg": np.r_[np.arange(n_seg), np.arange(n_seg)],
                         "is_end": np.r_[np.zeros(n_seg, bool), np.ones(n_seg, bool)]})  # fmt: skip
    deg = ends.groupby("node").size()
    cand = ends[ends["node"].map(deg) == 2].sort_values(["node", "seg", "is_end"])
    mergeable: dict[int, tuple[int, int]] = {}
    keep = set(np.asarray(keep_nodes, dtype=np.int64).tolist())
    for node, grp in cand.groupby("node"):
        s1, s2 = grp["seg"].to_numpy()
        if s1 == s2 or node in keep or attr_key[s1] != attr_key[s2]:
            continue
        if oneway[s1] and (grp["is_end"].to_numpy().sum() != 1):  # head-to-head or tail-to-tail
            continue
        mergeable[int(node)] = (int(s1), int(s2))
    seen = np.zeros(n_seg, bool)
    chains: list[tuple[list[int], list[bool]]] = []

    def walk(s: int, from_node: int) -> tuple[list[int], list[bool]]:
        segs, rev = [], []
        node = from_node
        while True:
            seen[s] = True
            r = int(seg.u[s]) != node
            segs.append(s)
            rev.append(r)
            node = int(seg.u[s]) if r else int(seg.v[s])
            if node not in mergeable:
                return segs, rev
            a, b = mergeable[node]
            s = b if a == s else a
            if seen[s]:
                return segs, rev

    order = np.lexsort((np.arange(n_seg), seg.u))
    for s in order:  # chains starting at a non-mergeable node
        if seen[s]:
            continue
        for start in (int(seg.u[s]), int(seg.v[s])):
            if start not in mergeable and (start == int(seg.u[s]) or not oneway[s]):
                chains.append(walk(int(s), start))
                break
    for s in order:  # leftovers are closed loops of mergeable nodes: cut at the segment start
        if not seen[s]:
            chains.append(walk(int(s), int(seg.u[s])))
    return chains


def chain_coords(seg: Segments, segs: list[int], rev: list[bool]) -> np.ndarray:
    parts = []
    for i, (s, r) in enumerate(zip(segs, rev, strict=True)):
        c = seg.xy[seg.start[s] : seg.stop[s] + 1]
        c = c[::-1] if r else c
        parts.append(c if i == 0 else c[1:])
    return np.vstack(parts)


def strong_component(
    u: np.ndarray, v: np.ndarray, oneway: np.ndarray, outside: np.ndarray | None = None
) -> tuple[np.ndarray, int]:
    """Mask of edges inside the largest strongly connected component, and the component count.

    `outside` (node keys) are the nodes where the graph was cut off: they count as one node, for the
    roads beyond the cut join them. Without it the carriageways of a dual carriageway leaving the area
    are one-way dead ends, and the pruning takes them back to their last junction with a two-way street."""
    nodes, inv = np.unique(np.r_[u, v], return_inverse=True)
    if outside is not None and len(outside):
        out = np.isin(nodes, outside)
        inv = np.where(out[inv], int(np.argmax(out)), inv) if out.any() else inv
    iu, iv = inv[: len(u)], inv[len(u) :]
    two = oneway == 0
    arcs = np.column_stack([np.r_[iu, iv[two]], np.r_[iv, iu[two]]])
    g = ig.Graph(n=len(nodes), edges=arcs.tolist(), directed=True)
    comps = g.connected_components(mode="strong")
    member = np.asarray(comps.membership)
    sizes = np.bincount(member)
    big = int(np.argmax(sizes))
    return (member[iu] == big) & (member[iv] == big), len(sizes)
