"""Buildings section: per-building records, footprint rings and LOD2 roof-face rings per tile/LOD.

Walls are not stored. The renderer extrudes footprint edges from `wall_bottom` up to `roof_min`
(the lowest roof-face vertex), then hangs walls under every roof-face edge that belongs to only one
face, down to `roof_min`. That closes gables, steps and multi-part roofs. Buildings without
roof faces, and every building at LOD 2, get a flat cap over the footprint at `roof_min`.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from .binfmt import Arr
from .classes import building_use_class
from .frame import quantize_h, tile_of, to_scene
from .rings import polygons, ring_table
from .terrain_tiles import sample_dem

FLAG_HEIGHT_EST, FLAG_RESIDENTIAL, FLAG_ROOF_FACES, FLAG_HERITAGE, FLAG_NAMED, FLAG_CAP = 1, 2, 4, 8, 16, 32
SKIRT_M = 0.5
CAP_COVERAGE = 0.95  # cap the footprint when roof faces cover less than this share of it
LOD_MIN_M2 = {0: 0.0, 1: 15.0, 2: 60.0}
LOD_SIMPLIFY = {0: 0.0, 1: 0.5, 2: 2.0}
LOD1_MIN_FACE_M2 = 4.0
LOD1_MIN_HOLE_M2 = 25.0


@dataclass
class Prepared:
    b: pd.DataFrame  # one row per building, scene geometry in `fp`, sorted by building_id
    faces: np.ndarray  # scene PolygonZ roof faces, grouped by building (same order as b)
    face_area: np.ndarray
    face_start: np.ndarray  # len(b) + 1 offsets into faces


def prepare(bld: pd.DataFrame, roof_faces: pd.DataFrame, population: pd.DataFrame, dem: Grid) -> Prepared:
    b = bld.sort_values("building_id").reset_index(drop=True)
    fp = to_scene(b.geometry.to_numpy())
    rep = shapely.point_on_surface(fp)
    tx, tz = tile_of(shapely.get_x(rep), shapely.get_y(rep))
    coords, idx = shapely.get_coordinates(fp, return_index=True)
    corner_dem = pd.Series(sample_dem(dem, coords[:, 0], coords[:, 1])).groupby(idx)
    ground = corner_dem.min()
    rise = (corner_dem.max() - ground).reindex(np.arange(len(b))).to_numpy()
    base = b["base_elev"].to_numpy(dtype=float)
    ground_min = ground.reindex(np.arange(len(b))).to_numpy()
    wall_bottom = np.fmin(base, ground_min) - SKIRT_M

    rf = roof_faces.sort_values(["building_id", "area_m2"], kind="stable")
    rf = rf[rf["building_id"].isin(b["building_id"])]
    faces = to_scene(rf.geometry.to_numpy(), three_d=True)
    pos = np.searchsorted(b["building_id"].to_numpy(), rf["building_id"].to_numpy())
    counts = np.bincount(pos, minlength=len(b))
    face_start = np.r_[0, np.cumsum(counts)]
    proj = shapely.area(shapely.force_2d(faces))
    coverage = np.bincount(pos, weights=proj, minlength=len(b)) / np.maximum(shapely.area(fp), 1e-6)

    pop = population.set_index("building_id")["population"]
    out = pd.DataFrame(
        {
            "building_id": b["building_id"].to_numpy(dtype=np.int64),
            "tx": tx,
            "tz": tz,
            "fp": fp,
            "area": shapely.area(fp),
            "wall_bottom": wall_bottom,
            "base_abs": base,
            "ground_rise": rise,  # DEM rise across the footprint corners (a house cut into a slope)
            "eave_abs": base + b["eave_h"].to_numpy(dtype=float),
            "ridge_abs": base + b["ridge_h"].to_numpy(dtype=float),
            "roof_shape": b["roof_shape"].to_numpy(dtype=int),
            "use_class": building_use_class(b["use_code"], b.get("osm_building"), b["residential"]),
            "floors": np.clip(b["floors"].to_numpy(dtype=float), 0, 255).astype(int),
            "flats": np.clip(b["flats"].fillna(0).to_numpy(dtype=float), 0, 65535).astype(int),
            "population": np.clip(b["building_id"].map(pop).fillna(0).to_numpy(dtype=float), 0, 65535).astype(
                int
            ),
            "has_faces": counts > 0,
            "cap": (counts == 0) | (coverage < CAP_COVERAGE),
            "flags": (
                np.where(b["estimate"].astype(bool), FLAG_HEIGHT_EST, 0)
                | np.where(b["residential"].astype(bool), FLAG_RESIDENTIAL, 0)
                | np.where(b["heritage"].notna(), FLAG_HERITAGE, 0)
                | np.where(b["name"].notna(), FLAG_NAMED, 0)
            ),
        }
    )
    return Prepared(out, faces, rf["area_m2"].to_numpy(dtype=float), face_start)


def _drop_small_holes(face):
    holes = [r for r in face.interiors if shapely.area(shapely.Polygon(r)) >= LOD1_MIN_HOLE_M2]
    return shapely.Polygon(face.exterior, holes) if len(holes) != len(face.interiors) else face


def select(p: Prepared, rows: np.ndarray, lod: int) -> np.ndarray:
    """Row indices of the buildings packed at this LOD (sorted by building id)."""
    return rows[p.b["area"].to_numpy()[rows] >= LOD_MIN_M2[lod]]


def lod_faces(p: Prepared, row: int, lod: int) -> list:
    s, e = p.face_start[row], p.face_start[row + 1]
    if lod == 2 or s == e:
        return []
    faces = p.faces[s:e]
    if lod == 1:
        keep = p.face_area[s:e] >= LOD1_MIN_FACE_M2
        faces = [_drop_small_holes(f) for f in faces[keep]]
    return list(faces)


def heights_for(p: Prepared, rows: np.ndarray, lod: int) -> np.ndarray:
    """All elevations a tile stores for these buildings (for choosing the tile's base)."""
    b = p.b.iloc[rows]
    vals = [b["wall_bottom"].to_numpy(), b["ridge_abs"].to_numpy()]
    for r in rows:
        for f in lod_faces(p, int(r), lod):
            vals.append(shapely.get_coordinates(f, include_z=True)[:, 2])
    return np.concatenate(vals) if vals else np.empty(0)


def encode(
    p: Prepared, rows: np.ndarray, lod: int, tx: int, tz: int, base: int, extra: dict | None = None
) -> list[Arr]:
    b = p.b.iloc[rows]
    fps = b["fp"].to_numpy()
    if LOD_SIMPLIFY[lod]:
        simp = shapely.simplify(fps, LOD_SIMPLIFY[lod], preserve_topology=True)
        fps = np.where(shapely.area(simp) > 0, simp, fps)
    parts, part_owner = polygons(fps)
    fp_tab, kept = ring_table(parts, tx, tz)
    part_owner = part_owner[kept]
    if extra is not None:  # the packed rings, for the facade edge section (pack/facade_pack.py)
        extra["fp_tab"] = fp_tab
    rings_per_b = np.bincount(
        np.repeat(part_owner, fp_tab.poly_rings.astype(int)), minlength=len(rows)
    ).astype(np.uint16)
    ring_hole = (
        np.concatenate([np.r_[0, np.ones(n - 1, dtype=np.uint8)] for n in fp_tab.poly_rings]).astype(np.uint8)
        if len(fp_tab.poly_rings)
        else np.empty(0, np.uint8)
    )

    face_lists = [lod_faces(p, int(r), lod) for r in rows]
    flat_faces = np.array([f for fl in face_lists for f in fl], dtype=object)
    face_owner = np.repeat(np.arange(len(rows)), [len(fl) for fl in face_lists])
    if len(flat_faces):
        face_tab, fkept = ring_table(flat_faces, tx, tz, base)
        face_owner = face_owner[fkept]
        face_z = [shapely.get_coordinates(f, include_z=True)[:, 2].min() for f in flat_faces[fkept]]
    else:
        face_tab, face_z = None, []
    faces_per_b = np.bincount(face_owner, minlength=len(rows)).astype(np.uint16)
    roof_min = b["eave_abs"].to_numpy(dtype=float).copy()
    if len(face_z):
        zmin = pd.Series(face_z).groupby(face_owner).min()
        roof_min[zmin.index.to_numpy()] = zmin.to_numpy()
    ridge = b["ridge_abs"].to_numpy(dtype=float)
    flags = b["flags"].to_numpy(dtype=int) | np.where(faces_per_b > 0, FLAG_ROOF_FACES, 0)
    cap = b["cap"].to_numpy() | (faces_per_b == 0)
    if lod == 2:
        roof_min = (roof_min + ridge) / 2
    roof_min = np.maximum(roof_min, b["wall_bottom"].to_numpy() + 1.0)
    flags = flags | np.where(cap, FLAG_CAP, 0)

    if extra is not None:
        extra["rings_per_b"] = rings_per_b

    def u16(v):
        return np.asarray(v, dtype=np.uint16)

    arrays = [
        Arr(b["building_id"].to_numpy(dtype=np.uint32)),
        Arr(flags.astype(np.uint8)),
        Arr(b["roof_shape"].to_numpy(dtype=np.uint8)),
        Arr(b["use_class"].to_numpy(dtype=np.uint8)),
        Arr(b["floors"].to_numpy(dtype=np.uint8)),
        Arr(u16(b["population"])),
        Arr(u16(b["flats"])),
        Arr(quantize_h(b["wall_bottom"].to_numpy(), base)),
        Arr(quantize_h(roof_min, base)),
        Arr(quantize_h(b["eave_abs"].to_numpy(), base)),
        Arr(quantize_h(ridge, base)),
        Arr(rings_per_b),
        Arr(ring_hole),
        Arr(fp_tab.ring_verts),
        Arr(fp_tab.xz.reshape(-1), delta=2),
        Arr(faces_per_b),
        Arr(face_tab.poly_rings if face_tab else np.empty(0, np.uint16)),
        Arr(face_tab.ring_verts if face_tab else np.empty(0, np.uint16)),
        Arr(
            np.column_stack([face_tab.xz, face_tab.h]).reshape(-1) if face_tab else np.empty(0, np.uint16),
            delta=3,
        ),
    ]
    return arrays
