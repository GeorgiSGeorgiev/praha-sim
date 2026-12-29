"""Independent parts of the pack side by side. A child process is a copy of this one (fork), so it has
every table without handing it over; only the results travel. Windows has no fork: there all runs in one
go, with the same result. Results come back in the order of the items, never in the order they end."""

from __future__ import annotations

import multiprocessing as mp
import os
from collections.abc import Callable, Iterable
from typing import Any

from ..context import Context

_job: Callable | None = None


def workers() -> int:
    """How many processes: PP_WORKERS, else one for each core; 1 where there is no fork."""
    if "fork" not in mp.get_all_start_methods():
        return 1
    return max(1, int(os.environ.get("PP_WORKERS") or os.cpu_count() or 1))


def _call(item: Any) -> Any:
    assert _job is not None
    return _job(item)


def fork_map(fn: Callable, items: Iterable, chunk: int = 1) -> list:
    """[fn(i) for i in items]; what `fn` changes outside its result is lost."""
    global _job
    items = list(items)
    n = min(workers(), len(items))
    if n < 2 or mp.current_process().daemon:
        return [fn(i) for i in items]
    _job = fn
    try:
        with mp.get_context("fork").Pool(n) as pool:
            return pool.map(_call, items, chunksize=chunk)
    finally:
        _job = None


class Aside:
    """fn(*args) in a process of its own while this one goes on; `result()` waits for it."""

    def __init__(self, ctx: Context, fn: Callable, *args: Any) -> None:
        self.ctx, self.fn, self.args, self.proc = ctx, fn, args, None
        if workers() > 1:
            fork = mp.get_context("fork")
            self.pipe, end = fork.Pipe(duplex=False)
            self.proc = fork.Process(target=self._run, args=(end,))
            self.proc.start()
            end.close()

    def _run(self, end) -> None:
        said = len(self.ctx.warnings)
        try:
            end.send((self.fn(*self.args), self.ctx.warnings[said:], None))
        except Exception as e:  # noqa: BLE001 (it is raised again in the parent)
            end.send((None, [], f"{type(e).__name__}: {e}"))

    def result(self) -> Any:
        if self.proc is None:
            return self.fn(*self.args)
        try:
            value, warned, error = self.pipe.recv()
        except EOFError:
            value, warned, error = None, [], "the process ended without a result"
        self.proc.join()
        if error:
            raise RuntimeError(f"{self.fn.__name__} (beside the pack): {error}")
        self.ctx.warnings.extend(warned)
        return value
