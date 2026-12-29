from types import SimpleNamespace

import pytest

from prague_pipeline.pack import aside


def _ctx():
    ctx = SimpleNamespace(warnings=["before"])
    ctx.warn = ctx.warnings.append
    return ctx


def test_results_keep_the_order_and_the_warnings(monkeypatch):
    monkeypatch.setenv("PP_WORKERS", "3")
    base = 10
    assert aside.fork_map(lambda i: base + i, range(7)) == [10, 11, 12, 13, 14, 15, 16]
    ctx = _ctx()

    def work(a, b):
        ctx.warn("too big")
        return a * b

    assert aside.Aside(ctx, work, 6, 7).result() == 42
    assert ctx.warnings == ["before", "too big"]


def test_a_failure_beside_stops_the_pack():
    def broken():
        raise ValueError("no such street")

    with pytest.raises((ValueError, RuntimeError), match="no such street"):
        aside.Aside(_ctx(), broken).result()
