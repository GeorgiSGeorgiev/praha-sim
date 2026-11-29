"""Morphology features per building for the era scorer (all from real data, EPSG:5514 metres)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

FLAT_SLOPE_DEG = 10.0


def best_floors(b: pd.DataFrame) -> np.ndarray:
    """IPR Podlažnosti floors above ground, else RÚIAN floors; NaN when neither is known."""
    ipr = pd.to_numeric(b.get("floors_ipr"), errors="coerce")
    ruian = pd.to_numeric(b.get("floors_ruian"), errors="coerce")
    f = ipr.where(ipr > 0, ruian)
    return f.where(f > 0).to_numpy(dtype=float)


def rect_dims(fp: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(length, depth) of each footprint's minimum rotated rectangle."""
    env = shapely.oriented_envelope(fp)
    coords, idx = shapely.get_coordinates(shapely.get_exterior_ring(env), return_index=True)
    length = np.zeros(len(fp))
    depth = np.zeros(len(fp))
    starts = np.r_[0, np.flatnonzero(np.diff(idx)) + 1]
    for k, s in enumerate(starts):
        e = starts[k + 1] if k + 1 < len(starts) else len(coords)
        pts = coords[s:e]
        if len(pts) < 4:
            continue
        a = np.hypot(*(pts[1] - pts[0]))
        c = np.hypot(*(pts[2] - pts[1]))
        length[idx[s]], depth[idx[s]] = max(a, c), min(a, c)
    return length, depth


def roof_stats(roof_faces: pd.DataFrame, building_ids: np.ndarray) -> pd.DataFrame:
    """Per building: number of roof faces, share of roof area that is near-flat, max slope."""
    rf = roof_faces[["building_id", "slope_deg", "area_m2"]]
    flat = rf["slope_deg"] < FLAT_SLOPE_DEG
    g = rf.assign(flat_area=rf["area_m2"].where(flat, 0.0)).groupby("building_id")
    st = pd.DataFrame(
        {
            "roof_faces": g.size(),
            "roof_flat_share": g["flat_area"].sum() / g["area_m2"].sum().clip(lower=1e-6),
            "roof_max_slope": g["slope_deg"].max(),
        }
    )
    return st.reindex(building_ids).fillna(
        {"roof_faces": 0, "roof_flat_share": np.nan, "roof_max_slope": np.nan}
    )


def morphology(b: pd.DataFrame, fp: np.ndarray, roof_faces: pd.DataFrame, party: np.ndarray) -> pd.DataFrame:
    floors = best_floors(b)
    eave = pd.to_numeric(b["eave_h"], errors="coerce").to_numpy(dtype=float)
    with np.errstate(invalid="ignore", divide="ignore"):
        storey = np.where((floors >= 1) & (eave > 0), eave / floors, np.nan)
    length, depth = rect_dims(fp)
    area = shapely.area(fp)
    perim = np.maximum(shapely.length(shapely.boundary(fp)), 1e-6)
    out = pd.DataFrame(
        {
            "building_id": b["building_id"].to_numpy(),
            "floors": floors,
            "storey_h": storey,
            "footprint_m2": area,
            "length_m": length,
            "depth_m": depth,
            "compactness": 4 * np.pi * area / perim**2,
            "party_share": party,
            "roof_shape": b["roof_shape_name"].to_numpy() if "roof_shape_name" in b else None,
        }
    )
    rs = roof_stats(roof_faces, out["building_id"].to_numpy())
    for c in rs.columns:
        out[c] = rs[c].to_numpy()
    return out
