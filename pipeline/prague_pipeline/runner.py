"""Runs stages for an area: which are out of date, in what order, and writes each report.json.

A stage runs in an empty directory and writes its report only at the end, with the fingerprint of
what it was made of (fingerprint.py): a build that broke off reads as not built.
"""

from __future__ import annotations

import datetime as dt
import shutil
import time
from types import ModuleType

from . import fingerprint as fpr
from .context import Context, StageReport
from .io import REPORT, read_json, write_json


def report_path(ctx: Context, stage: str):
    return ctx.paths.build(stage) / REPORT


def is_built(ctx: Context, stage: str) -> bool:
    return report_path(ctx, stage).exists()


def load_report(ctx: Context, stage: str) -> dict | None:
    p = report_path(ctx, stage)
    return read_json(p) if p.exists() else None


def run_stage(ctx: Context, name: str, mod: ModuleType, sources: fpr.Sources | None = None) -> StageReport:
    deps = list(getattr(mod, "DEPENDS", []))
    for dep in deps:
        if not is_built(ctx, dep):
            raise RuntimeError(f"{name}: dependency {dep} is not built for area '{ctx.area.name}'")
    sources = sources or fpr.Sources()
    module = fpr.module_name(mod)
    code = sources.code(module)
    built_on = {dep: fpr.id_of(ctx, dep) for dep in deps}
    out = ctx.paths.build(name)
    if out.exists():
        shutil.rmtree(out)  # idempotent: a stage always rebuilds its whole directory
    out.mkdir(parents=True)
    ctx.inputs = {}
    ctx.warnings = []
    ctx.log.info("[%s] %s: start", ctx.area.name, name)
    t0 = time.perf_counter()
    with fpr.record_opens(sources.curated_dir) as opened:
        rep: StageReport = mod.run(ctx)
    secs = round(time.perf_counter() - t0, 1)
    warnings = ctx.warnings + [w for w in rep.warnings if w not in ctx.warnings]
    stems = sources.stems(module) | opened
    fp = {
        "code": code,
        "curated": sources.curated_of(stems),
        "stems": sorted(opened),
        "raw": {rel: fpr.raw_entry(ctx, rel, sha) for rel, sha in sorted(ctx.inputs.items())},
        "deps": built_on,
        "lock": sources.lock,
    }
    fp["id"] = fpr.identity(fp)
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
            fpr.KEY: fp,
        },
        out / REPORT,
    )
    ctx.log.info("[%s] %s: done in %.1f s, %d warning(s)", ctx.area.name, name, secs, len(warnings))
    return rep


def touch(ctx: Context, stage: str) -> None:
    """A tool wrote into a finished stage's output: what was built on it is out of date."""
    rep = load_report(ctx, stage)
    if rep and rep.get(fpr.KEY):
        rep[fpr.KEY]["touched"] = dt.datetime.now(dt.UTC).isoformat()
        rep[fpr.KEY]["id"] = fpr.identity(rep[fpr.KEY])
        write_json(rep, report_path(ctx, stage))


def span(stages: dict, order: list[str], only: str | None, first: str | None, last: str | None) -> list[str]:
    for name in (only, first, last):
        if name is not None and name not in stages:
            raise RuntimeError(f"unknown stage {name!r}; known: {', '.join(order)}")
    if only:
        return [only]
    a = order.index(first) if first else 0
    b = order.index(last) + 1 if last else len(order)
    return order[a:b]


def outdated(ctx: Context, stages: dict, order: list[str], wanted: list[str], sources: fpr.Sources):
    """The states of the wanted stages that are not fresh, in order."""
    found = fpr.states(ctx, stages, order, sources)
    return [found[n] for n in order if n in wanted and found[n].state != fpr.FRESH]


def build(
    ctx: Context,
    stages: dict[str, ModuleType],
    order: list[str],
    only: str | None = None,
    first: str | None = None,
    last: str | None = None,
    force: bool = False,
    sources: fpr.Sources | None = None,
    before=None,
) -> list[str]:
    """Builds what is out of date among all stages, or from `first` to `last` (CI shares them among
    its jobs). `only` one stage, and all with `force`, run whatever their state. Returns those run."""
    wanted = span(stages, order, only, first, last)
    sources = sources or fpr.Sources()
    ran = []
    for name in wanted:
        state = fpr.states(ctx, stages, order, sources)[name]
        if not (only or force) and state.state == fpr.FRESH:
            continue
        ctx.log.info("[%s] %s is %s: %s", ctx.area.name, name, state.state, "; ".join(state.reasons))
        if before:
            before(name)
        run_stage(ctx, name, stages[name], sources)
        ran.append(name)
    if not ran:
        ctx.log.info("[%s] all of %s is up to date", ctx.area.name, f"{wanted[0]} .. {wanted[-1]}")
    return ran
