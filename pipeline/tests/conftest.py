from __future__ import annotations

import pytest

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.context import Context


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    """With nothing built (a fresh copy, the first job of CI) the data tests have nothing to look at."""
    if DATA_BUILD.exists():
        return
    for item in items:
        if item.get_closest_marker("data"):
            item.add_marker(pytest.mark.skip(reason="nothing is built"))


@pytest.fixture
def make_ctx(tmp_path):
    def _make(area: str = "fixture") -> Context:
        return Context.for_area(area, raw_root=tmp_path / "raw", build_root=tmp_path / "build")

    return _make
