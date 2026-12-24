"""greens.json: what grows and stands low in gardens, for the renderer (web render/tiles/greens.ts).

- vines: planted rows over every OSM vineyard (user 2026-12-23: "can you make the vineyards more 3D?");
  rows run along the slope's contour, ROW_M apart (typical Czech spacing; estimate);
- hedges and flower strips round the lawns of the formal gardens (data/curated/formal_gardens.yaml);
- figures: OSM artworks inside those gardens, plain figures on pedestals (no copy of the real sculptures);
- fountains: OSM fountains in the open, a basin with a jet (sizes are estimates); on steep ground (the
  castle's south slope) a wall fountain on a small terrace, given by the bearing it faces.
"""

from __future__ import annotations

import numpy as np
import shapely

from .. import osm
from ..boundaries import area_bbox
from ..context import Context
from ..era.build import load_curated
from ..io import read_layer
from ..pack.frame import to_scene
from ..pack.grading import sample_dem

VERSION = 1
ROW_M = 1.9
VINE_EDGE_M = 1.0
MIN_ROW_M = 3.0
PATH_CLS = 10  # footways, paths and steps
KERB_M = 0.45  # a hedge's middle from the lawn's edge
FLOWER_IN_M = 1.5  # a flower strip's middle from the lawn's edge
FLOWER_FACE_M2 = (40.0, 900.0)  # lawns this big get a flower strip
MIN_FACE_M2 = 14.0
FIGURE_CLEAR_M = 1.0
WALLS = "barrier IN ('wall','city_wall','retaining_wall','fence','hedge')"
WALL_HALF_M = 0.4  # half of a drawn wall, and a hand of air
BASIN_MIN_M = 0.9  # a round basin with less room than this stands against the wall instead
WALL_FOUNTAIN_M = 1.4  # its middle from the wall's face (web greens-look.ts wallFountainGeometry)
FOUNTAIN_R_M = 1.8  # a mapped point: estimate
STEEP_M = 0.7  # ground falling more than this across a small fountain: it stands in a wall on a terrace
VINE_CLEAR_M = 3.5
VINE_PATH_M = 0.95  # a row's middle from the edge of a path: half a vine, and an elbow's room
VINE_WALL_M = 1.0


def vine_rows(poly, dem, keep=None) -> list[list[float]]:
    """Straight rows inside a vineyard along the contour of its mean slope: [x0, z0, x1, z1]; `keep`: ground
    left free (paths, walls)."""
    inner = shapely.buffer(poly, -VINE_EDGE_M)
    out: list[list[float]] = []
    for part in shapely.get_parts(inner):
        if part.is_empty or part.area < 20:
            continue
        x0, z0, x1, z1 = part.bounds
        gx, gz = np.meshgrid(np.linspace(x0, x1, 12), np.linspace(z0, z1, 12))
        h = sample_dem(dem, gx.ravel(), gz.ravel())
        ok = np.isfinite(h)
        a = np.column_stack([gx.ravel(), gz.ravel(), np.ones(gx.size)])[ok]
        g = np.linalg.lstsq(a, h[ok], rcond=None)[0][:2] if ok.sum() > 3 else np.array([0.0, 1.0])
        if np.hypot(*g) < 0.03:  # level ground: along the longer side
            r = shapely.get_coordinates(shapely.minimum_rotated_rectangle(part))
            e = np.diff(r[:3], axis=0)
            u = e[int(np.argmax(np.hypot(*e.T)))]
        else:
            u = np.array([-g[1], g[0]])
        u = u / np.hypot(*u)
        n = np.array([-u[1], u[0]])
        c = shapely.get_coordinates(part)
        s, t = c @ u, c @ n
        room = shapely.difference(part, keep) if keep is not None else part
        shapely.prepare(room)
        for v in np.arange(t.min() + ROW_M / 2, t.max(), ROW_M):
            row = shapely.LineString([u * (s.min() - 1) + n * v, u * (s.max() + 1) + n * v])
            for q in shapely.get_parts(shapely.intersection(row, room)):
                if q.geom_type == "LineString" and q.length >= MIN_ROW_M:
                    out.append([round(float(k), 1) for k in shapely.get_coordinates(q).ravel()])
    return out


