"""Terrain grids: GeoTIFF + world-file reading (tifffile), mosaicking, 10 m downsampling, sampling.

Grids are north-up in EPSG:5514. `origin_e`/`origin_n` are the outer west/north edges of the grid;
row 0 is the northernmost row. Cell (r, c) has its centre at
    e = origin_e + (c + 0.5) * cell,  n = origin_n - (r + 0.5) * cell.
"""

from __future__ import annotations

import io
import logging
import zipfile
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import tifffile

from .context import Context
from .io import read_json

TERRAIN_STAGE = "02_terrain"
log = logging.getLogger("pp")


@dataclass
class Grid:
    data: np.ndarray  # float32 (rows, cols); NaN = no data
    origin_e: float
    origin_n: float
    cell: float

    @property
    def bounds(self) -> tuple[float, float, float, float]:
        rows, cols = self.data.shape
        return (
            self.origin_e,
            self.origin_n - rows * self.cell,
            self.origin_e + cols * self.cell,
            self.origin_n,
        )

    def meta(self) -> dict:
        return {
            "origin_e": self.origin_e,
            "origin_n": self.origin_n,
            "cell": self.cell,
            "shape": list(self.data.shape),
        }

    def sample(self, e: np.ndarray, n: np.ndarray) -> np.ndarray:
        """Bilinear sample at points (edge cells are clamped); NaN outside the grid."""
        e, n = np.asarray(e, dtype=float), np.asarray(n, dtype=float)
        rows, cols = self.data.shape
        fc = (e - self.origin_e) / self.cell - 0.5
        fr = (self.origin_n - n) / self.cell - 0.5
        outside = (fc < -0.5) | (fr < -0.5) | (fc > cols - 0.5) | (fr > rows - 0.5)
        fc, fr = np.clip(fc, 0, cols - 1), np.clip(fr, 0, rows - 1)
        c0, r0 = np.minimum(fc.astype(int), cols - 2).clip(0), np.minimum(fr.astype(int), rows - 2).clip(0)
        tc, tr = fc - c0, fr - r0
        c1, r1 = np.minimum(c0 + 1, cols - 1), np.minimum(r0 + 1, rows - 1)
        d = self.data
        top = d[r0, c0] * (1 - tc) + d[r0, c1] * tc
        bot = d[r1, c0] * (1 - tc) + d[r1, c1] * tc
        out = top * (1 - tr) + bot * tr
        return np.where(outside, np.nan, out)


def parse_world_file(text: str) -> tuple[float, float, float]:
    """World file -> (cell, west edge, north edge). Rotated grids are rejected."""
    a, d, b, e, c, f = (float(v) for v in text.split()[:6])
    if d != 0 or b != 0 or abs(a + e) > 1e-9 or a <= 0:
        raise ValueError(f"unsupported world file (rotated or non-square): {a, d, b, e}")
    return a, c - a / 2, f + a / 2  # c, f are the centre of the upper-left pixel


def read_zipped_geotiff(zip_path: Path, nodata: float = -9999.0) -> Grid:
    """A zip holding one .tif and its .tfw (ČÚZK DMR 4G layout)."""
    with zipfile.ZipFile(zip_path) as z:
        names = z.namelist()
        tif = [n for n in names if n.lower().endswith((".tif", ".tiff"))]
        tfw = [n for n in names if n.lower().endswith((".tfw", ".tifw"))]
        if len(tif) != 1 or len(tfw) != 1:
            raise RuntimeError(f"{zip_path.name}: expected one .tif and one .tfw, found {names}")
        cell, west, north = parse_world_file(z.read(tfw[0]).decode("ascii"))
        with tifffile.TiffFile(io.BytesIO(z.read(tif[0]))) as t:
            data = t.asarray().astype(np.float32)
    data[data <= nodata + 0.5] = np.nan
    return Grid(data, west, north, cell)


def read_tiff(path: Path, west: float, north: float, cell: float, nodata: float = -9999.0) -> Grid:
    """A bare GeoTIFF whose extent the caller knows (an image service chunk)."""
    data = tifffile.imread(path).astype(np.float32)
    if data.ndim != 2:
        raise RuntimeError(f"{path.name}: expected one band, got shape {data.shape}")
    data[data <= nodata + 0.5] = np.nan
    return Grid(data, west, north, cell)


