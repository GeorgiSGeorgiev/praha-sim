"""Curated corrections to the terrain grid (data/curated/dem_patches.yaml).

DMR 5G was surveyed 2009–2013 and still holds building sites of that time (the Blanka pit on
Letenská pláň). A patch raises the ground inside its polygon to a plane fitted to the ground around
it, never lowers it, and fades in from the polygon edge so the rim stays where it was.
"""

from __future__ import annotations

import numpy as np
import shapely
import yaml

from .areas import DATA_CURATED
from .crs import wgs84_to_5514

PATCH_FILE = "dem_patches.yaml"
RIM_QUANTILE = 0.25  # the plane ignores the lowest quarter of the ring (a hollow on the rim)


def load_patches(directory=DATA_CURATED) -> list[dict]:
    path = directory / PATCH_FILE
    if not path.exists():
        return []
    return yaml.safe_load(path.read_text(encoding="utf-8")) or []


def _polygon_5514(rec: dict) -> shapely.Polygon:
    lon, lat = np.array(rec["polygon"], dtype=float).T
    e, n = wgs84_to_5514().transform(lon, lat)
    return shapely.Polygon(np.column_stack([e, n]))


def fill_to_rim_plane(
    grid, poly: shapely.Polygon, ring_m: float, feather_m: float, level: bool = False
) -> int:
    """Raise grid cells inside `poly` towards the rim plane in place (`level`: spoil heaps are cut down
    to it too); returns the cells changed."""
    rows, cols = grid.data.shape
    e0, s0, e1, n0 = poly.buffer(ring_m).bounds
    c0 = max(int((e0 - grid.origin_e) / grid.cell), 0)
    c1 = min(int((e1 - grid.origin_e) / grid.cell) + 1, cols)
    r0 = max(int((grid.origin_n - n0) / grid.cell), 0)
    r1 = min(int((grid.origin_n - s0) / grid.cell) + 1, rows)
    if c0 >= c1 or r0 >= r1:
        return 0
    cc, rr = np.meshgrid(np.arange(c0, c1), np.arange(r0, r1))
    e = grid.origin_e + (cc + 0.5) * grid.cell
    n = grid.origin_n - (rr + 0.5) * grid.cell
    block = grid.data[r0:r1, c0:c1]
    inside = shapely.contains_xy(poly, e, n)
    dist = shapely.distance(poly.exterior, shapely.points(e, n))
    ring = ~inside & (dist <= ring_m) & np.isfinite(block)
    if ring.sum() < 3 or not inside.any():
        return 0
    h = block[ring]
    keep = h >= np.quantile(h, RIM_QUANTILE)
    a = np.column_stack([np.ones(keep.sum()), e[ring][keep], n[ring][keep]])
    coef = np.linalg.lstsq(a, h[keep], rcond=None)[0]
    plane = coef[0] + coef[1] * e + coef[2] * n
    w = np.clip(dist / max(feather_m, 1e-6), 0.0, 1.0) * inside
    delta = plane - block
    if not level:
        delta = np.maximum(delta, 0.0)
    lift = np.where(np.isfinite(delta), w * delta, 0.0)
    block += lift.astype(block.dtype)
    return int((np.abs(lift) > 0.01).sum())


def level_to_height(grid, poly: shapely.Polygon, height: float) -> int:
    """The ground inside `poly` at one known height: the floor of a gateway the survey has no points on."""
    rows, cols = grid.data.shape
    e0, s0, e1, n0 = poly.bounds
    cc, rr = np.meshgrid(
        np.arange(
            max(int((e0 - grid.origin_e) / grid.cell), 0),
            min(int((e1 - grid.origin_e) / grid.cell) + 1, cols),
        ),
        np.arange(
            max(int((grid.origin_n - n0) / grid.cell), 0),
            min(int((grid.origin_n - s0) / grid.cell) + 1, rows),
        ),
    )
    e = grid.origin_e + (cc + 0.5) * grid.cell
    n = grid.origin_n - (rr + 0.5) * grid.cell
    inside = shapely.contains_xy(poly, e, n)
    grid.data[rr[inside], cc[inside]] = height
    return int(inside.sum())


METHODS = ("fill_to_rim_plane", "level_to_rim_plane", "level_to_height")


def apply(grid, patches: list[dict] | None = None) -> dict[str, int]:
    """Apply every curated patch that overlaps the grid; returns cells raised per patch id."""
    patches = load_patches() if patches is None else patches
    w, s, e, n = grid.bounds
    frame = shapely.box(w, s, e, n)
    done: dict[str, int] = {}
    for rec in patches:
        if rec.get("method") not in METHODS:
            raise ValueError(f"{rec.get('id')}: unknown DEM patch method {rec.get('method')!r}")
        poly = _polygon_5514(rec)
        if not poly.intersects(frame):
            continue
        if rec["method"] == "level_to_height":
            done[rec["id"]] = level_to_height(grid, poly, float(rec["height_m"]))
            continue
        done[rec["id"]] = fill_to_rim_plane(
            grid, poly, float(rec["ring_m"]), float(rec["feather_m"]), rec["method"] == "level_to_rim_plane"
        )
    return done
