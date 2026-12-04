"""Fit a round landmark part onto the IPR model's own round tower (curated `fit_ipr: true`).

The IPR 3D model is measured; an OSM outline can sit metres off it and be smaller. A round part
placed there clips only the half of the IPR tower it overlaps and leaves the rest standing: the
IPR roof floats over the model with open walls under it, and the IPR walls hide the model on the
far side (Dancing House: Fred 3 m off the IPR cylinder, user report 2026-12-04). `_snap_to_ipr`
looks for a tall peak and misses a flat-roofed cylinder beside a taller body, so the fit looks for
the tower's flat roof instead: one compact polygon (or flat faces at one height that join into
one) overlapping the part's plan gives the centre and the plan size.
"""

from __future__ import annotations

import math

import numpy as np
import shapely

FIT_SEARCH_M = 6.0  # the IPR roof must overlap the part's plan grown by this
FLAT_TOL_M = 0.5  # a flat roof face: its corners within this height of each other
HEIGHT_BIN_M = 0.5  # flat faces this close in height join into one roof
MIN_ROUND = 0.85  # roundness 4 pi A / P^2 of that roof (a 16-gon 0.99, a square 0.79)
AREA_RANGE = (0.4, 2.5)  # its area against the part's own plan area


def _roofs(roof_faces: tuple, near: list[int], area) -> list[tuple[float, shapely.Polygon]]:
    """Flat IPR roofs touching `area`: (height, 2D polygon), flat faces of one height joined."""
    faces, start = roof_faces
    flats: list[tuple[float, shapely.Geometry]] = []
    for i in near:
        for f in faces[start[i] : start[i + 1]]:
            if not shapely.intersects(f, area):
                continue
            c = shapely.get_coordinates(f, include_z=True)
            if float(np.ptp(c[:, 2])) > FLAT_TOL_M:
                continue
            flats.append((float(c[:, 2].mean()), shapely.force_2d(f)))
    flats.sort(key=lambda t: t[0])
    out: list[tuple[float, shapely.Polygon]] = []
    k = 0
    while k < len(flats):
        j = k + 1
        while j < len(flats) and flats[j][0] - flats[j - 1][0] <= HEIGHT_BIN_M:
            j += 1
        group = [g for _, g in flats[k:j]]
        h = max(y for y, _ in flats[k:j])
        merged = shapely.union_all(shapely.buffer(group, 0.05))  # close hairline seams
        for poly in shapely.get_parts(merged):
            if isinstance(poly, shapely.Polygon) and not poly.is_empty:
                out.append((h, shapely.Polygon(poly.exterior)))
        k = j
    return out


def fit_round(p: dict, roof_faces: tuple, near: list[int]) -> list | None:
    """Move a round part onto the IPR tower's round flat roof and take its size; returns the log
    row [dx, dz, old width, new width, roundness] or None when no such roof is near."""
    if p.get("plan") != "circle":
        return None
    x, z = p["x"], p["z"]
    r0 = 0.5 * max(p["w"], p["d"])
    plan = shapely.Point(x, z).buffer(r0, quad_segs=8)
    want = math.pi / 4 * p["w"] * p["d"]
    best = None
    for h, poly in _roofs(roof_faces, near, shapely.Point(x, z).buffer(r0 + FIT_SEARCH_M, quad_segs=8)):
        a, per = poly.area, poly.length
        if per <= 0 or not AREA_RANGE[0] * want <= a <= AREA_RANGE[1] * want:
            continue
        roundness = 4 * math.pi * a / (per * per)
        if roundness < MIN_ROUND:
            continue
        overlap = shapely.area(shapely.intersection(poly, plan))
        if overlap > 0 and (best is None or overlap > best[0]):
            best = (overlap, h, poly, roundness)
    if best is None:
        return None
    _, h, poly, roundness = best
    c = poly.centroid
    ring = shapely.get_coordinates(poly.exterior)
    # the circumradius: the model's polygon must cover every corner of the IPR tower it replaces
    w = round(2 * float(np.hypot(ring[:, 0] - c.x, ring[:, 1] - c.y).max()), 2)
    row = [round(c.x - x, 1), round(c.y - z, 1), p["w"], w, round(roundness, 3)]
    p["x"], p["z"] = round(c.x, 2), round(c.y, 2)
    p["w"] = p["d"] = w
    # its own roof height: the part is raised to it, not to a taller body beside it in its plan
    p["_fit_top"] = round(h, 2)
    return row
