"""Where people can walk to: benches, bins and picnics are nowhere else.

An island in a pond of Stromovka had benches of ours and no way to it (user 2026-12-29). A place is in reach
where a way of the city's walking network lies within REACH_M of it with no water between. A way counts when
it hangs together with at least LEAST_NET_M of others: bridges join an island to the rest, a loop of path on
an island without one does not."""

from __future__ import annotations

import numpy as np
import shapely

REACH_M = 60.0
LEAST_NET_M = 2000.0
SAME_M = 0.2  # ends and corners of ways this close are one point


def in_one_net(ways: np.ndarray, least: float = LEAST_NET_M) -> np.ndarray:
    """Per way: it hangs together with ways of `least` m in all (they share corners, as in OSM)."""
    if not len(ways):
        return np.zeros(0, dtype=bool)
    xz, of = shapely.get_coordinates(ways, return_index=True)
    _, node = np.unique(np.rint(xz / SAME_M).astype(np.int64), axis=0, return_inverse=True)
    node = node.ravel()
    # the smallest number of a neighbour, handed on until nothing changes
    label = np.arange(len(ways))
    while True:
        at_node = np.full(node.max() + 1, len(ways))
        np.minimum.at(at_node, node, label[of])
        new = label.copy()
        np.minimum.at(new, of, at_node[node])
        new = new[new]
        if (new == label).all():
            break
        label = new
    total = np.bincount(label, weights=shapely.length(ways), minlength=len(ways))
    return total[label] >= least


class Reach:
    """`ways`: every way people walk, bridges too; `water`: its areas."""

    def __init__(self, ways: np.ndarray, water: np.ndarray):
        ways = np.asarray(ways, dtype=object)
        self.ways = ways[in_one_net(ways)]
        self.tree = shapely.STRtree(self.ways)
        self.water = shapely.STRtree(np.asarray(water, dtype=object))

    def ok(self, xz) -> np.ndarray:
        """Per place (n, 2): people can come there."""
        p = shapely.points(np.asarray(xz, dtype=float).reshape(-1, 2))
        out = np.zeros(len(p), dtype=bool)
        if not len(p) or not len(self.ways):
            return out
        pi, wi = self.tree.query(p, predicate="dwithin", distance=REACH_M)
        way = shapely.shortest_line(p[pi], self.ways[wi])
        wet = np.zeros(len(way), dtype=bool)
        wet[np.unique(self.water.query(way, predicate="intersects")[0])] = True
        out[pi[~wet]] = True
        return out
