"""fire.bin.gz (kind 6): buildings and their shared walls, the fire spread model's input.

Formats: docs/schemas.md ("Simulation globals"). Height is 03 `ridge_h` (m above the building base,
the highest point of the roof; `eave_h` where there is no ridge), in decimetres.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..context import Context
from ..io import read_layer
from .binfmt import KIND_FIRE, Arr, encode_container, gzip_bytes

MIN_AREA_M2 = 15.0
MIN_SHARED_M = 2.0
BUDGET_BYTES = 400 * 1024


def build_bytes(
    ids: np.ndarray,
    x: np.ndarray,
    z: np.ndarray,
    height_m: np.ndarray,
    area_m2: np.ndarray,
    residential: np.ndarray,
    pairs: pd.DataFrame,
) -> tuple[bytes, dict]:
    """Encode buildings (already filtered, any order; sorted here by id) and `pairs`
    (building_id, neighbour_id, shared_m; either or both directions, deduplicated here)."""
    order = np.argsort(ids, kind="stable")
    ids = np.asarray(ids)[order].astype(np.uint32)
    n = len(ids)
    xz = np.empty(2 * n, dtype=np.int32)
    xz[0::2] = np.round(np.asarray(x)[order] * 100)
    xz[1::2] = np.round(np.asarray(z)[order] * 100)
    h = np.nan_to_num(np.asarray(height_m, dtype=float)[order], nan=0.0)
    height_dm = np.clip(np.round(h * 10), 0, 65535).astype(np.uint16)
    area = np.clip(np.round(np.asarray(area_m2, dtype=float)[order]), 0, 65535).astype(np.uint16)
    flags = np.asarray(residential, dtype=bool)[order].astype(np.uint8)

    a = pairs["building_id"].to_numpy(dtype=np.int64)
    b = pairs["neighbour_id"].to_numpy(dtype=np.int64)
    s = pairs["shared_m"].to_numpy(dtype=float)
    ia = np.searchsorted(ids, a)
    ib = np.searchsorted(ids, b)
    ok = (s >= MIN_SHARED_M) & (a != b)
    ok &= (ia < n) & (ib < n)
    ok[ok] &= (ids[ia[ok]] == a[ok]) & (ids[ib[ok]] == b[ok])
    ia, ib, s = ia[ok], ib[ok], s[ok]
    lo, hi = np.minimum(ia, ib), np.maximum(ia, ib)
    key = lo * max(n, 1) + hi
    _, first = np.unique(key, return_index=True)  # duplicates (both directions) collapse
    lo, hi, s = lo[first], hi[first], s[first]
    src = np.concatenate([lo, hi])
    dst = np.concatenate([hi, lo])
    sh = np.concatenate([s, s])
    o = np.lexsort((dst, src))
    src, dst, sh = src[o], dst[o], sh[o]
    start = np.zeros(n + 1, dtype=np.uint32)
    start[1:] = np.cumsum(np.bincount(src, minlength=n))
    shared_dm = np.clip(np.round(sh * 10), 0, 65535).astype(np.uint16)

    p = len(dst)
    raw = encode_container(
        {
            0: [np.array([1, n, p], dtype=np.int32)],
            1: [ids, Arr(xz, 2), height_dm, area, flags],
            2: [start, dst.astype(np.uint32), shared_dm],
        },
        KIND_FIRE,
    )
    gz = gzip_bytes(raw)
    return gz, {"buildings": n, "pairs": p // 2, "links": p, "bytes": len(gz)}


def build(ctx: Context, area_polygon) -> tuple[bytes, dict]:
    from .frame import krovak_to_scene

    b = read_layer(
        ctx.paths.build("03_buildings") / "buildings.gpkg",
        "buildings",
        columns=["building_id", "footprint_m2", "eave_h", "ridge_h"],
    )
    pop = pd.read_csv(
        ctx.paths.build("09_population") / "population.csv", usecols=["building_id", "population"]
    )
    pairs = pd.read_csv(
        ctx.paths.build("04_era_classify") / "adjacency.csv",
        usecols=["building_id", "neighbour_id", "shared_m"],
    )
    geoms = b.geometry.to_numpy()
    cen = shapely.centroid(geoms)
    pts = shapely.get_coordinates(cen)
    keep = shapely.contains_xy(area_polygon, pts[:, 0], pts[:, 1])
    keep &= b["footprint_m2"].to_numpy(dtype=float) >= MIN_AREA_M2
    b, pts = b[keep], pts[keep]
    x, z = krovak_to_scene(pts[:, 0], pts[:, 1])
    ridge = b["ridge_h"].to_numpy(dtype=float)
    h = np.where(np.isnan(ridge), b["eave_h"].to_numpy(dtype=float), ridge)
    popmap = pop.groupby("building_id")["population"].sum()
    res = b["building_id"].map(popmap).fillna(0).to_numpy() > 0
    data, counts = build_bytes(
        b["building_id"].to_numpy(), x, z, h, b["footprint_m2"].to_numpy(dtype=float), res, pairs
    )
    return data, counts
