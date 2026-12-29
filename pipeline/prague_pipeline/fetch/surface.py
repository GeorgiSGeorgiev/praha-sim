"""Heights above the ground: ČÚZK's surface model from aerial photos (DMP OK) minus its terrain (DMR 5G), at
1 m. Without the houses that is where trees and tall hedges stand, and how high they are.

Two rasters of 16 MB per chunk would not fit the build server's cache, so the difference is what is kept:
steps of 0.25 m in a byte, compressed (about 2 MB a chunk).
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import shapely

from .common import Remote, _requests_transport

SERVICE = "https://ags.cuzk.gov.cz/arcgis2/rest/services/{name}/ImageServer/exportImage"
CHUNK_M = 2000
CELL_M = 1.0
STEP_M = 0.25
FORMAT = 1


def chunks(area) -> list[tuple[int, int]]:
    """South-west corners (EPSG:5514) of the chunks the area touches."""
    w, s, e, n = (int(np.floor(v / CHUNK_M)) for v in area.bounds)
    out = [(i * CHUNK_M, j * CHUNK_M) for j in range(s, n + 1) for i in range(w, e + 1)]
    return [(x, y) for x, y in out if shapely.box(x, y, x + CHUNK_M, y + CHUNK_M).intersects(area)]


def remote(west: int, south: int) -> Remote:
    return Remote(f"{SERVICE}#{west},{south}", f"above_{west}_{south}_v{FORMAT}.npz", pinned=False)


def _raster(name: str, west: int, south: int, tmp: Path) -> np.ndarray:
    import tifffile

    px = int(CHUNK_M / CELL_M)
    q = (
        f"bbox={west},{south},{west + CHUNK_M},{south + CHUNK_M}&bboxSR=5514&imageSR=5514&size={px},{px}"
        "&format=tiff&pixelType=F32&noData=-9999&interpolation=RSP_BilinearInterpolation&f=image"
    )
    _requests_transport(f"{SERVICE.format(name=name)}?{q}", tmp)
    data = tifffile.imread(tmp).astype(np.float32)
    tmp.unlink()
    data[data < -9000] = np.nan
    return data


def pack(surface: np.ndarray, terrain: np.ndarray) -> np.ndarray:
    d = np.nan_to_num(surface - terrain, nan=0.0)
    return np.clip(np.round(d / STEP_M), 0, 255).astype(np.uint8)


def transport(url: str, dest: Path) -> None:
    west, south = (int(v) for v in url.rsplit("#", 1)[1].split(","))
    d = pack(
        _raster("dmp", west, south, dest.with_suffix(".dmp")),
        _raster("dmr5g", west, south, dest.with_suffix(".dmr")),
    )
    with dest.open("wb") as f:
        np.savez_compressed(f, above=d)


def load(path: Path) -> np.ndarray:
    """Metres above the ground, rows from the north."""
    with np.load(path) as z:
        return z["above"].astype(np.float32) * STEP_M
