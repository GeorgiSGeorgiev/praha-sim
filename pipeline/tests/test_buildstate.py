"""Out of date is never taken for fresh: fingerprints, their order, the lock, adopting, publishing."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from types import ModuleType

import pytest

from prague_pipeline import fingerprint as fpr
from prague_pipeline import locks, publish
from prague_pipeline.adopt import adopt
from prague_pipeline.context import StageReport
from prague_pipeline.runner import build, touch
from prague_pipeline.stages import STAGES, topo_order


@pytest.fixture
def world(tmp_path, make_ctx):
    """Two stages of a made-up package: a reads a curated file and a raw one through a helper."""
    pkg = tmp_path / "fake_pipe"
    (pkg / "stages").mkdir(parents=True)
    (pkg / "__init__.py").write_text("")
    (pkg / "stages" / "__init__.py").write_text("")
    (pkg / "helper.py").write_text("def load(n):\n    return n\n")
    (pkg / "deeper.py").write_text("X = 1\n")
    (pkg / "helper.ini").write_text("a=1\n")
    (pkg / "stages" / "a.py").write_text("from ..helper import load\nload('places')\n")
    (pkg / "stages" / "b.py").write_text("def run():\n    from .. import deeper\n")
    curated = tmp_path / "curated"
    curated.mkdir()
    (curated / "places.K1.yaml").write_text("- id: one\n")
    (curated / "radio.yaml").write_text("- id: two\n")
    (curated / "late.yaml").write_text("- id: three\n")
    ctx = make_ctx()
    raw = ctx.paths.raw("x") / "src.bin"
    raw.write_bytes(b"1234")
    calls: list[str] = []

    def stage(name, module, deps):
        mod = ModuleType(f"fake_pipe.stages.{module}")
        mod.DEPENDS = deps

        def run(ctx):
            calls.append(name)
            if name == "01_a":
                ctx.inputs["x/src.bin"] = fpr._file_sha(raw)
                (curated / f"{'la'}{'te'}.yaml").read_text()  # a name no literal shows
            ctx.out(name)
            return StageReport()

        mod.run = run
        return mod

    stages = {"01_a": stage("01_a", "a", []), "02_b": stage("02_b", "b", ["01_a"])}

    def sources():
        return fpr.Sources(pkg, curated, tmp_path / "uv.lock")

    class World:
        pass

    w = World()
    w.ctx, w.stages, w.order, w.pkg, w.curated, w.raw, w.calls = (
        ctx, stages, ["01_a", "02_b"], pkg, curated, raw, calls,
    )  # fmt: skip
    w.sources = sources
    w.build = lambda **kw: build(ctx, stages, w.order, sources=sources(), **kw)
    w.states = lambda: {n: s for n, s in fpr.states(ctx, stages, w.order, sources()).items()}
    return w


def test_only_what_is_out_of_date_is_built(world):
    assert world.build() == ["01_a", "02_b"]
    assert world.build() == []
    assert world.build(force=True) == ["01_a", "02_b"]
    assert world.build(only="02_b") == ["02_b"]


@pytest.mark.parametrize(
    ("path", "text", "word"),
    [
        ("pkg/helper.py", "def load(n):\n    return n + n\n", "helper.py"),
        ("pkg/stages/a.py", "from ..helper import load\nload('places', 2)\n", "stages/a.py"),
        ("curated/places.K1.yaml", "- id: other\n", "places.K1.yaml"),
        ("curated/places.K2.yaml", "- id: new\n", "places.K2.yaml"),
        ("curated/late.yaml", "- id: changed\n", "late.yaml"),
    ],
)
def test_a_change_puts_the_stage_and_those_after_it_out_of_date(world, path, text, word):
    world.build()
    base, rel = path.split("/", 1)
    ((world.pkg if base == "pkg" else world.curated) / rel).write_text(text)
    found = world.states()
    assert found["01_a"].state == fpr.STALE and word in found["01_a"].reasons[0]
    assert found["02_b"].state == fpr.STALE
    assert world.build() == ["01_a", "02_b"]


def test_comments_layout_and_other_files_do_not_count(world):
    world.build()
    (world.pkg / "helper.py").write_text("# why\ndef load(n):\n\n    return n\n")
    (world.pkg / "unused.py").write_text("Y = 2\n")
    (world.curated / "radio.yaml").write_text("- id: changed\n")
    assert world.build() == []


def test_an_import_inside_a_function_counts_for_its_stage_alone(world):
    world.build()
    (world.pkg / "deeper.py").write_text("X = 2\n")
    assert world.build() == ["02_b"]


def test_a_raw_file_that_differs_counts_one_gone_or_only_touched_does_not(world):
    world.build()
    os.utime(world.raw, (1, 1))
    assert world.build() == []
    world.raw.write_bytes(b"12345")
    assert world.states()["01_a"].state == fpr.STALE
    world.raw.unlink()
    assert world.states()["01_a"].state == fpr.FRESH


def test_a_tool_that_writes_into_a_stage_puts_those_after_it_out_of_date(world):
    world.build()
    touch(world.ctx, "01_a")
    assert [s.state for s in world.states().values()] == [fpr.FRESH, fpr.STALE]


def test_a_build_that_broke_off_reads_as_not_built(world):
    world.build()

    def fail(ctx):
        raise ValueError("broke")

    world.stages["01_a"].run = fail
    with pytest.raises(ValueError):
        world.build(force=True)
    assert [s.state for s in world.states().values()] == [fpr.MISSING, fpr.STALE]


def _strip(world):
    for name in world.order:
        p = world.ctx.paths.build(name) / "report.json"
        rep = json.loads(p.read_text())
        del rep["fingerprint"]
        p.write_text(json.dumps(rep))


def test_old_outputs_are_unknown_until_adopted_with_confirmation(world):
    world.build()
    _strip(world)
    old = time.time() - 3600
    for p in [*world.pkg.rglob("*.py"), *world.curated.iterdir()]:
        os.utime(p, (old, old))
    assert world.states()["01_a"].state == fpr.UNKNOWN
    args = (world.ctx, world.stages, world.order)
    assert adopt(*args, False, sources=world.sources()) == ["01_a", "02_b"]
    assert world.states()["01_a"].state == fpr.UNKNOWN  # (only listed)
    adopt(*args, True, sources=world.sources())
    assert [s.state for s in world.states().values()] == [fpr.FRESH, fpr.FRESH]


def test_a_stage_with_a_sign_against_it_is_adopted_only_by_name(world):
    world.build()
    _strip(world)
    later = time.time() + 3600
    os.utime(world.pkg / "helper.py", (later, later))
    args = (world.ctx, world.stages, world.order)
    assert adopt(*args, True, sources=world.sources()) == []
    assert adopt(*args, True, despite=("01_a",), sources=world.sources()) == ["01_a", "02_b"]


def test_a_raw_file_renewed_since_keeps_a_stage_unknown(world):
    world.build()
    _strip(world)
    old = time.time() - 3600
    for p in [*world.pkg.rglob("*.py"), *world.curated.iterdir()]:
        os.utime(p, (old, old))
    world.raw.write_bytes(b"renewed")
    args = (world.ctx, world.stages, world.order)
    assert adopt(*args, True, sources=world.sources()) == []
    assert adopt(*args, True, despite=("01_a",), sources=world.sources()) == ["01_a", "02_b"]
    assert world.states()["02_b"].state == fpr.FRESH


def test_the_hash_of_a_raw_file_is_the_one_the_fetch_records(tmp_path, make_ctx):
    from prague_pipeline.fetch import common

    ctx = make_ctx()
    d = ctx.paths.raw("s")
    (d / "f.zip").write_bytes(b"x" * 1000)
    common.ensure(ctx, "s", common.Remote("https://example.test/f.zip", "f.zip", pinned=False))
    assert ctx.inputs["s/f.zip"] == fpr._file_sha(d / "f.zip")


def test_the_lock_of_a_dead_process_is_taken_over_that_of_a_live_one_is_not(tmp_path):
    lock = locks.DirLock(tmp_path / "l", "me")
    assert lock.try_acquire()
    assert not locks.DirLock(tmp_path / "l", "you").try_acquire()
    lock.release()
    code = (
        "import sys; from prague_pipeline.locks import DirLock; "
        "assert DirLock(sys.argv[1], 'gone').try_acquire()"
    )
    subprocess.run([sys.executable, "-c", code, str(tmp_path / "l")], check=True)
    assert (tmp_path / "l").exists()
    with locks.DirLock(tmp_path / "l", "you") as mine:
        assert mine.owner()["who"] == "you"
    assert not (tmp_path / "l").exists()


def test_a_running_process_is_not_ended_by_looking(tmp_path):
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    try:
        assert locks.process_start(child.pid)
        time.sleep(0.3)
        assert child.poll() is None
    finally:
        child.kill()
        child.wait()
    assert locks.process_start(child.pid) is None


def test_every_stage_declares_what_it_reads():
    """A stage that names another's output must build after it: else a change there goes unseen."""
    sources = fpr.Sources()
    order = topo_order(STAGES)
    above: dict[str, set[str]] = {}
    for name in order:
        deps = STAGES[name].DEPENDS
        above[name] = set(deps).union(*(above[d] for d in deps))
        module = f"prague_pipeline.stages.{name}"
        hidden = (sources.literals(module) & set(STAGES)) - above[name] - {name}
        assert not hidden, f"{name} reads {sorted(hidden)} without depending on it"


