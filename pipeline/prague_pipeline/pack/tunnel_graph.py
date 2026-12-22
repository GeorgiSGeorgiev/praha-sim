"""Heights along road tunnels: straight between the mouths, along the tubes.

The inverse-distance mean over all mouths of a connected tunnel (tunnel_heights.py) is right at a mouth and
wrong everywhere else, and Blanka, Strahov and their ramps are one connected tunnel: where a mouth was not
known, cars came out 71 m under the street (user 2026-12-22). Here the tubes are a graph. Its nodes are the
ends of the ways and the places where one joins another; each mouth has its height, and between them the
height changes evenly along each way (a harmonic function on the graph, so every inner node is the mean of
its neighbours weighted by one over the distance).
"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np
import shapely

JOIN_M = 0.6  # ends this near each other, or this near another way, are one node
MOUTH_M = 2.0  # a known mouth this near a node gives its height


def solve(
    geoms: list,
    mouths: np.ndarray,
    mouth_h: np.ndarray,
    ground: Callable[[np.ndarray], np.ndarray],
) -> tuple[list[tuple[np.ndarray, np.ndarray]], int]:
    """Per way of one connected tunnel (distances along it, heights there), and how many of its open ends
    had no known mouth and took the ground's height. `mouths` (n, 2) with their heights `mouth_h`."""
    ends = np.array([shapely.get_coordinates(g)[k] for g in geoms for k in (0, -1)])
    node_xz: list[np.ndarray] = []
    for p in ends:
        if not any(np.hypot(*(p - q)) <= JOIN_M for q in node_xz):
            node_xz.append(p)
    nodes = np.array(node_xz)
    pts = shapely.points(nodes)
    n = len(nodes)
    W = np.zeros((n, n))
    degree = np.zeros(n, dtype=int)
    along: list[tuple[np.ndarray, np.ndarray]] = []
    for g in geoms:
        on = np.flatnonzero(shapely.distance(pts, g) <= JOIN_M)
        s = shapely.line_locate_point(g, pts[on])
        o = np.argsort(s)
        on, s = on[o], s[o]
        for a, b, d in zip(on[:-1], on[1:], np.diff(s), strict=True):
            w = 1.0 / max(float(d), 0.1)
            W[a, b] += w
            W[b, a] += w
            degree[a] += 1
            degree[b] += 1
        along.append((on, s))
    h = np.full(n, np.nan)
    if len(mouths):
        d = np.hypot(nodes[:, None, 0] - mouths[None, :, 0], nodes[:, None, 1] - mouths[None, :, 1])
        for i in range(n):
            near = d[i] <= MOUTH_M
            if near.any():
                h[i] = float(mouth_h[near].mean())
    loose = np.flatnonzero((degree <= 1) & ~np.isfinite(h))
    if len(loose):
        h[loose] = ground(nodes[loose])
    free = np.flatnonzero(~np.isfinite(h))
    fixed = np.flatnonzero(np.isfinite(h))
    if len(free):
        A = np.diag(W[free].sum(axis=1)) - W[np.ix_(free, free)]
        rhs = W[np.ix_(free, fixed)] @ h[fixed]
        # a ring with no mouth at all has no solution of its own: least squares
        h[free] = np.linalg.lstsq(A, rhs, rcond=None)[0]
    return [(s, h[on]) for on, s in along], len(loose)
