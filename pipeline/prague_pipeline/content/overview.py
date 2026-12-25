"""overview.json: a small map of all Prague for the projects outside the 3D area (M8).

Municipal districts (ČÚZK RÚIAN), the rivers, the motorways and trunk roads and the metro (OSM), each
simplified to what a map of a few hundred pixels can show. Scene coordinates in whole metres."""

from __future__ import annotations

import numpy as np
import shapely

from .. import osm
from ..boundaries import area_polygon, layer
from ..pack.frame import krovak_to_scene

FINE_M = 60.0
RIVERS = ("Vltava", "Berounka")
ROADS = "highway IN ('motorway','trunk')"
SHORT_M = 400.0


def _flat(line) -> list[int]:
    c = shapely.get_coordinates(line)
    x, z = krovak_to_scene(c[:, 0], c[:, 1])
    return np.rint(np.column_stack([x, z])).astype(int).reshape(-1).tolist()


def _rings(poly) -> list[list[int]]:
    return [_flat(p.exterior) for p in shapely.get_parts(poly) if p.area > 1e5]


def _lines(geoms, city) -> list[list[int]]:
    """The lines inside the city, joined where they meet, without crumbs."""
    joined = shapely.line_merge(shapely.union_all(np.array(geoms, dtype=object)))
    cut = shapely.intersection(shapely.simplify(joined, FINE_M / 2), city.buffer(1500))
    return [_flat(p) for p in shapely.get_parts(cut) if p.geom_type == "LineString" and p.length > SHORT_M]


def build(ctx) -> tuple[dict, dict]:
    momc = layer(ctx, "momc")
    # simplified together, so that neighbours keep one common border
    shapes = shapely.coverage_simplify(momc.geometry.to_numpy(), FINE_M)
    city = shapely.union_all(momc.geometry.to_numpy())
    path = osm.fetch(ctx)
    rivers = osm.read(path, "lines", city.bounds, "waterway = 'river'")
    rivers = rivers[rivers["name"].isin(RIVERS)]
    roads = osm.read(path, "lines", city.bounds, ROADS)
    metro = osm.read(path, "lines", city.bounds, "railway = 'subway'")
    doc = {
        "version": 1,
        "momc": [{"name": str(n), "rings": _rings(g)} for n, g in zip(momc["nazev"], shapes, strict=True)],
        "area": _rings(shapely.simplify(area_polygon(ctx), FINE_M)),
        "rivers": _lines(rivers.geometry, city),
        "roads": _lines(roads.geometry, city),
        "metro": _lines(metro.geometry, city),
    }
    counts = {k: len(v) for k, v in doc.items() if isinstance(v, list)}
    counts["vertices"] = sum(len(r) // 2 for k in ("rivers", "roads", "metro") for r in doc[k])
    return doc, counts
