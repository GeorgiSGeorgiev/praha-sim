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
FOUNTAIN_MAX_M2 = 450.0  # a pond with a jet in it is larger and stays


def bodies(ipr_geoms: np.ndarray, osm_geoms: np.ndarray) -> np.ndarray:
    """Dissolved water polygons (scene frame), exploded into single polygons >= MIN_M2."""
    allg = np.concatenate([np.asarray(ipr_geoms, dtype=object), np.asarray(osm_geoms, dtype=object)])
    if not len(allg):
        return np.empty(0, dtype=object)
    merged = shapely.union_all(shapely.make_valid(allg))
    parts = shapely.get_parts(merged)
    parts = parts[np.isin(shapely.get_type_id(parts), [3])]  # polygons only
    return parts[shapely.area(parts) >= MIN_M2]


def without_fountains(wb: np.ndarray, fountains: np.ndarray) -> np.ndarray:
    """The bodies that are no fountain basin: `props/greens` draws those with their own water, and a second
    sheet at the terrain's level lay over it (user 2026-12-23, the National Museum's fountain)."""
    if not len(wb) or not len(fountains):
        return wb
    near = shapely.STRtree(fountains).query(wb, predicate="dwithin", distance=1.0)[0]
    drop = np.zeros(len(wb), dtype=bool)
    drop[near] = True
    return wb[~(drop & (shapely.area(wb) < FOUNTAIN_MAX_M2))]


def drawn(ctx, dem: Grid) -> dict[tuple[int, int], list[tuple[object, float]]]:
    """The pieces with the levels the tiles are packed with (stages/14_pack.py makes the same)."""
    from ..content.greens import fountain_shapes
    from ..io import read_layer
    from .frame import to_scene

    path = ctx.paths.build("07_landuse") / "landuse.gpkg"
    got = []
    for name in ("landuse", "osm_landuse"):
        a = read_layer(path, name)
        got.append(to_scene(a.geometry[a["class_id"] == WATER_CLASS].to_numpy()))
    return split_by_tiles(without_fountains(bodies(*got), fountain_shapes(ctx)), dem)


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


SHORE_M = 2.5  # a low wall further out in the water than this is no bank wall
LOW_WALL_M = 5.0
WALL_PIECE_M = 2.0


def cut_low_walls(walls, pieces: dict) -> tuple:
    """Low walls end at the shore: a wall drawn on the river bed ran down from the Old Town bridge tower
    into the water like a ramp (user 2026-12-23). City walls and walls over LOW_WALL_M stay whole.
    Returns (walls, metres cut)."""
    flat = [g for ps in pieces.values() for g, _ in ps]
    if not flat or not len(walls):
        return walls, 0
    wet = shapely.buffer(shapely.union_all(np.array(flat, dtype=object), grid_size=0.01), -SHORE_M)
    geoms = walls["geometry"].to_numpy()
    low = ~walls["city_wall"].to_numpy(dtype=bool) & (walls["cls"].to_numpy() < LOW_WALL_M * 4)
    low &= shapely.intersects(geoms, wet)
    if not low.any():
        return walls, 0
    dry = geoms.copy()
    dry[low] = shapely.difference(geoms[low], wet)
    cut = float(shapely.length(geoms[low]).sum() - shapely.length(dry[low]).sum())
    out = walls.assign(geometry=dry).explode("geometry", ignore_index=True)
    g = out["geometry"].to_numpy()
    keep = (shapely.get_type_id(g) == 1) & (shapely.length(g) >= WALL_PIECE_M)
    return out[keep].reset_index(drop=True), round(cut)


SUBMERGED_SHARE = 0.6  # a line this much inside the water lies in the river, not on its bank
GANGWAY_MAX_M = 60.0  # a longer footbridge ending over water is a mapping gap, not a gangway
OFF_SHORE_M = 1.0
JOIN_M = 0.3


def gangways(geoms: np.ndarray, bridge: np.ndarray, foot: np.ndarray, bodies: np.ndarray) -> np.ndarray:
    """Mask of the footbridges leading nowhere: gangways to boats and pontoons, which are not drawn, so
    the bridges hung in the air off the quay (user 2026-12-23, Dvorakovo nabrezi). One end lies over the
    water and no way goes on from it but another gangway or a path on a pontoon (dropped as submerged)."""
    out = np.zeros(len(geoms), dtype=bool)
    if not len(geoms) or not len(bodies):
        return out
    length = shapely.length(geoms)
    tree = shapely.STRtree(bodies)
    li, wi = tree.query(geoms, predicate="intersects")
    wet = np.zeros(len(geoms))
    np.add.at(wet, li, shapely.length(shapely.intersection(geoms[li], bodies[wi])))
    afloat = ~bridge & (wet > SUBMERGED_SHARE * np.maximum(length, 1e-9))
    cand = np.flatnonzero(bridge & foot & (length <= GANGWAY_MAX_M) & (wet > 0))
    ways = shapely.STRtree(geoms)
    ends = {}
    for k in cand.tolist():
        for at in (0, -1):
            p = shapely.get_point(geoms[k], at)
            w = tree.query(p, predicate="within")
            if len(w) and shapely.distance(shapely.boundary(bodies[w]), p).min() > OFF_SHORE_M:
                near = ways.query(p, predicate="dwithin", distance=JOIN_M)
                ends.setdefault(k, []).append(near[near != k])
    while True:  # a gangway may be mapped in pieces: the outer one goes first
        loose = [k for k, e in ends.items() if not out[k] and any((out[n] | afloat[n]).all() for n in e)]
        if not loose:
            return out
        out[loose] = True


WALL_SHOW_M = 0.5  # a wall whose top stays this little above the water level is a drowned outline
WALL_KIND = 4  # lines.KIND_WALL (pack/walls.py: cls = height in 1/4 m)


def loose_ways(ways, geoms: np.ndarray, bodies: np.ndarray) -> np.ndarray:
    """`gangways` over the mapped ways (06_roads `ways`, `geoms` in the scene frame)."""
    bridge = ways["bridge"].fillna(False).to_numpy(dtype=bool)
    return gangways(geoms, bridge, ~ways["drivable"].to_numpy(dtype=bool), bodies)


def _longest(parts: np.ndarray) -> np.ndarray:
    """The longest line of each cut (a wall may enter the water twice, or only touch it: None)."""
    out = np.full(len(parts), None, dtype=object)
    for i, g in enumerate(parts):
        lines = [q for q in shapely.get_parts(g) if q.geom_type == "LineString"]
        out[i] = max(lines, key=shapely.length, default=None)
    return out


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
            mid = shapely.line_interpolate_point(_longest(part[w]), 0.5, normalized=True)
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
