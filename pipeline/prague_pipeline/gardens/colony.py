"""Allotment colonies: often one plot of the cadastre with dozens of huts. It is shared out among them, each
hut taking the ground nearest to it (an estimate: who has which bed is in no open data)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

HUT_MIN_M2 = 7.0
HUT_MAX_M2 = 60.0
SHARED_MIN_M2 = 500.0  # a smaller plot is one garden
REACH_M = 15.0  # a hut's garden ends this far from it: the rest is paths and common ground
BEDS_MIN_M2 = 40.0
LANE_M = 0.6  # half a path between two gardens


def inside(points: np.ndarray, colonies: np.ndarray) -> np.ndarray:
    out = np.zeros(len(points), bool)
    if len(colonies) and len(points):
        out[shapely.STRtree(colonies).query(points, predicate="within")[0]] = True
    return out


def huts(house_geoms: np.ndarray, foot: np.ndarray, colonies: np.ndarray) -> np.ndarray:
    small = (foot >= HUT_MIN_M2) & (foot < HUT_MAX_M2)
    return small & inside(shapely.point_on_surface(house_geoms), colonies)


def share_out(
    plots: pd.DataFrame, geoms: np.ndarray, hut_geoms: np.ndarray
) -> tuple[pd.DataFrame, np.ndarray]:
    """The plots (id, land) with those of colonies that several huts share cut into one piece per hut."""
    if not len(hut_geoms):
        return plots, geoms
    big = np.flatnonzero(shapely.area(geoms) >= SHARED_MIN_M2)
    b, h = shapely.STRtree(hut_geoms).query(geoms[big], predicate="intersects")
    # (a shared plot may reach out of the colony: it counts as one if its huts stand in it)
    many = np.flatnonzero(np.bincount(b, minlength=len(big)) >= 2)
    if not len(many):
        return plots, geoms
    order = np.argsort(b, kind="stable")
    b, h = b[order], h[order]
    rows, out, ids = [], [], []
    base = plots["id"].to_numpy(np.int64)
    for k in many:
        row = big[k]
        mine = h[np.searchsorted(b, k) : np.searchsorted(b, k, side="right")]
        mid = shapely.centroid(hut_geoms[mine])
        cells = shapely.get_parts(shapely.voronoi_polygons(shapely.multipoints(mid), extend_to=geoms[row]))
        got = []
        for i, c in zip(mine, cells[_cell_of(cells, mid)], strict=True):
            near = shapely.buffer(hut_geoms[i], REACH_M, quad_segs=2, join_style="mitre")
            g = shapely.intersection_all([shapely.buffer(c, -LANE_M, join_style="mitre"), near, geoms[row]])
            parts = shapely.get_parts(g)
            parts = parts[shapely.get_type_id(parts) == 3]
            if len(parts) and (best := parts[np.argmax(shapely.area(parts))]).area >= BEDS_MIN_M2:
                got.append(best)
        if len(got) < 2:
            continue
        # (what is left over is paths and common ground: nobody's garden)
        rows += [row] * len(got)
        out += got
        ids += [base[row] * 1000 + n for n in range(len(got))]
    if not rows:
        return plots, geoms
    keep = np.ones(len(geoms), bool)
    keep[rows] = False
    new = plots.iloc[rows].assign(id=ids)
    return (
        pd.concat([plots[keep], new], ignore_index=True),
        np.concatenate([geoms[keep], np.array(out, dtype=object)]),
    )


def _cell_of(cells: np.ndarray, points: np.ndarray) -> np.ndarray:
    p, c = shapely.STRtree(cells).query(points, predicate="intersects")
    first = np.full(len(points), 0)
    first[p[::-1]] = c[::-1]
    return first
