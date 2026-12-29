"""The garden data of an area: technical map (DTM) and cadastral plots (RÚIAN)."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
import shapely

from ..boundaries import area_polygon, layer
from ..buildings.inputs import _member
from ..context import Context
from ..fetch import dtm
from ..fetch.common import ensure
from ..fetch.sources import ruian_vfr
from ..geom import polygonal
from ..pack.frame import to_scene

MIN_SHARE_M2 = 20_000.0  # a district the area only touches along its edge is left out


def scene(geoms) -> np.ndarray:
    """Into the scene's metres, with crossed outlines put right."""
    out = to_scene(np.asarray(geoms, dtype=object))
    bad = ~shapely.is_valid(out)
    out[bad] = shapely.buffer(out[bad], 0)
    return out


def districts(ctx: Context) -> list[int]:
    area = area_polygon(ctx)
    m = layer(ctx, "momc")
    part = shapely.area(shapely.intersection(m.geometry.to_numpy(), area))
    return sorted(int(k) for k in m["kod"][part > MIN_SHARE_M2])


def fetch(ctx: Context) -> list:
    """The DTM file of every district of the area."""
    kods = districts(ctx)
    with ThreadPoolExecutor(3) as pool:  # (the server answers slowly: they wait, they do not compute)
        list(pool.map(lambda k: _warm(ctx, "dtm", dtm.district(k), dtm.transport), kods))
    return [ensure(ctx, "dtm", dtm.district(k), transport=dtm.transport) for k in kods]


def _warm(ctx: Context, source: str, rem, get) -> None:
    """Fetches the file under its name; `ensure` then finds it and writes the manifest, one at a time."""
    path = ctx.paths.raw(source) / rem.name
    if not path.exists():
        tmp = path.with_name(path.name + ".part")
        get(rem.url, tmp)
        tmp.replace(path)


def read_dtm(files, name: str) -> gpd.GeoDataFrame:
    """The DTM's `lines` or `areas` of all districts. (A shape on a border is in both files.)"""
    d = pd.concat([dtm.read(f, name) for f in files], ignore_index=True)
    key = pd.Series(shapely.to_wkb(shapely.normalize(d.geometry.to_numpy())))
    return d[~key.duplicated().to_numpy()].reset_index(drop=True)


def read_plots(ctx: Context, box) -> gpd.GeoDataFrame:
    """Cadastral plots (RÚIAN): number, land type, polygon. The file has no owners."""
    src = _member(ensure(ctx, "ruian_vfr", ruian_vfr()), ".xml")
    d = pyogrio.read_dataframe(
        src, sql="SELECT Id, DruhPozemkuKod, ZpusobyVyuzitiPozemku, OriginalniHranice FROM Parcely"
    )
    d = d.rename(columns={"Id": "id", "DruhPozemkuKod": "land", "ZpusobyVyuzitiPozemku": "use"})
    d = d.set_geometry(polygonal(d.geometry.to_numpy()))
    b = d.geometry.bounds.to_numpy()
    e0, n0, e1, n1 = box
    hit = (b[:, 2] > e0) & (b[:, 0] < e1) & (b[:, 3] > n0) & (b[:, 1] < n1)
    return d[hit].sort_values("id").reset_index(drop=True)
