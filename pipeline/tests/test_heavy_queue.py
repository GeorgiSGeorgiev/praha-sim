"""One heavy job at a time: the queue, in Python and in Node, and beside another tool's lock."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time

import pytest

from prague_pipeline import heavy
from prague_pipeline.areas import REPO_ROOT

SLOT = REPO_ROOT / "web" / "tests" / "tools" / "slot.mjs"


@pytest.fixture(autouse=True)
def _as_on_the_pc(monkeypatch):
    monkeypatch.delenv("CI", raising=False)
    monkeypatch.delenv(heavy.HELD, raising=False)


def test_the_holder_is_alone_and_what_it_starts_does_not_queue_again(tmp_path):
    with heavy.heavy("one", tmp_path, wait_s=0.05):
        assert (tmp_path / "lock" / "owner.json").exists()
        with heavy.heavy("inside", tmp_path, wait_s=0.05, patience_s=0.2):
            pass
        del os.environ[heavy.HELD]  # as another process would come
        with pytest.raises(RuntimeError, match="gave up"):
            with heavy.heavy("two", tmp_path, wait_s=0.05, patience_s=0.2):
                pass
    assert not (tmp_path / "lock").exists() and not list((tmp_path / "queue").iterdir())


def test_the_other_tools_lock_is_waited_for_and_held(tmp_path):
    other = tmp_path / "slot.lock"
    (tmp_path / "also").write_text(str(other))
    other.mkdir()
    (other / "who").write_text("sh 10:00:00\n")
    with pytest.raises(RuntimeError, match="gave up"):
        with heavy.heavy("x", tmp_path, wait_s=0.05, patience_s=0.2):
            pass
    old = time.time() - heavy.FORGOTTEN_S - 60
    os.utime(other, (old, old))  # forgotten, as slot.sh counts it
    with heavy.heavy("x", tmp_path, wait_s=0.05, patience_s=5):
        assert (other / "who").read_text().startswith("x pid=")
    assert not other.exists()


def test_a_pack_waits_for_memory(monkeypatch):
    monkeypatch.setattr(heavy, "free_gb", lambda: 0.5)
    with pytest.raises(RuntimeError, match="0.5 GB of memory free"):
        heavy.wait_for_memory(3, patience_s=0.1, wait_s=0.05)
    monkeypatch.undo()
    assert heavy.free_gb() > 0


@pytest.mark.skipif(not shutil.which("node"), reason="no node")
def test_node_and_python_keep_each_other_out(tmp_path):
    hold = (
        f"import {{ holdSlot }} from '{SLOT.as_uri()}';"
        "await holdSlot('node', process.argv[1]); console.log('held');"
        "process.stdin.once('data', () => process.exit(0));"
    )
    node = subprocess.Popen(
        ["node", "--input-type=module", "-e", hold, str(tmp_path)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
        env={k: v for k, v in os.environ.items() if k not in ("CI", heavy.HELD)},
    )
    try:
        while "held" not in (line := node.stdout.readline()):
            assert line, "node ended without the lock"
        with pytest.raises(RuntimeError, match="gave up"):
            with heavy.heavy("python", tmp_path, wait_s=0.05, patience_s=0.3):
                pass
        node.communicate("go\n", timeout=30)
        with heavy.heavy("python", tmp_path, wait_s=0.05, patience_s=5):
            code = (
                "import sys; from pathlib import Path; from prague_pipeline.heavy import heavy\n"
                "with heavy('again', Path(sys.argv[1]), wait_s=0.05, patience_s=0.3): pass"
            )
            env = {k: v for k, v in os.environ.items() if k != heavy.HELD}
            late = subprocess.run([sys.executable, "-c", code, str(tmp_path)], env=env, capture_output=True)
            assert late.returncode and b"gave up" in late.stderr
    finally:
        node.kill()
