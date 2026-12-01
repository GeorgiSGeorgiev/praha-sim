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

from .. import osm
from ..context import Context
from .frame import to_scene

KIND_WALL = 4
CITY_WALL_H = 8.0  # m, estimate for fortification walls without a height tag
CITY_WALL_T = 2.0  # m thick
WALL_H = 2.2  # m, estimate for garden and boundary walls
WALL_T = 0.5
MAX_H = 60.0
MIN_LEN_M = 4.0
CITY_WHERE = "barrier = 'city_wall' OR historic IN ('citywalls','city_wall','fortification')"


def _height(v) -> float | None:
    try:
        h = float(str(v).replace("m", "").replace(",", ".").strip())
    except (TypeError, ValueError):
        return None
    return h if 0.5 <= h <= MAX_H else None


def read_walls(ctx: Context, bbox_5514: tuple[float, float, float, float]) -> pd.DataFrame:
    """Walls as packed-line rows (scene frame), kind 4."""
    pbf = osm.fetch(ctx)
    lines = osm.read(pbf, "lines", bbox_5514, f"{CITY_WHERE} OR barrier = 'wall'")
    areas = osm.read(pbf, "multipolygons", bbox_5514, CITY_WHERE)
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
            h = _height(r.get("height")) or (CITY_WALL_H if city else WALL_H)
            parts = shapely.get_parts(shapely.boundary(g) if area else g)
            for p in parts:
                for q in shapely.get_parts(p):  # boundaries of multipolygons are multilinestrings
                    if q.geom_type == "LineString" and q.length >= MIN_LEN_M:
                        rows.append((q, h, CITY_WALL_T if city else WALL_T, r["osm_id"], city))
    if not rows:
        return pd.DataFrame(
            columns=["geometry", "kind", "cls", "width_m", "bridge", "drivable", "portal_start", "portal_end"]
        )
    geoms = to_scene(np.array([r[0] for r in rows], dtype=object))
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
