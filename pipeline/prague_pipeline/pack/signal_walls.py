"""Retaining walls and steep drops near signalled junctions, for the simulation: a signal's pole stands on
its own street's side of them, not on the quay under a wall or down an embankment (user 2026-12-24)."""

from __future__ import annotations

from collections.abc import Callable

import numpy as np
import shapely

from .binfmt import Arr

NEAR_M = 60.0  # of a signal node
SIMPLIFY_M = 0.3
STEEP_CELL_M = 2.5  # the drawn ground is sampled this far apart ...
STEEP = 0.24  # ... and rising more than this between two samples it is a slope no pole stands beyond


def near(node_xz: np.ndarray, signals: np.ndarray, walls: list[np.ndarray]) -> list[np.ndarray]:
    """The parts of the walls (scene x, z) within NEAR_M of a signal node."""
    lines = [shapely.LineString(w) for w in walls if len(w) >= 2]
    if not lines or not signals.any():
        return []
    zone = shapely.union_all(shapely.buffer(shapely.points(node_xz[signals]), NEAR_M))
    cut = shapely.simplify(shapely.intersection(np.array(lines, dtype=object), zone), SIMPLIFY_M)
    return [
        shapely.get_coordinates(p)
        for p in shapely.get_parts(cut)
        if p.geom_type == "LineString" and p.length > 0.5
    ]


def steep(
    node_xz: np.ndarray, signals: np.ndarray, ground: Callable[[np.ndarray, np.ndarray], np.ndarray]
) -> list[np.ndarray]:
    """Lines across the ground between samples it climbs too fast between, within NEAR_M of a signal node."""
    c = STEEP_CELL_M
    r = int(NEAR_M / c)
    di, dj = (a.ravel() for a in np.meshgrid(np.arange(-r, r + 1), np.arange(-r, r + 1)))
    disc = np.hypot(di, dj) <= r
    at = np.floor(node_xz[signals] / c).astype(np.int64)
    if not len(at):
        return []
    cells = np.unique((at[:, None] + np.column_stack([di[disc], dj[disc]])[None]).reshape(-1, 2), axis=0)
    x, z = cells[:, 0] * c, cells[:, 1] * c
    h = ground(x, z)
    out = []
    for ux, uz in ((c, 0.0), (0.0, c)):
        s = np.abs(ground(x + ux, z + uz) - h) > STEEP * c  # (NaN outside the area: no)
        m = np.column_stack([x[s] + ux / 2, z[s] + uz / 2])
        half = np.array([uz, ux]) / 2
        out.append(np.stack([m - half, m + half], axis=1))
    lines = shapely.linestrings(np.concatenate(out))
    if not len(lines):
        return []
    whole = shapely.simplify(shapely.line_merge(shapely.multilinestrings(lines)), SIMPLIFY_M)
    return [shapely.get_coordinates(p) for p in shapely.get_parts(whole)]


def section(walls: list[np.ndarray]) -> list:
    """network.bin section 6: u32 start[W+1] · i32 xz[2V] Δ2 (cm)."""
    start = np.r_[0, np.cumsum([len(w) for w in walls])].astype(np.uint32)
    xz = np.vstack(walls) if walls else np.empty((0, 2))
    return [start, Arr(np.rint(xz * 100).astype(np.int32).reshape(-1), delta=2)]
