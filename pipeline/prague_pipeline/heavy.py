"""One heavy job at a time on this PC: packs, data tests, browser runs and measurements.

The queue is `.heavy/` at the repository's root (never committed), shared with
web/tests/tools/slot.mjs: `queue/<ms>-<pid>` tickets, first come first served, and `lock/` with its
owner. Whoever holds it runs alone. `.heavy/also` may name the lock directory of another tool
(a `slot.sh` in a session's notes folder): then that one is held too. CI does not queue.
"""

from __future__ import annotations

import os
import sys
import threading
import time
from contextlib import contextmanager
from pathlib import Path

from .areas import REPO_ROOT
from .locks import DirLock, alive

ROOT = REPO_ROOT / ".heavy"
HELD = "PRAHA_HEAVY"  # the holder's process id: what it starts does not queue again
FORGOTTEN_S = 25 * 60  # (slot.sh drops a lock this old; the holder keeps its own young)
MIN_FREE_GB = float(os.environ.get("PRAHA_PACK_MIN_GB", "3"))
WAIT_S = 5.0


def free_gb() -> float | None:
    if sys.platform == "win32":
        import ctypes

        class Status(ctypes.Structure):
            _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong)] + [
                (n, ctypes.c_ulonglong) for n in ("total", "free", "tp", "fp", "tv", "fv", "xv")
            ]

        s = Status(length=ctypes.sizeof(Status))
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(s))
        return s.free / 2**30
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            if line.startswith("MemAvailable:"):
                return int(line.split()[1]) / 2**20
    except OSError:
        pass
    return None


def wait_for_memory(need_gb: float = MIN_FREE_GB, patience_s: float = 1800, wait_s: float = 30) -> None:
    """A pack with too little memory takes twice as long and slows the whole PC: better to wait."""
    if os.environ.get("CI"):
        return
    end = time.monotonic() + patience_s
    said = False
    while (free := free_gb()) is not None and free < need_gb:
        if time.monotonic() > end:
            raise RuntimeError(
                f"only {free:.1f} GB of memory free, the pack wants {need_gb:.1f}: close browsers or"
                " set PRAHA_PACK_MIN_GB"
            )
        if not said:
            print(f"[heavy] {free:.1f} GB free, waiting for {need_gb:.1f}", flush=True)
            said = True
        time.sleep(wait_s)


def _first(queue: Path, mine: Path) -> bool:
    """Whether no live ticket is older than mine; those of dead processes are dropped."""
    for t in sorted(queue.iterdir()):
        if t == mine:
            return True
        if alive({"pid": int(t.name.rsplit("-", 1)[1])}):
            return False
        t.unlink(missing_ok=True)
    return True


class _Also:
    """The other tool's lock: a directory with a file `who`, kept young while held."""

    def __init__(self, path: Path, who: str):
        self.path, self.who = path, who

    def try_acquire(self) -> bool:
        try:
            self.path.mkdir()
        except FileExistsError:
            try:
                said = (self.path / "who").read_text(encoding="utf-8")
                age = time.time() - self.path.stat().st_mtime
            except OSError:
                return False
            pid = said.partition(" pid=")[2].strip()
            if age < FORGOTTEN_S and not (pid.isdigit() and not alive({"pid": int(pid)})):
                return False
            self.release()
            return False
        except OSError:
            return True  # (its folder is gone: nothing to share with)
        (self.path / "who").write_text(f"{self.who} pid={os.getpid()}\n", encoding="utf-8")
        return True

    def release(self) -> None:
        (self.path / "who").unlink(missing_ok=True)
        try:
            self.path.rmdir()
        except OSError:
            pass


@contextmanager
def heavy(who: str, root: Path = ROOT, wait_s: float = WAIT_S, patience_s: float = 4 * 3600):
    """Waits its turn, holds the PC, gives it back. Nothing in CI or inside another holder."""
    holder = os.environ.get(HELD, "")
    if os.environ.get("CI") or (holder.isdigit() and alive({"pid": int(holder)})):
        yield
        return
    queue = root / "queue"
    queue.mkdir(parents=True, exist_ok=True)
    mine = queue / f"{int(time.time() * 1000):015d}-{os.getpid()}"
    mine.write_text(who, encoding="utf-8")
    lock = DirLock(root / "lock", who)
    end = time.monotonic() + patience_s
    also = None
    stop = threading.Event()

    def wait(on: str) -> None:
        if time.monotonic() > end:
            raise RuntimeError(f"{who}: gave up waiting for {on}")
        time.sleep(wait_s)

    try:
        told = False
        while not (_first(queue, mine) and lock.try_acquire()):
            if not told:
                print(f"[heavy] {who} waits: {lock.describe()} is at work", flush=True)
                told = True
            wait(lock.describe())
        named = root / "also"
        if named.exists():
            other = _Also(Path(named.read_text(encoding="utf-8-sig").strip()), who)
            while not other.try_acquire():
                wait(str(other.path))
            also = other

            def keep_young() -> None:
                while not stop.wait(60):
                    try:
                        os.utime(other.path)
                    except OSError:
                        pass

            threading.Thread(target=keep_young, daemon=True).start()
        os.environ[HELD] = str(os.getpid())
        print(f"[heavy] {who} has the PC", flush=True)
        yield
    finally:
        stop.set()
        if os.environ.get(HELD) == str(os.getpid()):
            del os.environ[HELD]
        if also:
            also.release()
        lock.release()
        mine.unlink(missing_ok=True)
