"""Mapped walls whose foot is another wall's smear.

A mapped wall (OSM, or one found at a road's edge) takes its two levels from the DEM a few metres off each
side (step_lines.from_walls). Where it stands on the top of a higher wall a few metres away, the DEM there
is that wall's own slope, smeared over 5-10 m: a garden wall 1 m high above the main station's yard got a
foot 10 m down, half-way to the tracks, and the ground beside the street fell into a pit with a V-shaped
hole in the big wall (Španělská, 942, 868; user 2026-12-23). The ground on top of a wall is at its top:
such a foot is raised to it, and a wall that is then no step is dropped.
"""

from __future__ import annotations

import numpy as np
import shapely

from .grading import Profiles, profile_height
from .step_core import MIN_LEN_M, STEP_MIN_M, Step

NEAR_M = 14.0  # the DEM reaches this far off a wall: the probe (5 m) and one smeared cell either side
SMEAR_M = 1.0  # a foot this far under the higher wall's top (and over its foot) is a smear
LINE_M = 12.0  # a graded line this near the foot proves its level
FOOT_M = 1.0  # the side is read this far off the mapped wall


def lift_feet(steps: list[Step], graded: Profiles | None = None) -> tuple[list[Step], dict]:
    """The steps without smeared feet; counts with the places. A foot is real where a graded street or
    track runs at its level beside it."""
    n = [0, 0]
    places = []
    lines = [shapely.LineString(s.xz) for s in steps]
    tree = shapely.STRtree(lines) if lines else None
    out: list[Step] = []
    for k, st in enumerate(steps):
        if st.source not in ("osm", "edge"):
            out.append(st)
            continue
        a, b = st.xz[np.maximum(np.arange(len(st.xz)) - 1, 0)], np.vstack([st.xz[1:], st.xz[-1:]])
        u = (b - a) / np.maximum(np.hypot(*(b - a).T), 1e-9)[:, None]
        q = st.xz + np.column_stack([u[:, 1], -u[:, 0]]) * FOOT_M  # the upper side is on the left
        foot = st.bottom.copy()
        for i in tree.query(lines[k], predicate="dwithin", distance=NEAR_M).tolist():
            hi = steps[i]
            if i == k or float(np.max(hi.top - hi.bottom)) <= float(np.max(st.top - st.bottom)):
                continue
            cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(hi.xz, axis=0).T))]
            p = shapely.points(q)
            s = shapely.line_locate_point(lines[i], p)
            top, bottom = np.interp(s, cum, hi.top), np.interp(s, cum, hi.bottom)
            j = np.clip(np.searchsorted(cum, s, side="right") - 1, 0, len(cum) - 2)
            d, r = hi.xz[j + 1] - hi.xz[j], q - hi.xz[j]
            upper = d[:, 0] * r[:, 1] - d[:, 1] * r[:, 0] > 0
            on = (
                upper
                & (shapely.distance(lines[i], p) < NEAR_M)
                & (s > 0)
                & (s < cum[-1])
                & (st.bottom < top - SMEAR_M)
                & (st.bottom > bottom + SMEAR_M)
            )
            foot = np.where(on, np.maximum(foot, np.minimum(top, st.top)), foot)
        up = foot > st.bottom + 0.05
        if up.any() and graded is not None and len(graded):
            p = shapely.points(q)
            pi, li = graded.tree.query(p, predicate="dwithin", distance=LINE_M)
            h = profile_height(graded, li, shapely.line_locate_point(graded.geoms[li], p[pi]))
            real = np.zeros(len(q), dtype=bool)
            real[pi[np.abs(h - st.bottom[pi]) < SMEAR_M]] = True
            foot = np.where(real, st.bottom, foot)
            up &= ~real
        if not up.any():
            out.append(st)
            continue
        n[0] += 1
        m = int(np.argmax(foot - st.bottom))
        places.append(
            [round(float(st.xz[m, 0])), round(float(st.xz[m, 1])), round(float((foot - st.bottom)[m]), 1)]
        )
        # what still is a step stays, in pieces
        ok = st.top - foot >= STEP_MIN_M / 2
        brk = np.flatnonzero(np.diff(np.r_[0, ok.astype(int), 0]))
        for i, j in zip(brk[::2], brk[1::2], strict=True):
            part = Step(st.xz[i:j], st.top[i:j], foot[i:j], st.source, st.done)
            if j - i >= 2 and float(np.hypot(*np.diff(part.xz, axis=0).T).sum()) >= MIN_LEN_M:
                out.append(part)
                continue
            n[1] += 1
        n[1] += int(not ok.any())
    places.sort(key=lambda r: -r[2])
    return out, {"smeared_feet": n[0], "smeared_walls_dropped": n[1], "smeared_x_z_m": places[:20]}
