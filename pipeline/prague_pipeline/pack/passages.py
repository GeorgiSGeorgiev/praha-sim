"""Passages through buildings that stand on a road, track or path (user report 2026-12-07).

Prague streets run under houses (průjezdy, the arches of Karlova by the Clementinum, arcades). The
generic massing drew those buildings solid, so traffic drove through walls. For every ground line
(not a bridge deck, not a tunnel) the corridor `centreline ± (width / 2 + SIDE_M)` is cut with each
building footprint it reaches:

- a real passage enters the building through a street facade: the part of the corridor inside the
  building is at least MIN_OPEN_M wide (its largest inscribed circle), and it meets a free facade
  (the outline of the block, not a party wall) along at least MIN_OPEN_M at more than ENTRY_DEG to
  the line. The opening covers the part of the corridor inside this building, so a road under two
  houses meeting over it gets two tunnels side by side, one per house, separated by their party wall
  (Karlova);
- otherwise the corridor only overlaps the building: a sidewalk mapped a metre inside the facades, a
  mapping offset between OSM and the IPR footprint, or a width estimate. No passage (`grazing`): the
  road keeps its course and the facade stands on its edge.

All passages along one line and its neighbours share one crown height (the lowest that every
building allows), so tunnels next to each other are equally high. The crown is the road height at
the crossing plus a clearance by line kind, kept at least EAVE_KEEP_M under the eave; a building too
low for that keeps only a CANOPY_ROOF_M roof over at least CANOPY_CLEAR_M (`canopies`: a filling
station roof, a shelter); lower still (a kiosk, a shed) it stays solid (`too_low`, with a sample).
Overlapping openings of one building (a tram and the road it runs in, the approach road reaching in)
become one.

Output: `passages.json` `{"version": 1, "passages": [[x, z, a, w, h], ...]}`: a point inside the
building, the direction angle a (dx = cos a, dz = sin a), width and height above the building's wall
bottom, the same form as the editor's passages (web render/worker/passage.ts).
"""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from .aside import fork_map
from .terrain_tiles import sample_dem

KIND_ROAD, KIND_RAIL = 0, 1
SIDE_M = 0.5  # kerbs beyond the drawn width
MIN_OPEN_M = 2.5
ENTRY_SIN = math.sin(math.radians(30))  # ENTRY_DEG: a facade crossed at less than this is passed along
FACADE_NEAR_M = 0.3
EXTEND_M = 3.0  # a line continuing into another reaches this far on (see _extend)
JOIN_M = 0.5
OVERLAP = 0.3  # share of a smaller opening inside a bigger one of the same building: one opening
CLEAR_RAIL_M = 5.0  # tram and rail (overhead wire)
CLEAR_ROAD_M = 4.2
CLEAR_PATH_M = 3.0
PATH_CLS = 10  # road classes from here on are walkways and paths (pack/lines.ROAD_CLASS)
EAVE_KEEP_M = 1.5  # building kept above the crown
MIN_CLEAR_M = 2.5
CANOPY_ROOF_M = 0.4  # roof kept over a canopy passage
CANOPY_CLEAR_M = 2.2
GROUP_M = 30.0  # passages of parallel lines this close share one crown
PARALLEL_COS = math.cos(math.radians(20))
OPEN_OUT_M = 1.0  # an opening reaches this far out of the facades (doors are snapped onto them)


def _clearance(kind: int, cls: int) -> float:
    if kind == KIND_RAIL:
        return CLEAR_RAIL_M
    return CLEAR_ROAD_M if cls < PATH_CLS else CLEAR_PATH_M


def _enters(inter, free, dx: float, dz: float) -> bool:
    """The corridor part `inter` is wide enough and meets a free facade across the line."""
    if 2 * shapely.maximum_inscribed_circle(inter, 0.1).length < MIN_OPEN_M:
        return False
    for part in shapely.get_parts(shapely.intersection(shapely.boundary(inter), free)):
        c = shapely.get_coordinates(part)
        if len(c) < 2:
            continue
        ex, ez = c[-1] - c[0]
        n = math.hypot(ex, ez)
        if n >= MIN_OPEN_M and abs(ex * dz - ez * dx) / n > ENTRY_SIN:
            return True
    return False


def _dedupe(cand: list[list[float]], shapes: list) -> list[list[float]]:
    """In one building, an opening mostly inside a bigger one (the approach road reaching in, a
    tram in its road) is dropped; the bigger keeps the higher road and clearance."""
    keep: list[int] = []
    for i in sorted(range(len(cand)), key=lambda i: (cand[i][0], -shapely.area(shapes[i]))):
        a = shapely.area(shapes[i])
        for k in keep:
            if (
                cand[k][0] == cand[i][0]
                and shapely.area(shapely.intersection(shapes[k], shapes[i])) > OVERLAP * a
            ):
                cand[k][8], cand[k][9] = max(cand[k][8], cand[i][8]), max(cand[k][9], cand[i][9])
                break
        else:
            keep.append(i)
    return [cand[i] for i in sorted(keep)]


