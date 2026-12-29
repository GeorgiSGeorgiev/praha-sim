from types import SimpleNamespace

import pytest

from prague_pipeline.context import StageReport
from prague_pipeline.io import read_json
from prague_pipeline.runner import build, is_built
from prague_pipeline.stages import STAGES, topo_order


def _stage(name, deps, calls):
    def run(ctx):
        calls.append(name)
        (ctx.out(name) / "x.txt").write_text(name)
        return StageReport(counts={"n": 1})

    return SimpleNamespace(STAGE=name, DEPENDS=deps, run=run)


def test_real_stages_are_discovered_in_order():
    order = topo_order(STAGES)
    assert order[0] == "01_boundaries"
    for name in order:
        for dep in STAGES[name].DEPENDS:
            assert order.index(dep) < order.index(name)


def test_topo_order_is_deterministic_and_detects_cycles():
    calls: list[str] = []
    stages = {
        "03_c": _stage("03_c", ["01_a"], calls),
        "01_a": _stage("01_a", [], calls),
        "02_b": _stage("02_b", ["01_a"], calls),
    }
    assert topo_order(stages) == ["01_a", "02_b", "03_c"]
    stages["01_a"] = _stage("01_a", ["03_c"], calls)
    with pytest.raises(RuntimeError, match="cycle"):
        topo_order(stages)


def test_build_writes_reports_and_checks_dependencies(make_ctx):
    calls: list[str] = []
    stages = {"01_a": _stage("01_a", [], calls), "02_b": _stage("02_b", ["01_a"], calls)}
    ctx = make_ctx()
    with pytest.raises(RuntimeError, match="not built"):
        build(ctx, stages, ["01_a", "02_b"], only="02_b")
    build(ctx, stages, ["01_a", "02_b"])
    assert calls == ["01_a", "02_b"]
    assert is_built(ctx, "02_b")
    rep = read_json(ctx.paths.build("02_b") / "report.json")
    assert rep["counts"] == {"n": 1} and rep["area"] == "fixture"
    # a rebuild starts from an empty stage directory
    (ctx.paths.build("01_a") / "stale.txt").write_text("old")
    build(ctx, stages, ["01_a", "02_b"], only="01_a")
    assert not (ctx.paths.build("01_a") / "stale.txt").exists()


def test_build_takes_a_part_of_the_stages(make_ctx):
    calls: list[str] = []
    order = ["01_a", "02_b", "03_c"]
    stages = {n: _stage(n, order[:k], calls) for k, n in enumerate(order)}
    ctx = make_ctx()
    build(ctx, stages, order, last="02_b")
    assert calls == ["01_a", "02_b"]
    build(ctx, stages, order, first="03_c")
    assert calls == order
    with pytest.raises(RuntimeError, match="unknown stage"):
        build(ctx, stages, order, first="04_d")


def test_a_report_takes_numbers_of_numpy(tmp_path):
    """A count left as int64 ended a pack of 38 minutes at its last line (ring 1)."""
    import numpy as np

    from prague_pipeline.io import read_json, write_json

    write_json({"n": np.int64(3), "deep": {"m": np.float32(1.5)}}, tmp_path / "r.json")
    assert read_json(tmp_path / "r.json") == {"n": 3, "deep": {"m": 1.5}}
