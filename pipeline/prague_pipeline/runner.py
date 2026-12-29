"""Runs stages for an area: cleans the stage directory, runs it, writes report.json."""

from __future__ import annotations

import datetime as dt
import shutil
import time
from types import ModuleType

from .context import Context, StageReport
from .io import REPORT, read_json, write_json


def report_path(ctx: Context, stage: str):
    return ctx.paths.build(stage) / REPORT


def is_built(ctx: Context, stage: str) -> bool:
    return report_path(ctx, stage).exists()


def load_report(ctx: Context, stage: str) -> dict | None:
    p = report_path(ctx, stage)
    return read_json(p) if p.exists() else None


def run_stage(ctx: Context, name: str, mod: ModuleType) -> StageReport:
    for dep in getattr(mod, "DEPENDS", []):
        if not is_built(ctx, dep):
            raise RuntimeError(f"{name}: dependency {dep} is not built for area '{ctx.area.name}'")
    out = ctx.paths.build(name)
    if out.exists():
        shutil.rmtree(out)  # idempotent: a stage always rebuilds its whole directory
    out.mkdir(parents=True)
    ctx.inputs = {}
    ctx.warnings = []
    ctx.log.info("[%s] %s: start", ctx.area.name, name)
    t0 = time.perf_counter()
    rep: StageReport = mod.run(ctx)
    secs = round(time.perf_counter() - t0, 1)
    warnings = ctx.warnings + [w for w in rep.warnings if w not in ctx.warnings]
    write_json(
        {
            "stage": name,
            "area": ctx.area.name,
            "finished": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
            "seconds": secs,
            "counts": rep.counts,
            "warnings": warnings,
            "inputs": dict(sorted(ctx.inputs.items())),
            "outputs": dict(sorted(rep.outputs.items())),
        },
        out / REPORT,
    )
    ctx.log.info("[%s] %s: done in %.1f s, %d warning(s)", ctx.area.name, name, secs, len(warnings))
    return rep


def build(
    ctx: Context,
    stages: dict[str, ModuleType],
    order: list[str],
    only: str | None = None,
    first: str | None = None,
    last: str | None = None,
) -> None:
    """All stages in order, `only` one, or those from `first` to `last` (CI shares them among its jobs)."""
    for name in (only, first, last):
        if name is not None and name not in stages:
            raise RuntimeError(f"unknown stage {name!r}; known: {', '.join(order)}")
    a = order.index(first) if first else 0
    b = order.index(last) + 1 if last else len(order)
    for name in [only] if only else order[a:b]:
        run_stage(ctx, name, stages[name])
