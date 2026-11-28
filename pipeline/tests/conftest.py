from __future__ import annotations

import pytest

from prague_pipeline.context import Context


@pytest.fixture
def make_ctx(tmp_path):
    def _make(area: str = "fixture") -> Context:
        return Context.for_area(area, raw_root=tmp_path / "raw", build_root=tmp_path / "build")

    return _make
