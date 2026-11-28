"""Face geometry (vectorised Newell normals) and roof-shape classification from IPR 3D roof faces.

Aspect is the downslope direction in degrees clockwise from grid north (EPSG:5514 axes); slope is
the angle to the horizontal. Roof-shape ids are part of the tile schema (docs/schemas.md).
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

ROOF_SHAPES = {
    0: "unknown",
    1: "flat",
    2: "gabled",
    3: "hipped",
    4: "pyramidal",
    5: "mansard",
    6: "shed",
    7: "dome",
    8: "complex",
}
ROOF_ID = {v: k for k, v in ROOF_SHAPES.items()}
FLAT_DEG = 8.0  # faces flatter than this count as flat roof
MIN_FACE_M2 = 2.0  # smaller roof faces (dormer cheeks, chimneys) are ignored for eave/shape


def face_stats(geoms: np.ndarray) -> pd.DataFrame:
    """Per polygon (exterior ring): 3D area, slope, aspect, min/max/mean z. NaN for empty faces."""
    n = len(geoms)
    rings = shapely.get_exterior_ring(geoms)
    xyz, idx = shapely.get_coordinates(rings, include_z=True, return_index=True)
    out = pd.DataFrame(
        index=np.arange(n), columns=["area3d", "slope", "aspect", "zmin", "zmax", "zmean"], dtype=float
    )
    if len(xyz) == 0:
        return out
    a, b = xyz[:-1], xyz[1:]
    same = idx[:-1] == idx[1:]  # consecutive vertices of the same (closed) ring
    i = idx[:-1][same]
    a, b = a[same], b[same]
    nx = np.bincount(i, (a[:, 1] - b[:, 1]) * (a[:, 2] + b[:, 2]), minlength=n)
    ny = np.bincount(i, (a[:, 2] - b[:, 2]) * (a[:, 0] + b[:, 0]), minlength=n)
    nz = np.bincount(i, (a[:, 0] - b[:, 0]) * (a[:, 1] + b[:, 1]), minlength=n)
    flip = np.where(nz < 0, -1.0, 1.0)  # orient every normal upwards
    nx, ny, nz = nx * flip, ny * flip, nz * flip
    norm = np.sqrt(nx**2 + ny**2 + nz**2)
    with np.errstate(invalid="ignore", divide="ignore"):
        slope = np.degrees(np.arccos(np.clip(nz / norm, -1, 1)))
        aspect = (np.degrees(np.arctan2(nx, ny)) + 360.0) % 360.0
    z = xyz[:, 2]
    s = pd.Series(z).groupby(idx)
    out["area3d"] = norm / 2.0
    out["slope"] = slope
    out["aspect"] = np.where(slope < 1e-6, np.nan, aspect)
    out.loc[s.min().index, "zmin"] = s.min().to_numpy()
    out.loc[s.max().index, "zmax"] = s.max().to_numpy()
    out.loc[s.mean().index, "zmean"] = s.mean().to_numpy()
    out.loc[norm == 0, ["area3d", "slope", "aspect"]] = np.nan
    return out


def classify(slope: np.ndarray, aspect: np.ndarray, area: np.ndarray, zmean: np.ndarray) -> int:
    """Roof shape id for one building's roof faces (faces < MIN_FACE_M2 should be removed)."""
    if len(area) == 0 or not np.isfinite(area).any() or np.nansum(area) <= 0:
        return ROOF_ID["unknown"]
    total = np.nansum(area)
    flat = slope < FLAT_DEG
    if area[flat].sum() >= 0.9 * total:
        return ROOF_ID["flat"]
    p = ~flat & np.isfinite(aspect)
    pa, asp, sl, zm = area[p], aspect[p], slope[p], zmean[p]
    if pa.sum() < 0.3 * total:
        return ROOF_ID["complex"]  # mostly flat with some pitched parts
    # building orientation modulo 90 deg from the area-weighted circular mean of 4 * aspect
    th = np.radians(asp) * 4
    theta0 = np.degrees(np.arctan2((pa * np.sin(th)).sum(), (pa * np.cos(th)).sum())) / 4
    rel = (asp - theta0 + 45.0) % 360.0
    quad = (rel // 90).astype(int)  # 0..3 around the building axes
    share = np.bincount(quad, pa, minlength=4) / pa.sum()
    steep, shallow = sl >= 55, sl < 40
    if (
        pa[steep].sum() >= 0.25 * pa.sum()
        and pa[shallow].sum() >= 0.2 * pa.sum()
        and np.average(zm[steep], weights=pa[steep]) < np.average(zm[shallow], weights=pa[shallow])
    ):
        return ROOF_ID["mansard"]
    big = share >= 0.1
    if share.max() >= 0.85:
        return ROOF_ID["shed"]
    if big.sum() == 2 and (big[0] and big[2] or big[1] and big[3]):
        return ROOF_ID["gabled"]
    if big.sum() == 4 and share.min() >= 0.18:
        return ROOF_ID["pyramidal"] if share.max() - share.min() < 0.08 else ROOF_ID["hipped"]
    if big.sum() >= 3:
        return ROOF_ID["hipped"]
    return ROOF_ID["complex"]