def facing(p, r: float, dem) -> float | None:
    """The compass bearing (deg) downhill of a small fountain on steep ground, else None."""
    if r > 2.5:
        return None
    a = np.linspace(0, 2 * np.pi, 8, endpoint=False)
    h = sample_dem(dem, p.x + 1.8 * np.sin(a), p.y - 1.8 * np.cos(a))
    if not np.isfinite(h).all() or np.ptp(h) < STEEP_M:
        return None
    return round(float(np.degrees(np.arctan2(-(h @ np.sin(a)), -(h @ np.cos(a)))) % 360), 1)


def place(p, r: float, dem, solid: np.ndarray, tree) -> list[float] | None:
    """[x, z, radius] of a round basin clear of the walls and houses `solid`, [x, z, radius, bearing] of a
    wall fountain where it stands at one or on steep ground, or None where neither fits (user
    2026-12-23: a garden wall ran through a basin in Valdštejnská)."""
    near = tree.query(p, predicate="dwithin", distance=r + 1.0)
    d = shapely.distance(solid[near], p) if len(near) else np.array([np.inf])
    if d.min() < WALL_HALF_M + BASIN_MIN_M or (az := facing(p, r, dem)) is None:
        room = float(d.min()) - WALL_HALF_M
        if room >= min(r, max(BASIN_MIN_M, 0.45 * r)):
            return [round(p.x, 1), round(p.y, 1), round(min(r, room), 1)]
        if r > 2.5:
            return None
        foot = shapely.get_coordinates(shapely.shortest_line(solid[near[int(np.argmin(d))]], p))
        n = foot[1] - foot[0]
        if np.hypot(*n) < 0.05:
            return None
        n = n / np.hypot(*n)
        x, z = foot[0] + n * (WALL_HALF_M + WALL_FOUNTAIN_M)
        p = shapely.Point(x, z)
        az = round(float(np.degrees(np.arctan2(n[0], -n[1])) % 360), 1)
        others = tree.query(p, predicate="dwithin", distance=1.0)
        if len(others):
            return None
    return [round(p.x, 1), round(p.y, 1), round(r, 1), az]


def _ring(poly, inset: float) -> list[list[float]]:
    out = []
    for p in shapely.get_parts(shapely.buffer(poly, -inset, join_style="mitre")):
        if p.is_empty or p.area < 2:
            continue
        c = shapely.get_coordinates(shapely.simplify(shapely.LineString(p.exterior.coords), 0.25))
        out.append([round(float(k), 1) for k in c.ravel()])
    return out


def fountain_shapes(ctx: Context) -> np.ndarray:
    """OSM fountains, points and outlines, in the scene frame."""
    pbf, bbox = osm.fetch(ctx), area_bbox(ctx)
    layers = [osm.read(pbf, n, bbox, "amenity='fountain'") for n in ("points", "multipolygons")]
    return np.concatenate([to_scene(q.geometry.to_numpy()) for q in layers])


def lawns(garden, blocked) -> list:
    """The lawns of a garden: what paths, buildings and water leave of it."""
    rest = shapely.difference(garden, blocked)
    # (opened: slivers between a path and a wall are no beds)
    rest = shapely.buffer(shapely.buffer(rest, -0.8), 0.8, join_style="mitre")
    return [p for p in shapely.get_parts(rest) if p.geom_type == "Polygon" and p.area >= MIN_FACE_M2]


