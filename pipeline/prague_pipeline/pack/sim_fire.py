"""fire.bin.gz (kind 6): buildings and their shared walls, the fire spread model's input, with each
building's simplified outline (flames at its windows, scaffolding, evacuation doors; M6b Part 4) and the
people in it (residents from 09, workers and visitors at the weekday peak from floor area by use,
data/curated/occupancy.yaml).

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
BUDGET_BYTES = 900 * 1024
VERSION = 2
# Outlines: the outer ring, simplified until it has at most MAX_VERTS corners (from SIMPLIFY_M, the
# tolerance growing by SIMPLIFY_GROW), in decimetres from the centroid (i16: ±3.2 km).
MAX_VERTS = 12
SIMPLIFY_M = 0.5
SIMPLIFY_GROW = 1.6


def outline_rings(geoms_scene: np.ndarray, x: np.ndarray, z: np.ndarray) -> list[np.ndarray]:
    """Per building (polygons already in the scene frame): its outer ring, at most MAX_VERTS corners
    without the closing one, counter-clockwise in (x, z) (outward normal of edge (dx, dz) is (dz, -dx)),
    relative to (x, z)."""
    out: list[np.ndarray] = []
    for g, cx, cz in zip(geoms_scene, x, z, strict=True):
        if g is None or g.is_empty:
            out.append(np.zeros((0, 2)))
            continue
        if g.geom_type == "MultiPolygon":
            g = max(g.geoms, key=lambda p: p.area)
        ring = shapely.Polygon(g.exterior)
        tol = SIMPLIFY_M
        r = ring
        for _ in range(12):
            r = shapely.simplify(ring, tol, preserve_topology=True)
            if len(r.exterior.coords) - 1 <= MAX_VERTS:
                break
            tol *= SIMPLIFY_GROW
        c = np.asarray(r.exterior.coords)[:-1]
        if len(c) > MAX_VERTS:  # still too many (a very ragged ring): its oriented box
            c = np.asarray(ring.minimum_rotated_rectangle.exterior.coords)[:-1]
        xs, zs = c[:, 0], c[:, 1]
        if np.sum(xs * np.roll(zs, -1) - np.roll(xs, -1) * zs) < 0:
            c = c[::-1]
        out.append(c - np.array([cx, cz]))
    return out


def build_bytes(
    ids: np.ndarray,
    x: np.ndarray,
    z: np.ndarray,
    height_m: np.ndarray,
    area_m2: np.ndarray,
    residential: np.ndarray,
    pairs: pd.DataFrame,
    outlines: list[np.ndarray] | None = None,
    residents: np.ndarray | None = None,
    workers: np.ndarray | None = None,
    profile: np.ndarray | None = None,
    profiles: np.ndarray | None = None,
) -> tuple[bytes, dict]:
    """Encode buildings (already filtered, any order; sorted here by id), `pairs`
    (building_id, neighbour_id, shared_m; either or both directions, deduplicated here), and per
    building its outline (relative to its centroid, metres), residents, workers at the weekday peak and
    their profile code (occupancy.PROFILES), and the profile table (occupancy.profile_table)."""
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
    rings = [outlines[i] for i in order] if outlines is not None else [np.zeros((0, 2))] * n
    ostart = np.zeros(n + 1, dtype=np.uint32)
    ostart[1:] = np.cumsum([len(r) for r in rings])
    oxz = (
        np.clip(np.round(np.concatenate(rings) * 10), -32767, 32767).astype(np.int16).ravel()
        if ostart[-1]
        else np.zeros(0, dtype=np.int16)
    )

    def u16(a: np.ndarray | None) -> np.ndarray:
        if a is None:
            return np.zeros(n, dtype=np.uint16)
        return np.clip(np.round(np.nan_to_num(np.asarray(a, dtype=float)[order])), 0, 65535).astype(np.uint16)

    prof8 = np.zeros(n, dtype=np.uint8) if profile is None else np.asarray(profile, dtype=np.uint8)[order]
    table = np.zeros(0, dtype=np.uint8) if profiles is None else np.asarray(profiles, dtype=np.uint8)
    raw = encode_container(
        {
            0: [np.array([VERSION, n, p], dtype=np.int32)],
            1: [ids, Arr(xz, 2), height_dm, area, flags],
            2: [start, dst.astype(np.uint32), shared_dm],
            3: [ostart, oxz],
            4: [u16(residents), u16(workers), prof8],
            5: [table],
        },
        KIND_FIRE,
    )
    gz = gzip_bytes(raw)
    return gz, {
        "buildings": n,
        "pairs": p // 2,
        "links": p,
        "outline_verts": int(ostart[-1]),
        "residents": int(u16(residents).sum()),
        "workers": int(u16(workers).sum()),
        "bytes": len(gz),
    }


def build(ctx: Context, area_polygon) -> tuple[bytes, dict]:
    from . import occupancy
    from .classes import use_classes
    from .frame import krovak_to_scene

    b = read_layer(
        ctx.paths.build("03_buildings") / "buildings.gpkg",
        "buildings",
        columns=[
            "building_id",
            "footprint_m2",
            "eave_h",
            "ridge_h",
            "floors",
            "use_code",
            "osm_building",
            "residential",
        ],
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
    residents = b["building_id"].map(popmap).fillna(0).to_numpy(dtype=float)
    res = residents > 0
    gs = shapely.transform(
        b.geometry.to_numpy(), lambda c: np.column_stack(krovak_to_scene(c[:, 0], c[:, 1]))
    )
    rings = outline_rings(gs, x, z)
    params = occupancy.load()
    pois = read_layer(ctx.paths.build("08_pois") / "pois.gpkg", "pois", columns=["building_id", "category"])
    use, _ = use_classes(b, pois)
    fp = b["footprint_m2"].to_numpy(dtype=float)
    workers, prof = occupancy.workers_at_peak(
        use,
        b.get("osm_building"),
        fp,
        b["eave_h"].to_numpy(dtype=float),
        b["floors"].to_numpy(dtype=float),
        params,
    )
    data, counts = build_bytes(
        b["building_id"].to_numpy(),
        x,
        z,
        h,
        fp,
        res,
        pairs,
        rings,
        residents,
        workers,
        prof,
        occupancy.profile_table(params[1]),
    )
    return data, counts
