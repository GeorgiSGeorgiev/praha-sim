"""Snap a facade's wall line to the building outline it belongs to.

Facade ends are measured on OSM nodes; the drawn massing comes from IPR outlines, which differ by up
to a metre or two. The facade generator stands a composed front 0.15 m proud of the wall, so the
line must sit on the drawn wall: it is projected onto the nearest building edge that runs parallel
to it (within MAX_ANGLE_DEG), lies within MAX_OFFSET_M and overlaps at least MIN_OVERLAP of it.
"""

from __future__ import annotations

import math

import numpy as np
import shapely

MAX_OFFSET_M = 4.0
MAX_ANGLE_DEG = 15.0
MIN_OVERLAP = 0.3
PROUD_M = 0.15


def _edges(poly) -> np.ndarray:
    """(n, 4) edges [ax, az, bx, bz] of every ring of a (multi)polygon."""
    out = []
    for part in shapely.get_parts(poly):
        if part.geom_type != "Polygon":
            continue
        for ring in [part.exterior, *part.interiors]:
            c = np.asarray(ring.coords)[:, :2]
            out.append(np.hstack([c[:-1], c[1:]]))
    return np.vstack(out) if out else np.empty((0, 4))


def snap_wall(p: dict, fp: np.ndarray, tree: shapely.STRtree) -> int | None:
    """Move facade part `p` (x0, z0, x1, z1) onto the best parallel building edge and set its
    outward normal (nx, nz); returns the building row or None (the line is then kept as measured).
    """
    ax, az, bx, bz = p["x0"], p["z0"], p["x1"], p["z1"]
    dx, dz = bx - ax, bz - az
    length = math.hypot(dx, dz)
    if length < 1.0:
        return None
    ux, uz = dx / length, dz / length
    line = shapely.LineString([(ax, az), (bx, bz)])
    best: tuple[float, int, np.ndarray] | None = None
    free = p.pop("free", False)  # `snap: false`: a wall inside the outline (over a terrace), as written
    for i in [] if free else tree.query(line.buffer(MAX_OFFSET_M), predicate="intersects"):
        for e in _edges(fp[i]):
            ex, ez = e[2] - e[0], e[3] - e[1]
            el = math.hypot(ex, ez)
            if el < 0.5:
                continue
            cos = abs(ux * ex + uz * ez) / el
            if cos < math.cos(math.radians(MAX_ANGLE_DEG)):
                continue
            # perpendicular offset of the facade's midpoint from the edge line
            mx, mz = (ax + bx) / 2 - e[0], (az + bz) / 2 - e[1]
            off = abs(mx * ez - mz * ex) / el
            if off > MAX_OFFSET_M:
                continue
            # overlap of the facade's projection with the edge
            ta = ((ax - e[0]) * ex + (az - e[1]) * ez) / el
            tb = ((bx - e[0]) * ex + (bz - e[1]) * ez) / el
            lo, hi = max(min(ta, tb), 0.0), min(max(ta, tb), el)
            if hi - lo < MIN_OVERLAP * min(length, el):
                continue
            if best is None or off < best[0]:
                best = (off, int(i), e)
    row = None
    if best is not None:
        _, row, e = best
        ex, ez = e[2] - e[0], e[3] - e[1]
        el2 = ex * ex + ez * ez
        for kx, kz in (("x0", "z0"), ("x1", "z1")):
            t = ((p[kx] - e[0]) * ex + (p[kz] - e[1]) * ez) / el2
            p[kx], p[kz] = e[0] + t * ex, e[1] + t * ez
        ax, az, bx, bz = p["x0"], p["z0"], p["x1"], p["z1"]
    # outward normal: the published facing when given, else away from the building's centre
    nx, nz = -(bz - az), bx - ax
    nl = math.hypot(nx, nz) or 1.0
    nx, nz = nx / nl, nz / nl
    if p.get("faces") is not None:
        a = math.radians(p["faces"])
        want = (math.sin(a), -math.cos(a))
    elif row is not None:
        c = shapely.centroid(fp[row])
        want = ((ax + bx) / 2 - c.x, (az + bz) / 2 - c.y)
    else:
        want = (nx, nz)
    if nx * want[0] + nz * want[1] < 0:
        nx, nz = -nx, -nz
    for k in ("x0", "x1"):
        p[k] = round(p[k] + nx * PROUD_M, 2)
    for k in ("z0", "z1"):
        p[k] = round(p[k] + nz * PROUD_M, 2)
    p["nx"], p["nz"] = round(nx, 4), round(nz, 4)
    if row is not None:
        p["_row"] = row
    return row