def build(ctx: Context, dem, footprints: np.ndarray) -> tuple[dict, dict]:
    pbf = osm.fetch(ctx)
    bbox = area_bbox(ctx)
    areas = osm.read(
        pbf, "multipolygons", bbox, "leisure IN ('garden','park') OR landuse='vineyard' OR amenity='fountain'"
    )
    geoms = to_scene(areas.geometry.to_numpy())
    pts = osm.read(pbf, "points", bbox, "tourism='artwork' OR amenity='fountain'")
    pg = to_scene(pts.geometry.to_numpy())
    tree_fp = shapely.STRtree(footprints)
    ways = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "ways")
    wg = to_scene(ways.geometry.to_numpy())
    width = ways["width_m"].to_numpy(dtype=float)
    tree_w = shapely.STRtree(wg)
    fences = osm.read(pbf, "lines", bbox, WALLS)
    fence = to_scene(fences.geometry.to_numpy())
    vines: list[list[float]] = []
    vy = (areas["landuse"] == "vineyard").to_numpy()
    wet = [
        *pg[(pts["amenity"] == "fountain").to_numpy()],
        *geoms[(areas["amenity"] == "fountain").to_numpy()],
    ]
    basins = shapely.union_all(shapely.buffer(np.array(wet, dtype=object), VINE_CLEAR_M)) if wet else None
    for g in geoms[vy]:
        if basins is not None:
            g = shapely.difference(g, basins)
        inside = footprints[tree_fp.query(g, predicate="intersects")]
        near = tree_w.query(g, predicate="dwithin", distance=8.0)
        free = [
            *shapely.buffer(wg[near], np.maximum(np.nan_to_num(width[near], nan=2.0), 1.5) / 2 + VINE_PATH_M),
            *shapely.buffer(fence[shapely.dwithin(fence, g, 2.0)], VINE_WALL_M),
            *inside,
        ]
        vines += vine_rows(g, dem, shapely.union_all(free) if free else None)

    art = (pts["tourism"] == "artwork").to_numpy()
    by_id = {str(i): k for k, i in enumerate(areas["osm_id"])}
    hedges, flowers, figures, missing = [], [], [], []
    for rec in load_curated("formal_gardens"):
        for oid in rec["osm"]:
            k = by_id.get(oid)
            if k is None:
                missing.append(oid)
                continue
            g = shapely.make_valid(geoms[k])
            near = tree_w.query(g, predicate="dwithin", distance=4.0)
            inside = footprints[tree_fp.query(g, predicate="intersects")]
            water = geoms[(areas["amenity"] == "fountain").to_numpy()]
            blocked = shapely.union_all(
                [
                    *shapely.buffer(wg[near], np.maximum(width[near], 1.5) / 2 + 0.3, cap_style="flat"),
                    *shapely.buffer(inside, 1.0),
                    *shapely.buffer(water[shapely.intersects(water, g)], 1.0),
                ]
            )
            for face in lawns(shapely.buffer(g, -0.8), blocked):
                hedges += [[rec["hedge_m"], *r] for r in _ring(face, KERB_M)]
                if rec.get("flowers") and FLOWER_FACE_M2[0] < face.area < FLOWER_FACE_M2[1]:
                    flowers += _ring(face, FLOWER_IN_M)
            for p in pg[art & shapely.contains(g, pg)]:
                hit = footprints[tree_fp.query(p, predicate="dwithin", distance=FIGURE_CLEAR_M)]
                if not len(hit):
                    figures.append([round(p.x, 1), round(p.y, 1)])
    fountains = []
    for p in pg[(pts["amenity"] == "fountain").to_numpy()]:
        fountains.append((p, FOUNTAIN_R_M))
    for g in geoms[(areas["amenity"] == "fountain").to_numpy()]:
        fountains.append((shapely.centroid(g), float(np.clip(np.sqrt(g.area / np.pi), 1.0, 12.0))))
    keep: list[tuple] = []
    for p, r in sorted(fountains, key=lambda f: -f[1]):
        if len(tree_fp.query(p, predicate="dwithin", distance=0.5)):
            continue  # inside a building (or in its wall)
        w = tree_w.query(p, predicate="dwithin", distance=5.0)
        street = ways["highway"].isin(["primary", "secondary", "tertiary", "residential"]).to_numpy()[w]
        if (shapely.distance(wg[w], p)[street] < width[w][street] / 2).any():
            continue
        if all(p.distance(q) > r + s for q, s in keep):
            keep.append((p, r))
    solid = np.concatenate([footprints, fence])
    solid_tree = shapely.STRtree(solid)
    placed = [q for p, r in keep if (q := place(p, r, dem, solid, solid_tree)) is not None]
    doc = {
        "version": VERSION,
        "vines": vines,
        "hedges": hedges,
        "flowers": flowers,
        "figures": figures,
        "fountains": placed,
    }

    def metres(rows, skip=0):
        return round(
            sum(float(np.hypot(*np.diff(np.reshape(r[skip:], (-1, 2)), axis=0).T).sum()) for r in rows)
        )

    return doc, {
        "vine_rows": len(vines),
        "vine_m": metres(vines),
        "hedge_m": metres(hedges, 1),
        "flower_m": metres(flowers),
        "figures": len(figures),
        "fountains": len(placed),
        "wall_fountains": sum(len(q) > 3 for q in placed),
        "fountains_without_room": len(keep) - len(placed),
        "gardens_not_found": missing,
    }
