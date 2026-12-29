"""The TSK count network on the 06 graph: where its junctions lie, which edges a counted section covers,
and which cordon entries a counted section crosses.

TSK names a junction only by number, and a section by its street and the streets at its two ends
(abbreviated: "MALOSTRAN.N."). A junction is therefore placed where the streets of all its sections
meet, and a section is the way along its street between its two junctions; its published length checks
the match. A section with one end outside the area gives the volume of the entry it runs through."""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass

import igraph as ig
import numpy as np

from .network import Net, norm_name
from .sections import CORRIDOR_PAD_M, CORRIDOR_SLACK, Section, cross_section

MEET_M = 30.0  # streets whose nodes are this close meet at the junction
MEET_MIN = 1.6  # at least two streets meet (1 per street, less 0.01 per metre of distance)
MEET_TIE = 0.35  # nodes this close to the best score belong to the junction
SPREAD_M = 90.0  # a junction wider than this is ambiguous and left out
OTHER_STREET = 3.0  # cost of a metre on another street, relative to the section's own
UNNAMED = 1.3  # and on an unnamed edge
LENGTH_TOL = (0.6, 1.4, 50.0)  # way length against TSK's: factors, and metres of slack
LAST_M = 700.0  # a whole section ending this close to a gate still tells its volume
LAST_BIG_M = 2500.0  # ... on a main road into the city, which few leave on the way (Liberecká)
BIG_VEHICLES = 40_000
COVER_MIN = 0.6  # share of the way that carries the section's street name


@dataclass(frozen=True)
class Row:
    u1: int
    u2: int
    street: str
    start: str
    end: str
    length_m: float
    vehicles: float  # both directions, average working day, without PID vehicles
    slow: float

    @property
    def id(self) -> str:
        return f"tsk25-{self.u1}-{self.u2}"


def rows_of(record: dict) -> list[Row]:
    return [Row(*r) for r in record["rows"]]


def pattern(abbreviated: str) -> re.Pattern:
    """TSK's abbreviations as a pattern on normalised names: "MALOSTRAN.N." fits "malostranske namesti"."""
    p = re.escape(norm_name(abbreviated)).replace(r"\.", "[^ ]* ?").replace(r"\ ", " ")
    return re.compile(f"^{p}$")


