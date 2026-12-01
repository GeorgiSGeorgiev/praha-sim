"""OSM shapes of the objects curated records point at (`location.osm`), read from the extract.

The GDAL OSM driver puts a closed way in `multipolygons` (osm_way_id), an open way in `lines`
(osm_id), a multipolygon relation in `multipolygons` (osm_id) and a tagged node in `points`. Other
relation types (sites, routes) are read from `other_relations`. One read per layer, filtered by id;
the result is cached per id set beside the area's build, so `pp check-coords` stays quick.
"""

from __future__ import annotations

import hashlib
from pathlib import Path

import geopandas as gpd
import pandas as pd
import shapely

from .. import osm
from ..io import read_layer, write_layer

VERSION = 2  # bump when the shape rules change, so cached files are read again


def as_area(g):
    """A closed way read as a line (its key is not in osmconf's closed_ways_are_polygons, e.g.
    power=substation or man_made=water_works) becomes the area it encloses."""
    if g is not None and g.geom_type == "LineString" and len(g.coords) >= 4 and g.is_closed:
        poly = shapely.Polygon(g.coords)
        return poly if poly.is_valid and poly.area > 0 else g
    return g


def _in(col: str, ids: list[str]) -> str:
    return f"{col} IN ({','.join(repr(i) for i in ids)})"


def read_shapes(pbf: Path, keys: set[str], bbox_5514: tuple[float, float, float, float], cache: Path):
    """{osm key ('n1', 'w2', 'r3'): (EPSG:5514 geometry, is_building)} for the keys found."""
    if not keys:
        return {}
    tag = hashlib.sha256(f"v{VERSION} {' '.join(sorted(keys))}".encode()).hexdigest()[:12]
    path = cache / f"osm-shapes-{tag}.gpkg"
    if path.exists():
        df = read_layer(path, "shapes")
    else:
        by = {k: sorted(x[1:] for x in keys if x[0] == k) for k in "nwr"}
        frames = []
        if by["n"]:
            frames.append(osm.read(pbf, "points", bbox_5514, _in("osm_id", by["n"])))
        if by["w"]:
            frames.append(osm.read(pbf, "multipolygons", bbox_5514, _in("osm_way_id", by["w"])))
            frames.append(osm.read(pbf, "lines", bbox_5514, _in("osm_id", by["w"])))
        if by["r"]:
            frames.append(osm.read(pbf, "multipolygons", bbox_5514, _in("osm_id", by["r"])))
            try:
                rel = osm.read(pbf, "other_relations", bbox_5514, _in("osm_id", by["r"]))
                rel["osm_id"] = "r" + rel["osm_id"].str[1:]  # osm.read tags non-polygon layers 'w'
                frames.append(rel)
            except Exception:  # no such relations in the extract
                pass
        rows = [
            f[["osm_id", "geometry"]].assign(
                building=f["building"].notna() if "building" in f else False,
            )
            for f in frames
            if len(f)
        ]
        df = gpd.GeoDataFrame(
            pd.concat(rows, ignore_index=True)
            if rows
            else pd.DataFrame(columns=["osm_id", "building", "geometry"]),
            geometry="geometry",
            crs="EPSG:5514",
        )
        df = df[df["osm_id"].isin(keys)].drop_duplicates("osm_id")
        df["geometry"] = [as_area(g) for g in df.geometry]
        cache.mkdir(parents=True, exist_ok=True)
        write_layer(df, path, "shapes")
    return {
        k: (g, bool(b))
        for k, g, b in zip(df["osm_id"], df.geometry, df["building"], strict=True)
        if g is not None and not shapely.is_empty(g)
    }
