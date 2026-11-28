import importlib

import geopandas as gpd
import pandas as pd
from helpers import krovak, square

from prague_pipeline.areas import Area
from prague_pipeline.boundaries import select_zsj

b01 = importlib.import_module("prague_pipeline.stages.01_boundaries")


def _world():
    """Two MČ side by side (A west, B east); ZSJ z1, z2 in A, z3 in B, z4 straddling A/B."""
    e, n = krovak(14.4212, 50.0875)
    a, b = square(e - 1000, n, 1000), square(e, n, 1000)
    momc = gpd.GeoDataFrame(
        {"kod": ["500001", "500002"], "nazev": ["Praha A", "Praha B"]}, geometry=[a, b], crs="EPSG:5514"
    )
    z = [
        square(e - 1000, n, 400),
        square(e - 500, n + 500, 400),
        square(e + 500, n + 500, 400),
        square(e - 200, n, 300),
    ]
    zsj = gpd.GeoDataFrame({"kod": ["000001", "000002", "000003", "000004"]}, geometry=z, crs="EPSG:5514")
    return momc, zsj


def test_overlaps_majority_and_straddle():
    momc, zsj = _world()
    t = b01.zsj_momc_overlaps(zsj, momc)
    z = b01.attach_majority_momc(zsj, t)
    assert z["momc_kod"].tolist() == ["500001", "500001", "500002", "500001"]
    assert z["n_momc"].tolist() == [1, 1, 1, 2]
    row = t[t["zsj"] == "000004"].set_index("momc")["share"]
    assert abs(row["500001"] - 2 / 3) < 1e-3 and abs(row["500002"] - 1 / 3) < 1e-3


def test_select_zsj_rules():
    momc, zsj = _world()
    zsj = b01.attach_majority_momc(zsj, b01.zsj_momc_overlaps(zsj, momc))
    everything = Area("x", "", (0, 0, 1, 1))
    assert select_zsj(zsj, momc, everything).all()
    core = Area("x", "", (0, 0, 1, 1), districts=("Praha A",))
    assert select_zsj(zsj, momc, core).tolist() == [True, True, False, True]
    # corridor: B's ZSJ only when its representative point lies in the bbox (here: a far-away bbox)
    corr = Area("x", "", (14.0, 49.0, 14.01, 49.01), districts=("Praha A",), corridor=("Praha B",))
    assert select_zsj(zsj, momc, corr).tolist() == [True, True, False, True]
    corr = Area("x", "", (14.40, 50.08, 14.45, 50.10), districts=("Praha A",), corridor=("Praha B",))
    assert select_zsj(zsj, momc, corr).tolist() == [True, True, True, True]


def test_tiny_bbox_falls_back_to_the_zsj_under_its_centre():
    momc, zsj = _world()
    zsj = b01.attach_majority_momc(zsj, b01.zsj_momc_overlaps(zsj, momc))
    # bbox centre lies inside z1 (the south-west square) but contains no representative point
    e, n = krovak(14.4212, 50.0875)
    from pyproj import Transformer

    lon, lat = Transformer.from_crs("EPSG:5514", "EPSG:4326", always_xy=True).transform(e - 990, n + 10)
    tiny = Area("x", "", (lon - 1e-5, lat - 1e-5, lon + 1e-5, lat + 1e-5), corridor=("*",))
    assert select_zsj(zsj, momc, tiny).tolist() == [True, False, False, False]


def test_codes_are_zero_padded():
    assert b01._code(pd.Series([47724, 126993]), 6).tolist() == ["047724", "126993"]
    assert b01._code(pd.Series([1.0]), 6).tolist() == ["000001"]
