"""Buses seen where there is no road: stretches of the timetable's lines on the surface, far from any mapped
one (user 2026-12-29: buses drove through Stromovka and the Vltava, over the tunnel they are in)."""

from __future__ import annotations

import numpy as np
import shapely

from . import lines as ln

AWAY_M = 25.0  # no road this near
STEP_M = 10.0
CELL_M = 200.0


def add(cells: dict, hm, xz: np.ndarray, flags: np.ndarray) -> None:
    """Adds the metres of one line away from any road to `cells` ((x, z) of a 200 m cell -> most metres)."""
    from .sim_heights import V_DECK, V_UNDER

    tree = hm.open.get(ln.KIND_ROAD)
    if len(xz) < 2 or tree is None:
        return
    hidden = (flags & (V_UNDER | V_DECK)) > 0
    seg = np.diff(xz, axis=0)
    length = np.hypot(*seg.T)
    n = np.maximum(np.ceil(length / STEP_M), 1).astype(int)
    k = np.repeat(np.arange(len(seg)), n)
    t = (np.arange(n.sum()) - np.repeat(np.r_[0, np.cumsum(n)[:-1]], n) + 0.5) / n[k]
    p = (xz[:-1][k] + seg[k] * t[:, None])[~(hidden[:-1][k] | hidden[1:][k])]
    m = (length / n)[k][~(hidden[:-1][k] | hidden[1:][k])]
    if not len(p):
        return
    near = np.zeros(len(p), dtype=bool)
    near[tree.query(shapely.points(p), predicate="dwithin", distance=AWAY_M)[0]] = True
    got: dict = {}
    for (x, z), d in zip(p[~near].tolist(), m[~near].tolist(), strict=True):
        key = (int(x // CELL_M), int(z // CELL_M))
        x0, z0, all_ = got.get(key, (x, z, 0.0))
        got[key] = (x0, z0, all_ + d)
    for key, v in got.items():
        if v[2] > cells.get(key, (0, 0, 0.0))[2]:
            cells[key] = v


def report(cells: dict) -> list[list[int]]:
    """[x, z, metres] of each place, the longest first."""
    return sorted(([round(v) for v in c] for c in cells.values()), key=lambda r: -r[2])[:60]