def mosaic(tiles: list[Grid], align: float) -> Grid:
    """Place same-resolution tiles on one grid whose edges are multiples of `align`."""
    cell = tiles[0].cell
    if any(abs(t.cell - cell) > 1e-9 for t in tiles):
        raise ValueError("tiles have different cell sizes")
    w = min(t.bounds[0] for t in tiles)
    s = min(t.bounds[1] for t in tiles)
    e = max(t.bounds[2] for t in tiles)
    n = max(t.bounds[3] for t in tiles)
    w, s = np.floor(w / align) * align, np.floor(s / align) * align
    e, n = np.ceil(e / align) * align, np.ceil(n / align) * align
    rows, cols = round((n - s) / cell), round((e - w) / cell)
    out = np.full((rows, cols), np.nan, dtype=np.float32)
    for t in tiles:
        r, c = round((n - t.origin_n) / cell), round((t.origin_e - w) / cell)
        h, wd = t.data.shape
        view = out[r : r + h, c : c + wd]
        np.copyto(view, t.data, where=~np.isnan(t.data))
    return Grid(out, float(w), float(n), cell)


def crop(g: Grid, bbox: tuple[float, float, float, float], align: float) -> Grid:
    w, s, e, n = bbox
    w, s = np.floor(w / align) * align, np.floor(s / align) * align
    e, n = np.ceil(e / align) * align, np.ceil(n / align) * align
    w, n = max(w, g.bounds[0]), min(n, g.bounds[3])
    e, s = min(e, g.bounds[2]), max(s, g.bounds[1])
    c0, r0 = round((w - g.origin_e) / g.cell), round((g.origin_n - n) / g.cell)
    c1, r1 = round((e - g.origin_e) / g.cell), round((g.origin_n - s) / g.cell)
    return Grid(g.data[r0:r1, c0:c1].copy(), float(w), float(n), g.cell)


def fill_holes(data: np.ndarray, max_iter: int = 200) -> int:
    """Fill NaN cells in place with the mean of valid 8-neighbours, repeated. Returns cells filled."""
    holes = int(np.isnan(data).sum())
    for _ in range(max_iter):
        nan = np.isnan(data)
        if not nan.any() or nan.all():
            break
        p = np.pad(data, 1, constant_values=np.nan)
        stack = np.stack(
            [
                p[1 + dr : p.shape[0] - 1 + dr, 1 + dc : p.shape[1] - 1 + dc]
                for dr in (-1, 0, 1)
                for dc in (-1, 0, 1)
                if dr or dc
            ]
        )
        cnt = (~np.isnan(stack)).sum(axis=0)
        mean = np.nansum(stack, axis=0) / np.maximum(cnt, 1)
        fill = nan & (cnt > 0)
        data[fill] = mean[fill]
    return holes - int(np.isnan(data).sum())


def downsample(g: Grid, factor: int) -> Grid:
    """Block mean of valid cells (grid edges must already be multiples of factor * cell)."""
    rows, cols = g.data.shape
    if rows % factor or cols % factor:
        raise ValueError("grid shape is not a multiple of the factor")
    blocks = g.data.reshape(rows // factor, factor, cols // factor, factor)
    valid = ~np.isnan(blocks)
    total = np.where(valid, blocks, 0).sum(axis=(1, 3))
    cnt = valid.sum(axis=(1, 3))
    out = np.where(cnt > 0, total / np.maximum(cnt, 1), np.nan).astype(np.float32)
    return Grid(out, g.origin_e, g.origin_n, g.cell * factor)


def load_grid(directory: Path, name: str, meta: dict) -> Grid:
    m = meta["grids"][name]
    return Grid(np.load(directory / f"{name}.npy"), m["origin_e"], m["origin_n"], m["cell"])


def load_dem(ctx: Context, name: str = "dem10") -> Grid:
    """A grid built by 02_terrain ("dem2" or "dem10") for the context's area, with the curated
    corrections of data/curated/dem_patches.yaml applied (dem_patch.py)."""
    from . import dem_patch

    d = ctx.paths.build(TERRAIN_STAGE)
    grid = load_grid(d, name, read_json(d / "dem.json"))
    for pid, cells in dem_patch.apply(grid).items():
        log.info("%s: DEM patch %s raised %d cells", name, pid, cells)
    return grid
