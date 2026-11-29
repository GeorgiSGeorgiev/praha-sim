"""Shared helpers for synthetic test geometry (EPSG:5514 near Prague)."""

from __future__ import annotations

from pyproj import Transformer
from shapely.geometry import box

_T = Transformer.from_crs("EPSG:4326", "EPSG:5514", always_xy=True)


def krovak(lon: float, lat: float) -> tuple[float, float]:
    return _T.transform(lon, lat)


def square(e: float, n: float, size: float):
    return box(e, n, e + size, n + size)


def built_areas(stage: str) -> list[str]:
    """Areas (PP_AREAS or all) whose `stage` has been built; used by the -m data tests."""
    import os

    from prague_pipeline.areas import AREAS, DATA_BUILD

    names = os.environ["PP_AREAS"].split(",") if os.environ.get("PP_AREAS") else sorted(AREAS)
    return [a for a in names if (DATA_BUILD / a / stage / "report.json").exists()]


def area_params(stage: str):
    import pytest

    areas = built_areas(stage)
    return pytest.mark.parametrize("area", areas or [pytest.param(None, marks=pytest.mark.skip("not built"))])
