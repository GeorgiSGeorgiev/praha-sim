"""The foot of a named front on a slope.

A front's heights are read off the street before it, but a building's base is the lowest ground under its
outline: on a slope the front sank into the street by the difference (Archbishop's and Schwarzenberg Palace
10 m, Czernin Palace 8 m, found 2026-12-24). `lift` stands it on the ground in front of it.
"""

from __future__ import annotations

import numpy as np

from .fronts import _roof_at

BURIED_M = 3.0  # (less: steps and plinths; the front's own foot)
FRONT_M = 2.5
BEHIND_M = 0.8
SINK_M = 0.3


def lift(p: dict, ground_at, roof_faces, row: int) -> float:
    """Stand facade `p` of building `row` on the ground in front of it if it is buried there; its top rises as
    far as its wall does all along. Returns the metres it was lifted by."""
    if p.get("base") or "nx" not in p or p.get("eave") is None:
        return 0.0
    t = np.linspace(0.04, 0.96, 12)
    x = p["x0"] + t * (p["x1"] - p["x0"])
    z = p["z0"] + t * (p["z1"] - p["z0"])
    g = [float(ground_at(a + p["nx"] * FRONT_M, b + p["nz"] * FRONT_M)) for a, b in zip(x, z, strict=True)]
    if not np.isfinite(g).any():
        return 0.0
    foot, seen = float(np.nanpercentile(g, 25)), float(np.nanmedian(g))
    if foot - p["y0"] < BURIED_M:
        return 0.0
    old = p["y0"] + p["eave"]
    top = seen + p["eave"]
    if roof_faces is not None:
        faces, start = roof_faces
        own = faces[start[row] : start[row + 1]]
        wall = [
            h
            for a, b in zip(x, z, strict=True)
            if (h := _roof_at(own, a - p["nx"] * BEHIND_M, b - p["nz"] * BEHIND_M)) is not None
        ]
        # nowhere over the wall behind it, and no higher than now where that is not known: its open back
        # would show (the see-through check, 2026-12-24)
        top = min(top, float(np.min(wall)) if wall else old)
    top = max(top, old)
    y0 = round(foot - SINK_M, 2)
    if p.get("tiers") and abs(top - y0 - p["eave"]) > 1.0:
        return 0.0  # a composed front with storeys of its own heights: left to its author
    by = y0 - p["y0"]
    p["y0"], p["eave"] = y0, round(top - y0, 2)
    return by
