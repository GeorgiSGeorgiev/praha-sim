"""Water bodies for rendering: IPR + OSM water polygons, dissolved, split per tile, one level each.

DMR 4G interpolates across the river, so the DEM over water is not the water surface. Each
(body ∩ tile) piece takes a low percentile of the DEM sampled inside it as its level. Weirs
therefore show up as small steps at tile edges at most. This is a documented M2 approximation; a
proper water-surface model comes with the M6 flood work.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..areas import TILE_SIZE
from ..terrain import Grid
from .terrain_tiles import sample_dem

MIN_M2 = 20.0
LEVEL_PERCENTILE = 10
SAMPLE_STEP = 5.0
WATER_CLASS = 14


def bodies(ipr_geoms: np.ndarray, osm_geoms: np.ndarray) -> np.ndarray:
    """Dissolved water polygons (scene frame), exploded into single polygons >= MIN_M2."""
    allg = np.concatenate([np.asarray(ipr_geoms, dtype=object), np.asarray(osm_geoms, dtype=object)])
    if not len(allg):
        return np.empty(0, dtype=object)
    merged = shapely.union_all(shapely.make_valid(allg))
    parts = shapely.get_parts(merged)
    parts = parts[np.isin(shapely.get_type_id(parts), [3])]  # polygons only
    return parts[shapely.area(parts) >= MIN_M2]


def piece_level(dem: Grid, piece) -> float:
    minx, minz, maxx, maxz = shapely.bounds(piece)
    xs = np.arange(minx + SAMPLE_STEP / 2, maxx, SAMPLE_STEP)
    zs = np.arange(minz + SAMPLE_STEP / 2, maxz, SAMPLE_STEP)
    if len(xs) and len(zs):
        gx, gz = np.meshgrid(xs, zs)
        gx, gz = gx.ravel(), gz.ravel()
        inside = shapely.contains_xy(piece, gx, gz)
        if inside.sum() >= 4:
            return float(np.percentile(sample_dem(dem, gx[inside], gz[inside]), LEVEL_PERCENTILE))
    p = shapely.point_on_surface(piece)
    return float(sample_dem(dem, np.array([p.x]), np.array([p.y]))[0])


def split_by_tiles(geoms: np.ndarray, dem: Grid) -> dict[tuple[int, int], list[tuple[object, float]]]:
    """{(tx, tz): [(polygon piece, level m Bpv)]}, pieces clipped to the tile squares."""
    out: dict[tuple[int, int], list[tuple[object, float]]] = {}
    for g in geoms:
        minx, minz, maxx, maxz = shapely.bounds(g)
        for tx in range(int(np.floor(minx / TILE_SIZE)), int(np.floor(maxx / TILE_SIZE)) + 1):
            for tz in range(int(np.floor(minz / TILE_SIZE)), int(np.floor(maxz / TILE_SIZE)) + 1):
                sq = shapely.box(tx * TILE_SIZE, tz * TILE_SIZE, (tx + 1) * TILE_SIZE, (tz + 1) * TILE_SIZE)
                cut = shapely.intersection(g, sq)
                for piece in shapely.get_parts(cut):
                    if piece.geom_type == "Polygon" and piece.area >= MIN_M2:
                        out.setdefault((tx, tz), []).append((piece, piece_level(dem, piece)))
    return out


SUBMERGED_SHARE = 0.6  # a line this much inside the water lies in the river, not on its bank
WALL_SHOW_M = 0.5  # a wall whose top stays this little above the water level is a drowned outline
WALL_KIND = 4  # lines.KIND_WALL (pack/walls.py: cls = height in 1/4 m)


def drop_submerged(lines, pieces: dict, dem: Grid) -> tuple:
    """Drop lines lying mostly in the water that would be drawn under its surface (user, 2026-12-04:
    "structures under the water of Vltava"): ground footways and tracks on jetties and pontoons
    (draped on the DEM, which DMR interpolates across the river) and walls whose top stays below the
    water level of their piece (`split_by_tiles`). River walls that stand out of the water stay.
    Returns (lines, counts)."""
    flat = [pl for ps in pieces.values() for pl in ps]
    if not flat or not len(lines):
        return lines, {"lines": 0, "walls": 0}
    wg = np.array([g for g, _ in flat], dtype=object)
    level = np.array([lv for _, lv in flat])
    geoms = lines["geometry"].to_numpy()
    kind = lines["kind"].to_numpy()
    ground = ~lines["bridge"].to_numpy(dtype=bool) & np.isin(kind, [0, 1])
    wall = kind == WALL_KIND
    tree = shapely.STRtree(wg)
    li, wi = tree.query(geoms, predicate="intersects")
    sel = (ground | wall)[li]
    li, wi = li[sel], wi[sel]
    inside = np.zeros(len(lines))
    top = np.full(len(lines), -np.inf)  # highest wall top above the water it stands in
    if len(li):
        part = shapely.intersection(geoms[li], wg[wi])
        np.add.at(inside, li, shapely.length(part))
        w = wall[li]
        if w.any():
            mid = shapely.line_interpolate_point(part[w], 0.5, normalized=True)
            x, z = shapely.get_x(mid), shapely.get_y(mid)
            ok = np.isfinite(x)
            hi = np.full(len(x), -np.inf)
            if ok.any():
                h = lines["cls"].to_numpy()[li[w]] / 4.0
                hi[ok] = sample_dem(dem, x[ok], z[ok]) + h[ok] - level[wi[w]][ok]
            np.maximum.at(top, li[w], hi)
    share = inside / np.maximum(shapely.length(geoms), 1e-9)
    drop_l = ground & (share > SUBMERGED_SHARE)
    drop_w = wall & (share > SUBMERGED_SHARE) & (top < WALL_SHOW_M)
    drop = drop_l | drop_w
    xz = [[round(g.centroid.x), round(g.centroid.y)] for g in geoms[drop][:12]]
    counts = {"lines": int(drop_l.sum()), "walls": int(drop_w.sum()), "x_z": xz}
    return lines[~drop].reset_index(drop=True), counts
