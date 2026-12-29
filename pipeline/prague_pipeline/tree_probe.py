"""`pp trees`: how much of the city lies under trees, in the surface model and as simulated (user 2026-12-27),
where the two differ most, and what stands near a point.

Both covers are counted in cells of 1 m of the same ground: the area without houses, decks and water. Real:
higher than 2.5 m over the terrain. Simulated: under a drawn crown (a disc of its width).
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import shapely

from . import canopy, trees
from .boundaries import area_polygon
from .context import Context
from .fetch import surface
from .io import read_layer
from .landuse import CLASS_ID, CLASSES
from .pack.frame import scene_to_krovak, to_scene
from .tree_layer import bridge_decks

SQUARE_M = 100
MAP_M = 10  # a pixel of the map


def _discs(x, y, r, west: int, north: int, n: int) -> np.ndarray:
    m = np.zeros((n, n), bool)
    for a, b, q in zip(x, y, r, strict=True):
        c0, c1 = max(0, int(a - q - west)), min(n, int(a + q - west) + 1)
        r0, r1 = max(0, int(north - b - q)), min(n, int(north - b + q) + 1)
        if c0 < c1 and r0 < r1:
            dx = west + np.arange(c0, c1) + 0.5 - a
            dy = north - np.arange(r0, r1) - 0.5 - b
            m[r0:r1, c0:c1] |= dy[:, None] ** 2 + dx[None, :] ** 2 <= q * q
    return m


def _load(ctx: Context) -> tuple[np.ndarray, ...]:
    t = read_layer(ctx.paths.build("07_landuse") / "landuse.gpkg", "trees")
    p = shapely.get_coordinates(t.geometry.to_numpy())
    h = t["height_m"].to_numpy(dtype=float)
    wide = t["crown_m"].to_numpy(dtype=float) if "crown_m" in t else h * np.where(t["kind"] == 1, 0.38, 0.5)
    return p[:, 0], p[:, 1], h, wide, t


def cover(ctx: Context, out: Path | None) -> int:
    area = area_polygon(ctx)
    x, y, _, wide, _ = _load(ctx)
    houses = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings").geometry.to_numpy()
    g = read_layer(ctx.paths.build("07_landuse") / "landuse.gpkg", "landuse")
    g = g[g["ground"]]
    shapes, cls = g.geometry.to_numpy(), g["class_id"].to_numpy()
    solid = np.concatenate([houses, bridge_decks(ctx)])
    keep_out = np.concatenate(
        [
            shapely.buffer(solid, trees.HOUSE_M, 2),
            shapely.buffer(shapes[cls == CLASS_ID["water"]], -trees.SHORE_M, 2),
        ]
    )
    keep_out = keep_out[~shapely.is_empty(keep_out)]
    index = shapely.STRtree(keep_out)
    chunks = trees.heights(ctx, area)
    n, k = surface.CHUNK_M, SQUARE_M
    ctree = shapely.STRtree(shapes)
    outside = np.array([area.envelope.buffer(3000).difference(area)], dtype=object)
    otree = shapely.STRtree(outside)
    by_class = np.zeros((len(CLASSES) + 8, 3))
    squares, pictures = [], {}
    for (w, s), h8 in chunks.items():
        ground = ~trees._mask(keep_out, index, w, s, n, 0) & ~trees._mask(outside, otree, w, s, n, 0)
        real = (canopy.smooth(canopy.leafy(h8.astype(np.float32) * surface.STEP_M)) >= canopy.LOW_M) & ground
        near = (x > w - 15) & (x < w + n + 15) & (y > s - 15) & (y < s + n + 15)
        sim = _discs(x[near], y[near], wide[near] / 2, w, s + n, n) & ground
        kind = np.zeros((n, n), np.uint8)
        from .pack.raster import fill

        for i in ctree.query(shapely.box(w, s, w + n, s + n), predicate="intersects"):
            q = shapely.transform(shapes[i], lambda c: np.column_stack([c[:, 0], -c[:, 1]]))
            fill(kind, q, int(cls[i]), w, -(s + n), 1.0)
        for j, m in enumerate((ground, real, sim)):
            by_class[:, j] += np.bincount(kind[m], minlength=len(by_class))[: len(by_class)]
        block = [
            m.reshape(n // k, k, n // k, k).sum(axis=(1, 3))
            for m in (ground, real, sim, real & ~sim, sim & ~real)
        ]
        r, c = np.nonzero(block[0] > 0.2 * k * k)
        squares.append(np.column_stack([w + (c + 0.5) * k, s + n - (r + 0.5) * k, *(b[r, c] for b in block)]))
        pictures[w, s] = [
            m.reshape(n // MAP_M, MAP_M, n // MAP_M, MAP_M).mean(axis=(1, 3)) for m in (ground, real, sim)
        ]
    q = np.concatenate(squares)
    tot = by_class.sum(axis=0)
    p = to_scene(shapely.points(q[:, 0], q[:, 1]))
    q[:, 0], q[:, 1] = shapely.get_x(p), shapely.get_y(p)
    real, sim = q[:, 3] / q[:, 2], q[:, 4] / q[:, 2]
    doc = {
        "trees": len(x),
        "ground_km2": round(tot[0] / 1e6, 2),
        "real_share": round(tot[1] / tot[0], 4),
        "simulated_share": round(tot[2] / tot[0], 4),
        "real_covered_in_sim": round(1 - q[:, 5].sum() / tot[1], 4),
        "sim_not_real_share": round(q[:, 6].sum() / tot[0], 4),
        "squares_off_by_over_20_points": int((np.abs(real - sim) > 0.2).sum()),
        "squares": len(q),
        "by_class": {
            CLASSES[i]: [round(v[0] / 1e6, 2), round(v[1] / v[0], 3), round(v[2] / v[0], 3)]
            for i, v in enumerate(by_class)
            if i in CLASSES and v[0] > 1e5
        },
        "worst_missing": [
            [round(q[i, 0]), round(q[i, 1]), round(real[i], 2), round(sim[i], 2)]
            for i in np.argsort(-(q[:, 5] - q[:, 6]))[:25]
        ],
    }
    print(json.dumps(doc, indent=1, ensure_ascii=False))
    if out:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.with_suffix(".json").write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
        _picture(pictures, out.with_suffix(".png"))
    return 0


def _picture(parts: dict, path: Path) -> None:
    """Real cover (left) and simulated (right), side by side, 10 m a pixel."""
    import imagecodecs

    n = surface.CHUNK_M // MAP_M
    ws, ss = sorted({w for w, _ in parts}), sorted({s for _, s in parts})
    side = np.full(
        ((ss[-1] - ss[0]) // surface.CHUNK_M * n + n, (ws[-1] - ws[0]) // surface.CHUNK_M * n + n, 3),
        255,
        np.uint8,
    )
    both = [side.copy(), side.copy()]
    for (w, s), (ground, real, sim) in parts.items():
        r, c = (ss[-1] - s) // surface.CHUNK_M * n, (w - ws[0]) // surface.CHUNK_M * n
        for img, m in zip(both, (real, sim), strict=True):
            t = np.clip(m / np.maximum(ground, 0.05), 0, 1)[..., None]
            rgb = np.array([232, 228, 218]) * (1 - t) + np.array([22, 92, 40]) * t
            rgb = np.where(ground[..., None] > 0.02, rgb, 255)
            img[r : r + n, c : c + n] = rgb.astype(np.uint8)
    gap = np.full((side.shape[0], 12, 3), 255, np.uint8)
    path.write_bytes(imagecodecs.png_encode(np.concatenate([both[0], gap, both[1]], axis=1)))


def near(ctx: Context, point: str, radius: float) -> int:
    at = [float(v) for v in point.split(",")]
    x, y, h, wide, t = _load(ctx)
    e, n = scene_to_krovak(np.array([at[0]]), np.array([at[1]]))
    d = np.hypot(x - e[0], y - n[0])
    i = np.flatnonzero(d <= radius)
    i = i[np.argsort(d[i])][:40]
    p = to_scene(shapely.points(x[i], y[i]))
    from .tree_kinds import KINDS

    for k, q in zip(i, p, strict=True):
        name = KINDS[int(t["kind"].iloc[k])] if "crown_m" in t else t["kind"].iloc[k]
        print(
            f"{q.x:8.1f} {q.y:8.1f}  {h[k]:5.1f} m high {wide[k]:5.1f} m wide  {name}  {t['source'].iloc[k]}"
        )
    return 0


def crowns_near(ctx: Context, points: str) -> int:
    """One square of the surface model round each scene point "x,z;x,z": the crowns found, their cover."""
    n = surface.CHUNK_M
    for q in points.split(";"):
        at = [float(v) for v in q.split(",")]
        e, k = scene_to_krovak(np.array([at[0]]), np.array([at[1]]))
        chunks = trees.heights(ctx, shapely.box(e[0] - 1, k[0] - 1, e[0] + 1, k[0] + 1))
        for (w, s), h8 in chunks.items():
            h = h8.astype(np.float32) * surface.STEP_M
            c = canopy.crowns(h, w, s + n, np.empty((0, 2)))
            real = canopy.smooth(canopy.leafy(h)) >= canopy.LOW_M
            sim = _discs(c.x, c.y, c.width / 2, w, s + n, n)
            print(
                f"{q}: {len(c.x)} crowns, real {real.mean():.3f}, simulated {sim.mean():.3f}, "
                f"of the real {(real & sim).sum() / real.sum():.3f}, over {(sim & ~real).mean():.3f}, "
                f"width {np.percentile(c.width, [5, 50, 95]).round(1).tolist()}"
            )
    return 0


def trial(ctx: Context) -> int:
    """The trees as stage 07 would make them now, counted but not written."""
    import geopandas as gpd

    from . import osm, tree_layer
    from .boundaries import area_bbox
    from .fetch.arcgis import paged_transport
    from .fetch.common import ensure
    from .fetch.sources import ipr_trees

    clip = area_polygon(ctx).buffer(100.0)
    pts = ensure(ctx, "ipr_trees", ipr_trees(area_bbox(ctx, 100.0)), transport=paged_transport)
    g = gpd.GeoDataFrame(read_layer(ctx.paths.build("07_landuse") / "landuse.gpkg", "landuse"))
    _, counts = tree_layer.collect(ctx, osm.fetch(ctx), pts, g[g["ground"]], clip)
    print(json.dumps(counts, indent=1, ensure_ascii=False))
    return 0
