"""Historic and garden walls (M3 follow-up, user item 6): Prague Castle, Vyšehrad, the Hunger Wall,
the Baroque bastions and the city's other mapped walls, drawn as low solids on the terrain.

Source: OSM `barrier=city_wall`, `historic=citywalls|city_wall|fortification` (lines, and the outline
of walls mapped as areas) and `barrier=wall` (lines). They join the packed lines as kind 4, with
the per-line fields reused (docs/schemas.md): `cls` = wall height in ¼ m, `width` = thickness in
¼ m. Heights come from the OSM `height` tag; otherwise CITY_WALL_H for city walls and
fortifications and WALL_H for other walls (estimates).
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely
from pyproj import Transformer

from .. import osm
from ..context import Context
from ..era.build import load_curated
from ..io import read_layer
from .frame import to_scene

KIND_WALL = 4
_TO_KROVAK = Transformer.from_crs(4326, 5514, always_xy=True)
CITY_WALL_H = 8.0  # m, estimate for fortification walls without a height tag
CITY_WALL_T = 2.0  # m thick
WALL_H = 2.2  # m, estimate for garden and boundary walls
WALL_T = 0.5
GARDEN_WALL_H = 4.5  # m, estimate for walls bounding a named garden or park (Wallenstein Garden)
GARDEN_WALL_T = 0.8
GARDEN_NEAR_M = 10.0
MAX_H = 60.0
MIN_LEN_M = 4.0
DTM_FENCES = (1, 3, 5)  # fetch/dtm.py: plot fence, wall, edge of a wall
DTM_NEAR_M = 2.5
DTM_SHARE = 0.5  # this much of a wall beside mapped ones: it is the same wall
CITY_WHERE = "barrier = 'city_wall' OR historic IN ('citywalls','city_wall','fortification')"


def _height(v) -> float | None:
    try:
        h = float(str(v).replace("m", "").replace(",", ".").strip())
    except (TypeError, ValueError):
        return None
    return h if 0.5 <= h <= MAX_H else None


def not_in_the_technical_map(geoms: np.ndarray, keep: np.ndarray, fences: np.ndarray) -> np.ndarray:
    """Which walls to draw here. The technical map has the city's fences and walls surveyed, and the gardens
    draw them (17_gardens): a wall OSM has along the same line stood there twice, or as a short brown piece
    ending in the grass (user 2026-12-29). `keep`: walls that stay in any case."""
    stay = keep.copy()
    if not len(fences) or not len(geoms):
        return np.ones(len(geoms), bool)
    wi, fi = shapely.STRtree(fences).query(geoms, predicate="dwithin", distance=DTM_NEAR_M)
    for i in np.unique(wi[~keep[wi]]):
        near = shapely.union_all(shapely.buffer(fences[fi[wi == i]], DTM_NEAR_M, quad_segs=2))
        stay[i] = shapely.length(shapely.intersection(geoms[i], near)) < DTM_SHARE * shapely.length(geoms[i])
    alone = np.ones(len(geoms), bool)
    alone[wi] = False
    return stay | alone


def _mapped_fences(ctx: Context) -> np.ndarray:
    f = ctx.paths.build("16_plots") / "plots.gpkg"
    if not f.exists():
        return np.array([], dtype=object)
    d = read_layer(f, "lines")
    return d.geometry[d["kind"].isin(DTM_FENCES)].to_numpy()


def read_walls(ctx: Context, bbox_5514: tuple[float, float, float, float]) -> pd.DataFrame:
    """Walls as packed-line rows (scene frame), kind 4."""
    pbf = osm.fetch(ctx)
    lines = osm.read(pbf, "lines", bbox_5514, f"{CITY_WHERE} OR barrier = 'wall'")
    # walls mapped as closed areas too (the Wallenstein Garden wall along Letenská), as their outline
    areas = osm.read(pbf, "multipolygons", bbox_5514, f"{CITY_WHERE} OR barrier = 'wall'")
    gardens = osm.read(pbf, "multipolygons", bbox_5514, "leisure IN ('garden','park') AND name IS NOT NULL")
    near_garden = (
        shapely.STRtree(shapely.boundary(gardens.geometry.to_numpy()).tolist()) if len(gardens) else None
    )
    rows = []
    for df, area in ((lines, False), (areas, True)):
        for _, r in df.iterrows():
            g = r.geometry
            if g is None or g.is_empty:
                continue
            city = r.get("barrier") == "city_wall" or r.get("historic") in (
                "citywalls",
                "city_wall",
                "fortification",
            )
            garden = (
                not city
                and near_garden is not None
                and len(near_garden.query(g, predicate="dwithin", distance=GARDEN_NEAR_M)) > 0
            )
            h = _height(r.get("height")) or (CITY_WALL_H if city else GARDEN_WALL_H if garden else WALL_H)
            thick = CITY_WALL_T if city else GARDEN_WALL_T if garden else WALL_T
            parts = shapely.get_parts(shapely.boundary(g) if area else g)
            for p in parts:
                for q in shapely.get_parts(p):  # boundaries of multipolygons are multilinestrings
                    if q.geom_type == "LineString" and q.length >= MIN_LEN_M:
                        rows.append((q, h, thick, r["osm_id"], city))
    of_osm = len(rows)
    # walls no map shows, from curated facts (data/curated/garden_walls.yaml)
    x0, y0, x1, y1 = bbox_5514
    for r in load_curated("garden_walls"):
        lat, lon = np.asarray(r["line"], dtype=float).T
        q = shapely.linestrings(np.column_stack(_TO_KROVAK.transform(lon, lat)))
        if shapely.intersects(q, shapely.box(x0, y0, x1, y1)):
            rows.append((q, float(r["height_m"]), float(r["thickness_m"]), r["id"], False))
    if not rows:
        return pd.DataFrame(
            columns=["geometry", "kind", "cls", "width_m", "bridge", "drivable", "portal_start", "portal_end"]
        )
    geoms = to_scene(np.array([r[0] for r in rows], dtype=object))
    # (fortifications, walls round historic gardens and the curated ones have their own height and thickness)
    own = np.array([k >= of_osm or r[4] or r[2] != WALL_T for k, r in enumerate(rows)])
    stay = not_in_the_technical_map(geoms, own, _mapped_fences(ctx))
    ctx.log.info("walls: %d of %d are drawn with the gardens instead", (~stay).sum(), len(stay))
    rows, geoms = [r for r, k in zip(rows, stay, strict=True) if k], geoms[stay]
    h = np.array([r[1] for r in rows])
    return pd.DataFrame(
        {
            "geometry": geoms,
            "kind": KIND_WALL,
            "cls": np.clip(np.round(h * 4), 1, 255).astype(int),
            "width_m": [r[2] for r in rows],
            "bridge": False,
            "drivable": False,
            "portal_start": False,
            "portal_end": False,
            "osm_id": [r[3] for r in rows],
            "city_wall": [r[4] for r in rows],
        }
    )
