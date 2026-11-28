import io
import zipfile

import numpy as np
import pytest
import tifffile

from prague_pipeline.terrain import (
    Grid,
    crop,
    downsample,
    fill_holes,
    mosaic,
    parse_world_file,
    read_zipped_geotiff,
)


def _zip_tile(path, data, west, north, cell=5.0):
    buf = io.BytesIO()
    tifffile.imwrite(buf, data.astype(np.float32), compression="lzw", predictor=True, tile=(16, 16))
    tfw = f"{cell}\n0\n0\n{-cell}\n{west + cell / 2}\n{north - cell / 2}\n"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("TILE.tif", buf.getvalue())
        z.writestr("TILE.tfw", tfw)
    return path


def test_world_file_uses_pixel_centres():
    cell, west, north = parse_world_file("5\n0\n0\n-5\n-757497.5\n-1034002.5\n")
    assert (cell, west, north) == (5.0, -757500.0, -1034000.0)
    with pytest.raises(ValueError):
        parse_world_file("5\n0.1\n0\n-5\n0\n0\n")


def test_zipped_lzw_float_tiff_roundtrip(tmp_path):
    data = np.arange(32 * 48, dtype=np.float32).reshape(32, 48)
    data[0, 0] = -9999
    g = read_zipped_geotiff(_zip_tile(tmp_path / "t.zip", data, -745000, -1042000))
    assert g.data.shape == (32, 48) and np.isnan(g.data[0, 0]) and g.data[1, 1] == data[1, 1]
    assert g.bounds == (-745000, -1042000 - 32 * 5, -745000 + 48 * 5, -1042000)


def test_mosaic_aligns_tiles_and_pads_to_10m():
    a = Grid(np.ones((2, 2), np.float32), -1005.0, 2000.0, 5.0)  # west edge not a multiple of 10
    b = Grid(np.full((2, 2), 2, np.float32), -995.0, 2000.0, 5.0)
    m = mosaic([a, b], align=10.0)
    assert (m.origin_e, m.origin_n) == (-1010.0, 2000.0)
    assert m.data.shape == (2, 6)  # -1010 .. -980 after padding both edges to 10 m
    assert np.isnan(m.data[0, 0]) and m.data[0, 1] == 1 and m.data[0, 3] == 2 and np.isnan(m.data[0, 5])


def test_downsample_crop_and_fill():
    d = np.arange(16, dtype=np.float32).reshape(4, 4)
    d[0, 1] = np.nan
    g = Grid(d, 0.0, 20.0, 5.0)
    ten = downsample(g, 2)
    assert ten.cell == 10 and ten.data.shape == (2, 2)
    assert ten.data[0, 0] == pytest.approx((0 + 4 + 5) / 3)  # NaN ignored
    c = crop(g, (5.0, 6.0, 14.0, 14.0), align=10.0)
    assert (c.origin_e, c.origin_n, c.data.shape) == (0.0, 20.0, (4, 4))
    holes = d.copy()
    assert fill_holes(holes) == 1 and not np.isnan(holes).any()
    assert holes[0, 1] == pytest.approx(np.nanmean([0, 2, 4, 5, 6]))


def test_bilinear_sample():
    g = Grid(np.array([[0, 10], [20, 30]], np.float32), 0.0, 20.0, 10.0)
    # centres: (5, 15)=0, (15, 15)=10, (5, 5)=20, (15, 5)=30
    v = g.sample(np.array([5.0, 10.0, 15.0, 100.0]), np.array([15.0, 10.0, 5.0, 10.0]))
    assert v[0] == 0 and v[1] == pytest.approx(15) and v[2] == 30 and np.isnan(v[3])
