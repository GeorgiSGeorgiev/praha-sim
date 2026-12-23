"""The ground beside a tunnel approach: how high its walls stand, and walls that reach them.

The walls of an approach took their upper level from the DEM 3 m beside them. The DEM there is often the
cutting's own slope, so a wall stopped 5-10 m under the street it holds up, and the ground dipped between
them (beside the National Museum, user 2026-12-23: "a terracing wall is missing … should be connected with
the entrance to the tunnel"). The street or path graded beside the wall tells the level it has to hold.
A retaining wall that ended a few metres short of a tunnel's walls is carried on to them.
"""

from __future__ import annotations

import numpy as np
import shapely

from .grading_base import Profiles, profile_height
from .step_core import Step

BESIDE_M = 8.0  # a street or path whose edge is this near the wall stands on what it holds up
RISE_MAX_M = 12.0  # ... unless it is so much higher that it must be on a bridge or a hill
REACH_WALL_M = 11.0  # a wall ending this near the end of an approach wall is carried on to it
REACH_HEAD_M = 21.0  # ... or this near the end of a headwall
OVER_TUBE_M = 14.0  # the ground this far behind an underpass's headwall is the street over it
MIN_JOIN_M = 1.5  # a joint lower than this holds nothing
CLEAR_M = 1.0  # the joint keeps this far from other walls


def beside_level(P: Profiles | None, x, z, nx, nz, floor, skip: int | None = None) -> np.ndarray:
    """Height of the highest street or path beside each point (x, z), on its side (nx, nz); NaN: none.
    `floor`: the approach's own level there; `skip`: the approach's own line."""
    out = np.full(len(x), np.nan)
    if P is None or not len(P):
        return out
    pts = shapely.points(x, z)
    near, line = P.tree.query(pts, predicate="dwithin", distance=BESIDE_M + float(P.half.max()))
    keep = line != (-1 if skip is None else skip)
    if P.portal is not None:  # another way into a tunnel lies in a cutting itself
        keep &= ~P.portal[line].any(axis=1)
    near, line = near[keep], line[keep]
    if not len(near):
        return out
    along = shapely.line_locate_point(P.geoms[line], pts[near])
    q = shapely.line_interpolate_point(P.geoms[line], along)
    dx, dz = shapely.get_x(q) - x[near], shapely.get_y(q) - z[near]
    d = np.hypot(dx, dz)
    h = profile_height(P, line, along)
    ok = (d - P.half[line] <= BESIDE_M) & (dx * nx[near] + dz * nz[near] > 0.5 * d)
    ok &= np.isfinite(h) & (h - floor[near] < RISE_MAX_M)
    for i, v in zip(near[ok], h[ok], strict=True):
        out[i] = np.fmax(out[i], v)
    return out


def over_tubes(portals: list) -> np.ndarray:
    """The street over each underpass, just behind its headwall: a wall across it raised a hill there."""
    out = []
    for p in portals:
        if p.cover:
            continue
        d, n = np.array([p.dx, p.dz]), np.array([-p.dz, p.dx]) * (p.half + CLEAR_M)
        a, b = np.array([p.x, p.z]) + d * CLEAR_M, np.array([p.x, p.z]) + d * OVER_TUBE_M
        out.append(shapely.Polygon([a - n, a + n, b + n, b - n]))
    return np.array(out, dtype=object)


def join(
    steps: list[Step], heads: list[Step], lines: np.ndarray, over: np.ndarray | None = None
) -> list[Step]:
    """Pieces carrying a free wall on to the walls of a tunnel mouth; none across a line of `lines` or
    the ground `over` a tube, none where there is little to hold."""
    over = shapely.STRtree(np.array([], dtype=object) if over is None else over)
    targets = [
        (st.xz[k], float(st.top[k]), REACH_WALL_M if st.source == "approach" else REACH_HEAD_M)
        for st in [*steps, *heads]
        if st.source in ("approach", "portal", "portal_run")
        for k in (0, -1)
    ]
    if not targets:
        return []
    at = np.array([t[0] for t in targets])
    reach = np.array([t[2] for t in targets])
    all_walls = [*steps, *heads]
    geoms = np.array([shapely.LineString(st.xz) for st in all_walls], dtype=object)
    walls, ways = shapely.STRtree(geoms), shapely.STRtree(lines)
    out = []
    for n, st in enumerate(steps):
        if st.source in ("approach", "portal", "portal_run"):
            continue
        for k in (0, -1):
            p = st.xz[k]
            here = shapely.Point(p)
            if len(np.setdiff1d(walls.query(here, predicate="dwithin", distance=CLEAR_M), [n])):
                continue  # it goes on already
            d = np.hypot(*(at - p).T)
            for t in np.argsort(np.where(d <= reach, d, np.inf))[:4]:
                if d[t] > reach[t] or d[t] < CLEAR_M:
                    continue
                seg = shapely.LineString([p, at[t]])
                if len(ways.query(seg, predicate="intersects")) or len(
                    over.query(seg, predicate="intersects")
                ):
                    continue
                inner = shapely.LineString(
                    [p + (at[t] - p) * f for f in (CLEAR_M / d[t], 1 - CLEAR_M / d[t])]
                )
                if d[t] > 2 * CLEAR_M and len(walls.query(inner, predicate="intersects")):
                    continue
                m = max(2, int(np.ceil(d[t] / 4.0)) + 1)
                f = np.linspace(0.0, 1.0, m)
                xz = p + (at[t] - p) * f[:, None]
                top = st.top[k] + (max(targets[t][1], st.bottom[k] + 1.0) - st.top[k]) * f
                low = np.full(m, float(st.bottom[k]))
                if float(np.mean(top - low)) < MIN_JOIN_M:
                    continue
                if k == 0:  # the upper side stays on the left
                    xz, top = xz[::-1], top[::-1]
                out.append(Step(xz, np.maximum(top, low), low, st.source))
                break
    return out