def test_no_stage_reaches_the_build_tools():
    """Else a change to `pp` itself would put the pack of 40 minutes out of date."""
    sources = fpr.Sources()
    tools = ("adopt", "cli", "fingerprint", "heavy", "locks", "publish", "runner", "trial")
    for name in STAGES:
        reached = set(sources.closure(f"prague_pipeline.stages.{name}"))
        assert not reached & {f"prague_pipeline.{t}" for t in tools}, name


def test_the_index_has_to_name_every_file(tmp_path):
    idx = {
        "globals": {"codes": "codes.json"},
        "tiles": [{"tx": 0, "tz": -1, "bytes": [1, 1], "attrBytes": 1}],
        "tilePath": "tiles/{lod}/{tx}_{tz}.bin.gz",
        "attrPath": "attrs/{tx}_{tz}.json.gz",
        "gardens": {"path": "gardens/{key}.json.gz", "has": ["0_0"]},
    }
    files = publish.named_files(idx)
    for f in files - {"gardens/0_0.json.gz"}:
        (tmp_path / f).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / f).write_text("x")
    (tmp_path / "index.json").write_text(json.dumps(idx))
    (tmp_path / "stray.json").write_text("x")
    assert publish.check_index(tmp_path) == [
        "named by index.json but missing: gardens/0_0.json.gz",
        "published but not named by index.json: stray.json",
    ]


def test_publish_refuses_what_is_out_of_date_or_being_built(make_ctx, tmp_path, monkeypatch, capsys):
    monkeypatch.delenv("CI", raising=False)
    ctx = make_ctx()
    out = ctx.paths.build("14_pack") / "out"
    out.mkdir(parents=True)
    (out / "index.json").write_text("{}")
    assert publish.publish(ctx, tmp_path / "web") == 1
    assert "not built" in capsys.readouterr().out
    with locks.area_lock(ctx.paths.build_root, "fixture", "build"):
        assert publish.publish(ctx, tmp_path / "web") == 1
        assert "taken by build" in capsys.readouterr().out
    assert not (tmp_path / "web").exists()
