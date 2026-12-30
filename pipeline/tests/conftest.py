from __future__ import annotations

import pytest

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.context import Context
from prague_pipeline.heavy import heavy


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    """With nothing built (a fresh copy, the first job of CI) the data tests have nothing to look at."""
    if any(DATA_BUILD.glob("*/*/report.json")):  # (tools keep other things there too)
        return
    for item in items:
        if item.get_closest_marker("data"):
            item.add_marker(pytest.mark.skip(reason="nothing is built"))


def pytest_collection_finish(session: pytest.Session) -> None:
    """The data tests read the whole built city: they wait their turn like a pack (heavy.py)."""
    if not session.config.option.collectonly and any(
        i.get_closest_marker("data") and not i.get_closest_marker("skip") for i in session.items
    ):
        session.config._heavy = heavy("data tests")
        session.config._heavy.__enter__()


def pytest_sessionfinish(session: pytest.Session) -> None:
    if held := getattr(session.config, "_heavy", None):
        held.__exit__(None, None, None)


@pytest.fixture
def make_ctx(tmp_path):
    def _make(area: str = "fixture") -> Context:
        return Context.for_area(area, raw_root=tmp_path / "raw", build_root=tmp_path / "build")

    return _make
