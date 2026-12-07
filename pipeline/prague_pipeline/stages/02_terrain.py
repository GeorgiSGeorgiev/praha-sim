"""02_terrain: ČÚZK DMR 5G (bare-earth lidar TIN, Bpv) -> 2 m mosaic and 10 m heightmap for the area.

DMR 5G replaced the 5 m DMR 4G grid (2026-12-07): it keeps the embankment walls, road beds and
cuttings that the 5 m grid averaged away. The raster comes from the ČÚZK image service in fixed
4 km chunks (`fetch/sources.dmr5g_chunk`), because the LAZ sheets need native readers that Smart App
Control blocks. Outputs dem2.npy (2 m, used for everything near the camera), dem10.npy (5x5 block
mean, for coarse uses) and dem.json; grid layout in terrain.py. Holes are filled from neighbours.
"""

from __future__ import annotations

import math

import numpy as np

from ..boundaries import area_bbox
from ..context import Context, StageReport
from ..fetch.common import ensure
from ..fetch.sources import DMR5G_CELL, DMR5G_CHUNK_M, dmr5g_chunk
from ..io import write_json, write_npy
from ..terrain import crop, downsample, fill_holes, mosaic, read_tiff

STAGE = "02_terrain"
DEPENDS = ["01_boundaries"]
MARGIN = 200.0  # metres around the area, so edge buildings and later resampling have data
RUNTIME_CELL = 10.0


def _chunks(ctx: Context) -> list[tuple[float, float]]:
    """South-west corners of the DMR5G_CHUNK_M chunks covering the area and its margin."""
    w, s, e, n = area_bbox(ctx, MARGIN)
    c = DMR5G_CHUNK_M
    return [
        (i * c, j * c)
        for i in range(math.floor(w / c), math.ceil(e / c))
        for j in range(math.floor(s / c), math.ceil(n / c))
    ]


def fetch(ctx: Context) -> list:
    return [ensure(ctx, "dmr5g", dmr5g_chunk(w, s)) for w, s in _chunks(ctx)]


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    corners = _chunks(ctx)
    tiles = [
        read_tiff(p, w, s + DMR5G_CHUNK_M, DMR5G_CELL) for p, (w, s) in zip(fetch(ctx), corners, strict=True)
    ]
    full = mosaic(tiles, align=RUNTIME_CELL)
    dem2 = crop(full, area_bbox(ctx, MARGIN), align=RUNTIME_CELL)
    raw_nan = int(np.isnan(dem2.data).sum())
    filled = fill_holes(dem2.data)
    if raw_nan:
        ctx.warn(f"DMR 5G had {raw_nan} empty 2 m cells in the area; {filled} filled from neighbours")
    dem10 = downsample(dem2, int(RUNTIME_CELL / DMR5G_CELL))
    rep = StageReport()
    rep.outputs["dem2.npy"] = write_npy(dem2.data, out / "dem2.npy")
    rep.outputs["dem10.npy"] = write_npy(dem10.data, out / "dem10.npy")
    meta = {
        "crs": ctx.crs,
        "vertical_datum": "Bpv (Baltic after adjustment)",
        "source": "ČÚZK DMR 5G (2 m raster from the ČÚZK image service)",
        "chunks": [f"{w:.0f}_{s:.0f}" for w, s in corners],
        "grids": {"dem2": dem2.meta(), "dem10": dem10.meta()},
        "nodata": None if not np.isnan(dem2.data).any() else "NaN",
    }
    rep.outputs["dem.json"] = write_json(meta, out / "dem.json")
    valid = dem10.data[~np.isnan(dem10.data)]
    rep.counts = {
        "chunks": len(corners),
        "dem2_shape": list(dem2.data.shape),
        "dem10_shape": list(dem10.data.shape),
        "elev_min_m": round(float(valid.min()), 2),
        "elev_max_m": round(float(valid.max()), 2),
        "elev_mean_m": round(float(valid.mean()), 2),
        "empty_cells_2m": raw_nan,
        "filled_cells_2m": filled,
    }
    return rep