class CountNetwork:
    def __init__(self, net: Net, rows: list[Row]) -> None:
        self.net, self.rows = net, rows
        self.names = sorted({n for n in net.edge_name if n})
        self._cand: dict[str, list[str]] = {}
        at = defaultdict(set)
        for i, n in enumerate(net.edge_name):
            if n:
                at[n].update((int(net.edge_u[i]), int(net.edge_v[i])))
        self._nodes_of = {n: np.array(sorted(s), dtype=np.int64) for n, s in at.items()}
        self._graph = ig.Graph(n=net.n_nodes, edges=list(zip(net.edge_u, net.edge_v, strict=True)))
        self.junction = self._locate()

    def candidates(self, abbreviated: str) -> list[str]:
        """Street names of the graph that the abbreviation can stand for (only itself if it is one)."""
        if abbreviated not in self._cand:
            p, own = pattern(abbreviated), norm_name(abbreviated)
            c = [n for n in self.names if p.match(n)] if own else []
            self._cand[abbreviated] = [own] if own in c else c
        return self._cand[abbreviated]

    def _locate(self) -> dict[int, np.ndarray]:
        """Graph nodes of every TSK junction that can be placed without doubt."""
        streets = defaultdict(set)
        for r in self.rows:
            streets[r.u1].update((r.street, r.start))
            streets[r.u2].update((r.street, r.end))
        xy, out = self.net.node_xy, {}
        for k, names in sorted(streets.items()):
            sets = [
                np.concatenate([self._nodes_of[c] for c in self.candidates(s)])
                for s in sorted(names)
                if self.candidates(s)
            ]
            if len(sets) < 2:
                continue
            nodes = np.unique(np.concatenate(sets))
            score = np.zeros(len(nodes))
            for s in sets:
                d = np.hypot(*(xy[nodes][:, None, :] - xy[s][None, :, :]).transpose(2, 0, 1)).min(axis=1)
                score += np.where(d < MEET_M, 1.0 - d / 100.0, 0.0)
            if score.max() < MEET_MIN:
                continue
            sel = nodes[score > score.max() - MEET_TIE]
            if np.hypot(*(xy[sel] - np.median(xy[sel], axis=0)).T).max() <= SPREAD_M:
                out[k] = sel
        return out

    def _costs(self, street: str) -> tuple[np.ndarray, np.ndarray]:
        """(edges that carry the street's name, cost of every edge) for a way along `street`."""
        own = np.isin(self.net.edge_name, self.candidates(street))
        rel = np.where(own, 1.0, np.where(self.net.edge_name == "", UNNAMED, OTHER_STREET))
        return own, self.net.edge_len * rel

    def _dist(self, nodes: np.ndarray, cost: np.ndarray) -> np.ndarray:
        d = self._graph.distances(source=[int(n) for n in nodes], weights=cost.tolist())
        return np.array(d).min(axis=0)

    def section(self, r: Row) -> tuple[Section | None, str]:
        """The edges of a section with both junctions in the area, or the reason why there are none."""
        a, b = self.junction.get(r.u1), self.junction.get(r.u2)
        if a is None or b is None:
            return None, "a junction of the section could not be placed"
        if not self.candidates(r.street):
            return None, "no such street in the area"
        net = self.net
        own, cost = self._costs(r.street)
        da, db = self._dist(a, cost), self._dist(b, cost)
        way = float((da + db).min())
        lo, hi, pad = LENGTH_TOL
        if not lo * r.length_m - pad <= way <= hi * r.length_m + pad:
            return None, f"the way along the street is {way:.0f} m, TSK gives {r.length_m:.0f} m"
        near = da + db <= CORRIDOR_SLACK * way + CORRIDOR_PAD_M
        e = np.flatnonzero(own & ~net.edge_link & near[net.edge_u] & near[net.edge_v])
        if not len(e):
            return None, "no edge of the street on the way"
        ta, tb = da[net.edge_u[e]], da[net.edge_v[e]]
        covered = _cover(np.minimum(ta, tb), np.maximum(ta, tb))
        if covered < COVER_MIN * min(way, r.length_m):
            return None, f"only {covered:.0f} m of {way:.0f} m carry the street's name"
        note = f"{len(e)} edges, {way:.0f} m of street (TSK {r.length_m:.0f} m)"
        return cross_section(r.id, e, ta, tb, way, note, net.edge_len[e]), note

    def match(self) -> tuple[list[tuple[Row, Section]], list[tuple[Row, str]]]:
        """Every section with both junctions in the area: (matched, the others with the reason)."""
        ok, bad = [], []
        for r in self.rows:
            if r.u1 not in self.junction or r.u2 not in self.junction or r.vehicles <= 0:
                continue
            sec, note = self.section(r)
            if sec is None:
                bad.append((r, note))
            else:
                ok.append((r, sec))
        return ok, bad

    def counted_edges(self, matched: list[tuple[Row, Section]]) -> np.ndarray:
        """(E,) edges of the count network: the matched sections, and the whole street of any other
        section whose name fits one street only."""
        out = np.zeros(self.net.n_edges, dtype=bool)
        done = set()
        for r, sec in matched:
            out[sec.edges] = True
            done.add(r.id)
        for r in self.rows:
            c = self.candidates(r.street)
            if r.id not in done and len(c) == 1:
                out |= self.net.edge_name == c[0]
        return out

    def gate_volume(self, nodes: np.ndarray) -> float | None:
        """Two-way daily count of the street that leaves the area at `nodes`, or None.

        First the section with one junction in the area that reaches the nodes along the street; else the
        last whole section before them (at most LAST_M away, LAST_BIG_M on a main road); else the
        median of the street's sections with no junction in the area (it runs on outside)."""
        net = self.net
        at = np.isin(net.edge_u, nodes) | np.isin(net.edge_v, nodes)
        names = set(net.edge_name[at & (net.edge_cls == net.edge_cls[at].min())]) - {""}
        reach, last, beyond = [], [], []
        for r in self.rows:
            c = self.candidates(r.street)
            if len(c) != 1 or c[0] not in names or r.vehicles <= 0:
                continue
            ends = [self.junction[u] for u in (r.u1, r.u2) if u in self.junction]
            if not ends:
                beyond.append(r.vehicles)
                continue
            cost = self._costs(r.street)[1]
            d = min(float(self._dist(e, cost)[nodes].min()) for e in ends)
            if len(ends) == 1 and d <= LENGTH_TOL[1] * r.length_m + LENGTH_TOL[2]:
                reach.append((d, r.vehicles))
            elif len(ends) == 2 and d <= (LAST_BIG_M if r.vehicles >= BIG_VEHICLES else LAST_M):
                last.append((d, r.vehicles))
        for found in (reach, last):
            if found:
                return min(found)[1]
        return float(np.median(beyond)) if beyond else None


def _cover(lo: np.ndarray, hi: np.ndarray) -> float:
    """Length of the union of the intervals."""
    total, end = 0.0, -np.inf
    for i in np.argsort(lo, kind="stable"):
        if hi[i] > end:
            total += float(hi[i] - max(lo[i], end))
            end = float(hi[i])
    return total
