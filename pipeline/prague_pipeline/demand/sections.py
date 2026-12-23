"""Match a TSK count section (street between two cross streets) to 06 edges, and read the model's
two-way daily flow on it.

A section is the set of edges named `street` on or near the shortest street-only path between its two
junctions. Parallel carriageways are separate (one-way) edges, so the cross-section at an edge sums
every section edge whose stretch along the corridor contains the edge's midpoint; the section value
is the length-weighted mean cross-section over its edges (TSK publishes a section's average, not its
busiest point: the largest one counted every slip road joining the section, and most sections came out
too high)."""

from __future__ import annotations

from dataclasses import dataclass

import igraph as ig
import numpy as np

from .network import Net, norm_name

CORRIDOR_SLACK = 1.2  # nodes with d(a) + d(b) <= slack x d(a, b) + CORRIDOR_PAD_M are on the corridor
CORRIDOR_PAD_M = 40.0


@dataclass
class Section:
    record_id: str
    edges: np.ndarray  # (k,) edge indices
    overlap: np.ndarray  # (k, k) bool: edge j is in the cross-section at edge i's midpoint
    length_m: float  # street distance between the two ends
    note: str
    edge_len: np.ndarray | None = None  # (k,) metres, the weights of the mean cross-section


def cross_section(
    record_id: str, edges: np.ndarray, ta: np.ndarray, tb: np.ndarray, length_m: float, note: str, edge_len
) -> Section:
    """The section of `edges`, given how far along the street both ends of each lie."""
    lo, hi = np.minimum(ta, tb), np.maximum(ta, tb)
    mid = (lo + hi) / 2
    ov = (mid[:, None] > lo[None, :] + 1.0) & (mid[:, None] < hi[None, :] - 1.0)
    np.fill_diagonal(ov, True)
    return Section(record_id, edges, ov, length_m, note, np.asarray(edge_len, dtype=float))


def _edge_index(net: Net) -> dict[str, np.ndarray]:
    names = net.edge_name
    out: dict[str, list[int]] = {}
    for i, n in enumerate(names):
        if n:
            out.setdefault(n, []).append(i)
    return {k: np.array(v, dtype=np.int64) for k, v in out.items()}


class Matcher:
    def __init__(self, net: Net) -> None:
        self.net = net
        self.by_name = _edge_index(net)

    def _junctions(self, name: str, street_nodes: np.ndarray) -> np.ndarray:
        e = self.by_name.get(norm_name(name))
        if e is None:
            return np.empty(0, dtype=np.int64)
        nodes = np.union1d(self.net.edge_u[e], self.net.edge_v[e])
        return np.intersect1d(nodes, street_nodes)

    def match(self, rec: dict) -> tuple[Section | None, str]:
        """(section, note). Section is None with the reason in `note` when the record cannot be matched."""
        net = self.net
        s = self.by_name.get(norm_name(rec["street"]))
        if s is None:
            return None, f"no edge named {rec['street']!r}"
        street_nodes = np.union1d(net.edge_u[s], net.edge_v[s])
        pos = {int(n): i for i, n in enumerate(street_nodes)}
        g = ig.Graph(
            n=len(street_nodes),
            edges=[(pos[int(a)], pos[int(b)]) for a, b in zip(net.edge_u[s], net.edge_v[s], strict=True)],
            directed=False,
        )
        w = net.edge_len[s].tolist()
        j0, j1 = (self._junctions(b, street_nodes) for b in rec["between"])
        length = float(rec["length_m"])
        if not len(j0) and not len(j1):
            return None, "neither end is a junction with a named cross street"
        ends = j0 if len(j0) else j1
        best = None  # (error, a, b, da, db)
        for a in ends:
            da = np.array(g.distances(source=[pos[int(a)]], weights=w)[0])
            if len(j0) and len(j1):
                cand = np.array([pos[int(x)] for x in (j1 if a in j0 else j0)])
            else:
                cand = np.flatnonzero(np.isfinite(da) & (da > 0))
            cand = cand[np.isfinite(da[cand]) & (da[cand] > 0)]
            if not len(cand):
                continue
            k = cand[np.argmin(np.abs(da[cand] - length))]
            err = abs(float(da[k]) - length)
            if best is None or err < best[0]:
                best = (err, int(a), int(street_nodes[k]), da)
        if best is None:
            return None, "the junction ends are not connected along the street"
        _, a, b, da = best
        db = np.array(g.distances(source=[pos[b]], weights=w)[0])
        d_ab = float(da[pos[b]])
        on = (da + db) <= CORRIDOR_SLACK * d_ab + CORRIDOR_PAD_M
        keep = on[[pos[int(x)] for x in net.edge_u[s]]] & on[[pos[int(x)] for x in net.edge_v[s]]]
        keep &= ~net.edge_link[s]
        edges = s[keep]
        if not len(edges):
            return None, "no edge on the corridor"
        ta = da[[pos[int(x)] for x in net.edge_u[edges]]]
        tb = da[[pos[int(x)] for x in net.edge_v[edges]]]
        mode = "both ends" if len(j0) and len(j1) else "one end + length"
        note = f"{mode}: {len(edges)} edges, {d_ab:.0f} m of street (TSK {length:.0f} m)"
        return cross_section(rec["id"], edges, ta, tb, d_ab, note, net.edge_len[edges]), note


def _weights(sec: Section) -> np.ndarray:
    w = sec.edge_len if sec.edge_len is not None else np.ones(len(sec.edges))
    w = np.maximum(np.asarray(w, dtype=float), 0.0)
    return w / w.sum() if w.sum() > 0 else np.full(len(w), 1.0 / max(len(w), 1))


def section_value(sec: Section, edge_daily: np.ndarray) -> float:
    """Length-weighted mean two-way cross-section (veh/day) over the section's edges. `edge_daily` =
    both directions' daily flow per 06 edge, shape (E,)."""
    return float(_weights(sec) @ (sec.overlap.astype(float) @ edge_daily[sec.edges]))


def group_values(sec: Section, edge_daily_by_group: np.ndarray) -> tuple[float, np.ndarray]:
    """Total value and its split by demand group (each the same weighted mean, so they add up)."""
    if not len(sec.edges):
        return 0.0, np.zeros(edge_daily_by_group.shape[0])
    cs = edge_daily_by_group[:, sec.edges] @ sec.overlap.astype(float).T  # (G, k) cross-sections
    by = cs @ _weights(sec)
    return float(by.sum()), np.asarray(by)