def _extend(geoms: np.ndarray) -> np.ndarray:
    """Lines lengthened by EXTEND_M at each end that continues into another line: OSM splits a way
    at the facade, so the part under a building (tunnel=building_passage) would end at the wall it
    enters through. Dead ends (a drive stopping at a gate) are not lengthened."""
    ends = np.concatenate([shapely.get_point(geoms, 0), shapely.get_point(geoms, -1)])
    tree = shapely.STRtree(ends)
    hit, _ = tree.query(ends, predicate="dwithin", distance=JOIN_M)
    deg = np.bincount(hit, minlength=len(ends))  # itself counts once
    n = len(geoms)
    out = geoms.copy()
    for i, g in enumerate(geoms):
        c = shapely.get_coordinates(g)
        if len(c) < 2:
            continue
        if deg[i] > 1:
            d = c[0] - c[1]
            c = np.vstack([c[0] + d / max(np.hypot(*d), 1e-9) * EXTEND_M, c])
        if deg[n + i] > 1:
            d = c[-1] - c[-2]
            c = np.vstack([c, c[-1] + d / max(np.hypot(*d), 1e-9) * EXTEND_M])
        out[i] = shapely.LineString(c)
    return out


def find(lines: pd.DataFrame, b: pd.DataFrame, dem: Grid) -> tuple[list[list[float]], dict]:
    """Passages for the ground lines through the buildings of `b` (buildings_pack.Prepared.b)."""
    kind = lines["kind"].to_numpy()
    ground = np.isin(kind, [KIND_ROAD, KIND_RAIL]) & ~lines["bridge"].to_numpy(dtype=bool)
    rows = np.flatnonzero(ground)
    geoms = _extend(lines["geometry"].to_numpy()[rows])
    half = lines["width_m"].to_numpy(dtype=float)[rows] / 2 + SIDE_M
    corr = shapely.buffer(geoms, half, cap_style="flat")
    fp = b["fp"].to_numpy()
    li, bi = shapely.STRtree(fp).query(corr, predicate="intersects")
    counts = {"pairs": len(li), "grazing": 0, "too_low": 0}
    # free facades: the outline of the blocks (party walls between touching buildings are inside it)
    free = shapely.buffer(
        shapely.boundary(shapely.union_all(shapely.buffer(fp[np.unique(bi)], 0.05))), FACADE_NEAR_M
    )
    shapes = []  # the corridor part inside the building, per candidate
    cand = []  # [building, line row, x, z, dx, dz, u0, u1, road top, clearance]
    crossed = shapely.intersection(corr[li], fp[bi])

    def looked_at(q: int) -> tuple | None:
        """(way's direction and point before the house, does it enter) or None where they only touch."""
        k, inter = li[q], crossed[q]
        if shapely.is_empty(inter) or shapely.area(inter) < 1.0:
            return None
        g = geoms[k]
        # direction: the line near the building
        s = g.project(shapely.centroid(inter))
        a, c = g.interpolate(max(s - 2.0, 0.0)), g.interpolate(min(s + 2.0, g.length))
        dx, dz = c.x - a.x, c.y - a.y
        n = math.hypot(dx, dz)
        if n < 1e-6:
            return None
        dx, dz = dx / n, dz / n
        return a, dx, dz, _enters(inter, free, dx, dz)

    for q, seen in enumerate(fork_map(looked_at, range(len(li)), 64)):
        if seen is None:
            continue
        k, j, inter = li[q], bi[q], crossed[q]
        a, dx, dz, enters = seen
        pts = shapely.get_coordinates(inter)
        u = (pts[:, 0] - a.x) * -dz + (pts[:, 1] - a.y) * dx  # across the line, left positive
        # clipped to the corridor: a line bending inside the building would widen it otherwise
        u0, u1 = float(max(u.min(), -half[k])), float(min(u.max(), half[k]))
        if not enters:
            counts["grazing"] += 1
            continue
        p = shapely.centroid(inter)
        if not shapely.contains(fp[j], p):
            p = shapely.point_on_surface(inter)
        up = (p.x - a.x) * -dz + (p.y - a.y) * dx
        top = float(np.nanmax(sample_dem(dem, pts[:, 0], pts[:, 1])))
        r = rows[k]
        clear = _clearance(int(kind[r]), int(lines["cls"].iat[r]))
        # the point on the line axis level with p: intervals u0..u1 are measured from it
        cand.append([j, r, p.x + up * dz, p.y - up * dx, dx, dz, u0, u1, top, clear])
        shapes.append(inter)
    cand = _dedupe(cand, shapes)
    if not cand:
        counts["passages"] = 0
        return [], counts
    C = np.array(cand, dtype=float)
    eave = b["eave_abs"].to_numpy(dtype=float)[C[:, 0].astype(int)]
    crown_max = eave - EAVE_KEEP_M
    crown = np.minimum(C[:, 8] + C[:, 9], crown_max)
    ok = crown >= C[:, 8] + MIN_CLEAR_M
    # a canopy (a roof on posts over a filling station or a path): only its roof stays
    canopy = ~ok & (eave - CANOPY_ROOF_M >= C[:, 8] + CANOPY_CLEAR_M)
    crown = np.where(canopy, eave - CANOPY_ROOF_M, crown)
    ok |= canopy
    counts["canopies"] = int(canopy.sum())
    counts["too_low"] = int((~ok).sum())
    counts["too_low_sample"] = [
        [round(float(C[i, 2])), round(float(C[i, 3]))] for i in np.flatnonzero(~ok)[:10]
    ]
    C, crown = C[ok], crown[ok]
    # one crown per group of parallel passages close together (two tunnels side by side)
    grp = np.arange(len(C))
    tree = shapely.STRtree(shapely.points(C[:, 2], C[:, 3]))
    ia, ib = tree.query(shapely.points(C[:, 2], C[:, 3]), predicate="dwithin", distance=GROUP_M)
    par = np.abs(C[ia, 4] * C[ib, 4] + C[ia, 5] * C[ib, 5]) >= PARALLEL_COS
    for x, y in zip(ia[par], ib[par], strict=True):  # union-find on parallel neighbours
        rx, ry = x, y
        while grp[rx] != rx:
            rx = grp[rx]
        while grp[ry] != ry:
            ry = grp[ry]
        if rx != ry:
            grp[max(rx, ry)] = min(rx, ry)
    for i in range(len(grp)):
        r = i
        while grp[r] != r:
            r = grp[r]
        grp[i] = r
    crown = pd.Series(crown).groupby(grp).transform("min").to_numpy()
    out = _merge(C, crown, b["wall_bottom"].to_numpy(dtype=float))
    counts["passages"] = len(out)
    counts["buildings"] = len({int(round(p[5])) for p in out})
    for p in out:
        del p[5]
    return out, counts


