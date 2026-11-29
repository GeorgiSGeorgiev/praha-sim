"""Shared walls between building footprints (EPSG:5514), with a tolerance for digitising gaps.

Used by 04_era_classify (party-wall share, perimeter-block components, infill) and by
05_facade_params (edge roles). The IPR footprints of neighbours usually share vertices, but not
always, and buildings of different sources (IPR vs RÚIAN) only nearly touch, so matching is by
distance, not by identical vertices.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

TOL_M = 0.3  # boundaries closer than this count as one shared wall
MIN_SHARED_M = 1.0  # shorter contacts (corners, touching eaves) are not party walls


def shared_walls(fp: np.ndarray, tol: float = TOL_M) -> pd.DataFrame:
    """Pairs (i, j, shared_m) for footprints i != j whose boundaries run together for >= MIN_SHARED_M.

    `shared_m` is the length of i's boundary lying within `tol` of j's boundary; it is computed in
    both directions, so the table holds (i, j) and (j, i) with nearly equal lengths.
    """
    tree = shapely.STRtree(fp)
    ii, jj = tree.query(shapely.buffer(fp, tol), predicate="intersects")
    keep = ii != jj
    ii, jj = ii[keep], jj[keep]
    if not len(ii):
        return pd.DataFrame({"i": [], "j": [], "shared_m": []})
    bnd = shapely.boundary(fp)
    near = shapely.buffer(bnd[jj], tol, cap_style="flat")
    length = shapely.length(shapely.intersection(bnd[ii], near))
    out = pd.DataFrame({"i": ii, "j": jj, "shared_m": length})
    return out[out["shared_m"] >= MIN_SHARED_M].reset_index(drop=True)


def party_share(pairs: pd.DataFrame, fp: np.ndarray) -> np.ndarray:
    """Share of each footprint's perimeter that is a shared wall (0..1)."""
    shared = np.bincount(pairs["i"].to_numpy(dtype=int), weights=pairs["shared_m"], minlength=len(fp))
    perim = np.maximum(shapely.length(shapely.boundary(fp)), 1e-6)
    return np.clip(shared / perim, 0.0, 1.0)


def components(pairs: pd.DataFrame, n: int) -> np.ndarray:
    """Connected groups of buildings joined by shared walls (perimeter blocks, rows): label per building."""
    parent = np.arange(n)

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for a, b in zip(pairs["i"].to_numpy(dtype=int), pairs["j"].to_numpy(dtype=int), strict=True):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)
    return np.array([find(a) for a in range(n)])
