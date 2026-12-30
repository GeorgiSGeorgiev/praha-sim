"""Locks between processes on this PC: a directory with its owner in it (mkdir is atomic).

The owner's process id and start time are written down, so the lock of a process that died is
recognised and taken over. The same layout is read by web/tests/tools/slot.mjs.
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

OWNER = "owner.json"
GRACE_S = 10.0  # a lock directory without its owner yet is one being taken right now


def process_start(pid: int) -> str | None:
    """A mark of when the process started (its id may be used again), or None if it does not run."""
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.OpenProcess.restype = wintypes.HANDLE
        h = k.OpenProcess(0x1000, False, pid)  # query only: os.kill(pid, 0) would END it on Windows
        if not h:
            return "?" if ctypes.get_last_error() == 5 else None  # 5: another user's, so it runs
        try:
            code = wintypes.DWORD()
            times = [wintypes.FILETIME() for _ in range(4)]
            k.GetExitCodeProcess(wintypes.HANDLE(h), ctypes.byref(code))
            if code.value != 259:  # STILL_ACTIVE
                return None
            k.GetProcessTimes(wintypes.HANDLE(h), *(ctypes.byref(t) for t in times))
            return f"{times[0].dwHighDateTime:x}{times[0].dwLowDateTime:08x}"
        finally:
            k.CloseHandle(wintypes.HANDLE(h))
    try:
        stat = Path(f"/proc/{pid}/stat").read_text()
        return stat.rsplit(")", 1)[1].split()[19]
    except FileNotFoundError:
        if sys.platform == "linux":
            return None
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return None
    except PermissionError:
        pass
    return "?"


def alive(owner: dict) -> bool:
    now = process_start(int(owner.get("pid", -1)))
    if now is None:
        return False
    was = owner.get("start")  # (another language writes none)
    return not was or now == "?" or was == now


class Busy(RuntimeError):
    pass


class DirLock:
    def __init__(self, path: Path, who: str):
        self.path, self.who = Path(path), who
        self.held = False

    def owner(self) -> dict | None:
        try:
            return json.loads((self.path / OWNER).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def _dead(self) -> dict | None:
        """The owner to take over from, or None while the lock is good."""
        owner = self.owner()
        if owner is not None:
            return None if alive(owner) else owner
        try:
            age = time.time() - self.path.stat().st_mtime
        except OSError:
            return None
        return {"who": "?", "pid": 0} if age > GRACE_S and not any(self.path.iterdir()) else None

    def try_acquire(self) -> bool:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        for _ in range(2):
            try:
                self.path.mkdir()
            except FileExistsError:
                dead = self._dead()
                if dead is None or not self._remove(dead):
                    return False
                print(f"[lock] taking over from {dead['who']} (process {dead['pid']} is gone)")
                continue
            owner = {
                "who": self.who,
                "pid": os.getpid(),
                "start": process_start(os.getpid()),
                "since": time.strftime("%Y-%m-%d %H:%M:%S"),
            }
            (self.path / OWNER).write_text(json.dumps(owner), encoding="utf-8")
            self.held = True
            return True
        return False

    def _remove(self, dead: dict) -> bool:
        """Renamed aside first: of two that saw the same dead owner only one takes it away."""
        aside = self.path.with_name(f"{self.path.name}.dead-{os.getpid()}")
        try:
            self.path.rename(aside)
        except OSError:
            return False
        owner = DirLock(aside, "").owner()
        if owner is not None and owner.get("pid") != dead["pid"]:
            aside.rename(self.path)  # (someone else had already taken it anew)
            return False
        (aside / OWNER).unlink(missing_ok=True)
        aside.rmdir()
        return True

    def describe(self) -> str:
        o = self.owner()
        return f"{o['who']} (process {o['pid']}, since {o.get('since', '?')})" if o else "somebody"

    def release(self) -> None:
        if self.held and (self.owner() or {}).get("pid") == os.getpid():
            (self.path / OWNER).unlink(missing_ok=True)
            self.path.rmdir()
        self.held = False

    def __enter__(self) -> DirLock:
        if not self.try_acquire():
            raise Busy(f"{self.path.name}: taken by {self.describe()}")
        return self

    def __exit__(self, *exc) -> None:
        self.release()


def area_lock(build_root: Path, area: str, who: str) -> DirLock:
    """One build or publish of an area at a time."""
    return DirLock(build_root / area / ".lock", who)
