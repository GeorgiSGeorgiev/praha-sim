"""02_terrain: ČÚZK DMR 4G (5 m, Bpv) -> 5 m mosaic and 10 m runtime heightmap for the area.

Outputs dem5.npy (kept for the later 2-5 m flood corridor), dem10.npy and dem.json; grid layout in
terrain.py. Holes (should be none inside Prague) are filled from neighbours and counted.
"""

from __future__ import annotations

import numpy as np

from ..boundaries import area_bbox
from ..context import Context, StageReport
from ..fetch.common import ensure
from ..fetch.sheets import sheets_for_bbox
from ..fetch.sources import dmr4g
from ..io import write_json, write_npy
from ..terrain import crop, downsample, fill_holes, mosaic, read_zipped_geotiff

STAGE = "02_terrain"
DEPENDS = ["01_boundaries"]
MARGIN = 200.0  # metres around the area, so edge buildings and later resampling have data
RUNTIME_CELL = 10.0


def _sheets(ctx: Context):
    return sheets_for_bbox(area_bbox(ctx, MARGIN))


def fetch(ctx: Context) -> list:
    return [ensure(ctx, "dmr4g", dmr4g(s.dmr_code)) for s in _sheets(ctx)]


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    sheets = _sheets(ctx)
    tiles = [read_zipped_geotiff(p) for p in fetch(ctx)]
    full = mosaic(tiles, align=RUNTIME_CELL)
    dem5 = crop(full, area_bbox(ctx, MARGIN), align=RUNTIME_CELL)
    raw_nan = int(np.isnan(dem5.data).sum())
    filled = fill_holes(dem5.data)
    if raw_nan:
        ctx.warn(f"DMR 4G had {raw_nan} empty 5 m cells in the area; {filled} filled from neighbours")
    dem10 = downsample(dem5, 2)
    rep = StageReport()
    rep.outputs["dem5.npy"] = write_npy(dem5.data, out / "dem5.npy")
    rep.outputs["dem10.npy"] = write_npy(dem10.data, out / "dem10.npy")
    meta = {
        "crs": ctx.crs,
        "vertical_datum": "Bpv (Baltic after adjustment)",
        "source": "ČÚZK DMR 4G",
        "sheets": [s.dmr_code for s in sheets],
        "grids": {"dem5": dem5.meta(), "dem10": dem10.meta()},
        "nodata": None if not np.isnan(dem5.data).any() else "NaN",
    }
    rep.outputs["dem.json"] = write_json(meta, out / "dem.json")
    valid = dem10.data[~np.isnan(dem10.data)]
    rep.counts = {
        "sheets": len(sheets),
        "dem5_shape": list(dem5.data.shape),
        "dem10_shape": list(dem10.data.shape),
        "elev_min_m": round(float(valid.min()), 2),
        "elev_max_m": round(float(valid.max()), 2),
        "elev_mean_m": round(float(valid.mean()), 2),
        "empty_cells_5m": raw_nan,
        "filled_cells_5m": filled,
    }
    return rep