def _merge(C: np.ndarray, crown: np.ndarray, wall_bottom: np.ndarray) -> list[list[float]]:
    """One passage per building and direction: overlapping across-intervals are joined."""
    out: list[list[float]] = []
    order = np.lexsort((C[:, 6], C[:, 0]))
    open_: list[list[float]] = []  # [x0, z0, dx, dz, u0, u1, crown, building]
    for i in order:
        j, x, z, dx, dz, u0, u1 = int(C[i, 0]), C[i, 2], C[i, 3], C[i, 4], C[i, 5], C[i, 6], C[i, 7]
        hit = None
        for m in open_:
            if m[7] != j or abs(m[2] * dx + m[3] * dz) < PARALLEL_COS:
                continue
            # this candidate's interval in m's frame (u measured from m's reference point)
            sgn = 1.0 if m[2] * dx + m[3] * dz > 0 else -1.0
            off = (x - m[0]) * -m[3] + (z - m[1]) * m[2]
            a0, a1 = sorted((off + u0 * sgn, off + u1 * sgn))
            # the same opening (a tram in its road): they overlap by half the narrower one; paths
            # side by side through a courtyard wing stay separate, not one hall
            if min(a1, m[5]) - max(a0, m[4]) >= 0.5 * min(a1 - a0, m[5] - m[4]):
                m[4], m[5], m[6] = min(m[4], a0), max(m[5], a1), max(m[6], crown[i])
                hit = m
                break
        if hit is None:
            open_.append([x, z, dx, dz, u0, u1, crown[i], j])
    for m in open_:
        uc = (m[4] + m[5]) / 2
        x, z = m[0] - uc * m[3], m[1] + uc * m[2]
        h = m[6] - wall_bottom[m[7]]
        out.append(
            [
                round(x, 2),
                round(z, 2),
                round(math.atan2(m[3], m[2]), 4),
                round(m[5] - m[4], 2),
                round(h, 2),
                m[7],
            ]
        )
    return out


def openings(pas: list[list[float]], fp: np.ndarray) -> np.ndarray:
    """Each passage's opening as a polygon: its axis through the building holding its point, the
    width of the passage, OPEN_OUT_M out of the facades it crosses (the web's tunnel, render/worker/
    passage.ts). Doors must not stand in one (user report 2026-12-08: doors floating in Karlova's
    passages)."""
    if not pas:
        return np.zeros(0, dtype=object)
    P = np.asarray(pas, dtype=float)
    pts = shapely.points(P[:, 0], P[:, 1])
    pi, bi = shapely.STRtree(fp).query(pts, predicate="within")
    out = []
    for i, j in zip(pi.tolist(), bi.tolist(), strict=True):
        x, z, a, w = P[i, :4]
        dx, dz = math.cos(a), math.sin(a)
        far = 1000.0
        axis = shapely.LineString([(x - far * dx, z - far * dz), (x + far * dx, z + far * dz)])
        parts = shapely.get_parts(shapely.intersection(axis, fp[j]))
        if not len(parts):
            continue
        c = shapely.get_coordinates(min(parts, key=lambda g: shapely.distance(g, pts[i])))
        t = (c[:, 0] - x) * dx + (c[:, 1] - z) * dz
        t0, t1 = float(t.min()) - OPEN_OUT_M, float(t.max()) + OPEN_OUT_M
        seg = shapely.LineString([(x + t0 * dx, z + t0 * dz), (x + t1 * dx, z + t1 * dz)])
        out.append(shapely.buffer(seg, w / 2, cap_style="flat"))
    return np.array(out, dtype=object)
