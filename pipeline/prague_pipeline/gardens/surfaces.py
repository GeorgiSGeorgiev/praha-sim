"""Paved and other ground of the plots, as clean outlines: drives, paths, yards, terraces, steps, pools."""

from __future__ import annotations

import numpy as np
import shapely

# kinds, as in web/src/render/gardens/area-look.ts
SLABS, GRAVEL, CONCRETE, ASPHALT, TERRACE, STEPS, POOL, SHED = range(8)
BED, COBBLES, CLAY, MARK, PAVEMENT, ROADWAY, KERB, LANE = range(8, 16)
KINDS = ("slabs", "gravel", "concrete", "asphalt", "terrace", "steps", "pool", "shed", "bed", "cobbles",
         "clay", "mark", "pavement", "roadway", "kerb", "lane")  # fmt: skip
ROAD_MAP, PAVEMENT_MAP, PITCH = 20, 21, 37
PAVED, YARD, STAIRS, TERRACE_MAP, GREENHOUSE, POOL_MAP, ROOFED = 30, 31, 40, 43, 44, 45, 46  # fetch/dtm.py
MIN_M2 = 0.6
THIN_M = 0.12  # leftovers of cutting, narrower than this on average
SHED_H = 2.4
OPENING_M = 0.05
SLIVER_M = 0.7
KERB_M, KERB_TO_M = 0.26, 0.1  # width of the granite; a road this near runs along it


def clean(geoms: np.ndarray, of: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    parts, i = shapely.get_parts(geoms, return_index=True)
    area = shapely.area(parts)
    ok = (shapely.get_type_id(parts) == 3) & (area >= MIN_M2) & (area > THIN_M * shapely.length(parts) / 2)
    return parts[ok], of[i[ok]]


def carve(polys: np.ndarray, away: np.ndarray, tol: float = 0.04) -> tuple[np.ndarray, np.ndarray]:
    """`polys` without the ground of `away` (streets, houses); and the row each piece comes from."""
    polys = np.asarray(polys, dtype=object).copy()
    pi, ai = shapely.STRtree(away).query(polys, predicate="intersects") if len(away) else ([], [])
    order = np.argsort(pi, kind="stable")
    pi, ai = np.asarray(pi, int)[order], np.asarray(ai, int)[order]
    for rows in np.split(np.arange(len(pi)), np.flatnonzero(np.diff(pi)) + 1):
        if len(rows):
            polys[pi[rows[0]]] = shapely.difference(polys[pi[rows[0]]], shapely.union_all(away[ai[rows]]))
    return clean(shapely.simplify(polys, tol), np.arange(len(polys)))


def in_patches(polys: np.ndarray, size: float = 125.0) -> tuple[np.ndarray, np.ndarray]:
    """Long surfaces cut along the renderer's patches (gardens/layer.ts PATCH_M); and each piece's row."""
    b = shapely.bounds(polys)
    lo, hi = np.floor(b[:, :2] / size).astype(int), np.floor(b[:, 2:] / size).astype(int)
    out, of = [], []
    for k in range(len(polys)):
        for i in range(lo[k, 0], hi[k, 0] + 1):
            for j in range(lo[k, 1], hi[k, 1] + 1):
                box = (i * size, j * size, (i + 1) * size, (j + 1) * size)
                whole = (lo[k] == hi[k]).all()
                out.append(polys[k] if whole else shapely.clip_by_rect(polys[k], *box))
                of.append(k)
    return clean(np.array(out, dtype=object), np.array(of, dtype=int))


def kerbs(pavements: np.ndarray, roads: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The strip of each pavement that lies along a carriageway, and the row it comes from."""
    pi, ri = shapely.STRtree(roads).query(pavements, predicate="dwithin", distance=KERB_TO_M)
    if not len(pi):
        return np.empty(0, dtype=object), np.empty(0, dtype=int)
    strip = shapely.intersection(pavements[pi], shapely.buffer(roads[ri], KERB_M, quad_segs=1))
    return clean(shapely.simplify(strip, 0.04), pi)


def split(polys: np.ndarray, grounds: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Street surfaces cut at the plot lines: the pieces, the row each comes from, and whether it lies
    inside a property (a drive or a garden path) or outside (the street itself). A strip narrower than
    SLIVER_M along the plot line is the street's: the two maps differ by that much."""
    outer, oi = carve(polys, grounds, 0.0)
    pi, gi = shapely.STRtree(grounds).query(polys, predicate="intersects")
    inner, ii = clean(shapely.intersection(polys[pi], grounds[gi]), pi)
    wide = 2 * shapely.area(inner) / np.maximum(shapely.length(inner), 1e-6) >= SLIVER_M
    side = np.concatenate([wide, np.zeros(len(outer), bool)])
    return np.concatenate([inner, outer]), np.concatenate([ii, oi]), side


def material(kind: int, sub: int, r: float, area: float, home: bool = True) -> int:
    """What a mapped surface is made of; where the map does not say, by its use and size (estimate).
    `home`: by a house one lives in, or a public one: nobody pours asphalt round a villa."""
    known = {1: ASPHALT, 2: CONCRETE, 3: COBBLES, 5: GRAVEL, 6: GRAVEL}.get(sub)
    if known is not None:
        return known
    if kind == STAIRS:
        return STEPS
    if kind == TERRACE_MAP:
        return TERRACE
    if kind == YARD:
        return ASPHALT if area > 600 and r < 0.5 and not home else CONCRETE if r < 0.35 else COBBLES
    if kind == ROAD_MAP:
        return COBBLES if home or r < 0.4 else ASPHALT
    if kind == PAVEMENT_MAP:  # a big garden has gravel paths
        return SLABS if area < 60 else GRAVEL if r < 0.6 else COBBLES
    if area > 250:
        return ASPHALT if r < 0.4 and not home else COBBLES
    return SLABS if r < 0.5 else COBBLES if r < 0.75 else CONCRETE if r < 0.9 else GRAVEL


COURT = (23.77, 10.97, 8.23, 6.40)  # a tennis court (m): length, width, singles width, net to service line
COURT_ROOM = ((30.0, 41.0), (14.0, 21.0))  # the clay round it


def tennis(pitch) -> tuple[list, shapely.LineString] | None:
    """The white lines (as thin polygons) and the net of a pitch that has a tennis court's size and shape."""
    c = shapely.get_coordinates(shapely.minimum_rotated_rectangle(pitch))
    if len(c) < 4:
        return None
    e = [c[1] - c[0], c[2] - c[1]]
    e.sort(key=lambda v: -np.hypot(*v))
    long, wide = (float(np.hypot(*v)) for v in e)
    (l0, l1), (w0, w1) = COURT_ROOM
    if not (l0 <= long <= l1 and w0 <= wide <= w1) or pitch.area < 0.9 * long * wide:
        return None
    mid, u, v = c[:4].mean(axis=0), e[0] / long, e[1] / wide
    half, w, single, service = COURT[0] / 2, COURT[1] / 2, COURT[2] / 2, COURT[3]

    def line(a, b):
        p, q = mid + a[0] * u + a[1] * v, mid + b[0] * u + b[1] * v
        return shapely.LineString([p, q])

    marks = [line((-half, s), (half, s)) for s in (-w, w, -single, single)]
    marks += [line((s, -w), (s, w)) for s in (-half, half)]
    marks += [line((s, -single), (s, single)) for s in (-service, service)]
    marks.append(line((-service, 0), (service, 0)))
    return [shapely.buffer(m, 0.04, cap_style="square") for m in marks], line((0, -w - 0.9), (0, w + 0.9))
