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
THIN_M = 0.8  # a strip narrower than this along a cut line is no part of a house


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


def _thin(g, beside) -> list:
    """The strips of `g` narrower than THIN_M that touch `beside`: outlines never match to the centimetre."""
    r = THIN_M / 2
    core = shapely.buffer(shapely.buffer(g, -r, join_style="mitre"), r * 1.02, join_style="mitre")
    near = shapely.buffer(beside, 0.1)
    return [
        q
        for q in shapely.get_parts(shapely.difference(g, core))
        if q.geom_type == "Polygon" and shapely.intersects(q, near)
    ]


def fitted(flat: list, parts: list[tuple[str, shapely.Polygon]]) -> list[tuple[str, shapely.Geometry]]:
    """The parts' polygons fitted to the body's own outline (`flat`: its faces from above): strips left along
    a cut go to the other side. The Municipal House's yellow walls stood up the Powder Tower on three slivers
    of 0.3-0.8 m2, and a 15 m spike of the museum's outline stood as a wall by its door (user 2026-12-23)."""
    body = shapely.buffer(shapely.union_all([shapely.buffer(q, 0.005) for q in flat]), 0)
    out = []
    for k, (new, poly) in enumerate(parts):
        others = shapely.union_all([p for _, p in out] + [p for _, p in parts[k + 1 :]])
        rest = shapely.difference(body, shapely.union(poly, others))
        mine = shapely.intersection(body, poly)
        give = [shapely.buffer(q, 0.02) for q in _thin(mine, rest)] if not rest.is_empty else []
        take = [shapely.buffer(q, 0.02) for q in _thin(rest, mine)] if not mine.is_empty else []
        poly = shapely.union_all([shapely.difference(poly, shapely.union_all(give)), *take])
        out.append((new, shapely.difference(poly, others)))
    return out


def cut_faces(
    faces: gpd.GeoDataFrame, ipr_id: str, parts: list[tuple[str, shapely.Polygon]]
) -> gpd.GeoDataFrame:
    """`faces` with those of building `ipr_id` handed to the parts [(new id, polygon in the faces' CRS)]."""
    mine = (faces["id_bud"] == ipr_id).to_numpy()
    seen = [
        f if shapely.is_valid(f) else shapely.make_valid(f)
        for k, f in zip(
            faces["kind"].to_numpy()[mine], shapely.force_2d(faces.geometry.to_numpy()[mine]), strict=True
        )
        if k in ("roof", "base") and shapely.area(f) > MIN_PIECE_M2
    ]
    if seen:
        parts = fitted(seen, parts)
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
