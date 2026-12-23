"""Curated cuts of IPR bodies that hold several buildings (data/curated/building_splits.yaml).

Roof and base faces are cut along the part's polygon (their heights kept on the face's own plane), walls
and details go to the part holding their middle; each part gets an id of its own, `ipr_id * 1000 + n`.
"""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
import yaml

from ..areas import DATA_CURATED
from ..crs import geoms_to_5514

SPLIT_FILE = "building_splits.yaml"
MIN_PIECE_M2 = 0.02


def load(directory=DATA_CURATED) -> list[dict]:
    path = directory / SPLIT_FILE
    return (yaml.safe_load(path.read_text(encoding="utf-8")) or []) if path.exists() else []


def _on_plane(ring: np.ndarray, piece: shapely.Polygon) -> shapely.Polygon:
    """`piece` (flat) with heights from the plane of the face with outline `ring`."""
    o = ring[:, :2].mean(axis=0)
    a = np.column_stack([ring[:, :2] - o, np.ones(len(ring))])
    k, *_ = np.linalg.lstsq(a, ring[:, 2], rcond=None)

    def lift(c: np.ndarray) -> np.ndarray:
        return np.column_stack([c, (c - o) @ k[:2] + k[2]])

    return shapely.Polygon(
        lift(shapely.get_coordinates(piece.exterior)),
        [lift(shapely.get_coordinates(r)) for r in piece.interiors],
    )


def cut_faces(
    faces: gpd.GeoDataFrame, ipr_id: str, parts: list[tuple[str, shapely.Polygon]]
) -> gpd.GeoDataFrame:
    """`faces` with those of building `ipr_id` handed to the parts [(new id, polygon in the faces' CRS)]."""
    mine = (faces["id_bud"] == ipr_id).to_numpy()
    ids, kinds, geoms = [], [], []
    for kind, g in zip(faces["kind"].to_numpy()[mine], faces.geometry.to_numpy()[mine], strict=True):
        flat = shapely.force_2d(g)
        if kind in ("roof", "base") and shapely.area(flat) > MIN_PIECE_M2:
            flat = flat if shapely.is_valid(flat) else shapely.make_valid(flat)
            ring = shapely.get_coordinates(g, include_z=True)
            rest = flat
            for new, poly in parts:
                for q in shapely.get_parts(shapely.intersection(rest, poly)):
                    if q.geom_type == "Polygon" and q.area > MIN_PIECE_M2:
                        ids.append(new)
                        kinds.append(kind)
                        geoms.append(_on_plane(ring, q))
                rest = shapely.difference(rest, poly)
            for q in shapely.get_parts(rest):
                if q.geom_type == "Polygon" and q.area > MIN_PIECE_M2:
                    ids.append(ipr_id)
                    kinds.append(kind)
                    geoms.append(_on_plane(ring, q))
            continue
        c = shapely.Point(shapely.get_coordinates(g)[:, :2].mean(axis=0))
        ids.append(next((new for new, poly in parts if shapely.intersects(poly, c)), ipr_id))
        kinds.append(kind)
        geoms.append(g)
    cut = gpd.GeoDataFrame({"id_bud": ids, "kind": kinds}, geometry=geoms, crs=faces.crs)
    return pd.concat([faces[~mine], cut], ignore_index=True)


def apply(faces: gpd.GeoDataFrame, recs: list[dict] | None = None) -> tuple[gpd.GeoDataFrame, dict]:
    done = []
    for r in load() if recs is None else recs:
        ipr_id = str(r["ipr_id"])
        if not (faces["id_bud"] == ipr_id).any():
            continue  # outside the area built
        parts = [
            (
                str(int(ipr_id) * 1000 + int(p["n"])),
                geoms_to_5514(np.array([shapely.Polygon(p["polygon"])]))[0],
            )
            for p in r["parts"]
        ]
        faces = cut_faces(faces, ipr_id, parts)
        done.append(r["id"])
    return faces, {"buildings_split": done}
