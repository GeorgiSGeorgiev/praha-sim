"""Gives outputs built before there were fingerprints one, if the user says they are current.

Without that they stay "unknown" and are built anew. It can only see signs against: a source file
changed after the output, a stage it rests on built later, a raw file that differs.
"""

from __future__ import annotations

import datetime as dt
from types import ModuleType

from . import fingerprint as fpr
from .context import Context
from .io import write_json
from .runner import load_report, report_path


def _when(rep: dict) -> float:
    return dt.datetime.fromisoformat(rep["finished"]).timestamp()


def _newer(rep: dict, code: dict, curated: dict, sources: fpr.Sources) -> list[str]:
    """Source files changed (by their time on disk) after the stage finished."""
    done = _when(rep) + 1
    paths = [sources.pkg / r for r in code] + [sources.curated_dir / r for r in curated]
    return sorted(p.name for p in paths if p.exists() and p.stat().st_mtime > done)


def _raw_now(ctx: Context, rep: dict) -> tuple[dict, list[str]]:
    """The stage's raw inputs as they are on disk now, and those that differ from what it read."""
    now, differs = {}, []
    for rel, sha in sorted(rep.get("inputs", {}).items()):
        path = ctx.paths.raw_root / rel
        found = fpr._file_sha(path) if path.exists() else sha
        if found != sha:
            differs.append(rel)
        now[rel] = fpr.raw_entry(ctx, rel, found)
    return now, differs


def adopt(
    ctx: Context,
    stages: dict[str, ModuleType],
    order: list[str],
    confirm: bool,
    despite: tuple[str, ...] = (),
    sources: fpr.Sources | None = None,
) -> list[str]:
    """Lists what would be recorded; with `confirm` records it. A stage with a sign against it is
    recorded only when named in `despite`. Returns the stages that are (or would be) recorded."""
    sources = sources or fpr.Sources()
    unknown = [n for n in despite if n not in stages]
    if unknown:
        raise RuntimeError(f"unknown stage(s) {unknown}; known: {', '.join(order)}")
    done: list[str] = []
    for name in order:
        rep = load_report(ctx, name)
        if rep is None or rep.get(fpr.KEY):
            continue
        mod = stages[name]
        module = fpr.module_name(mod)
        deps = list(getattr(mod, "DEPENDS", []))
        lacking = [d for d in deps if not (fpr.id_of(ctx, d) or d in done)]
        if lacking:
            print(f"  {name:<22} stays unknown: {', '.join(lacking)} has no fingerprint")
            continue
        code = sources.code(module)
        curated = sources.curated_of(sources.stems(module))
        raw, differs = _raw_now(ctx, rep)
        signs = [f"raw input differs: {r}" for r in differs]
        signs += _newer(rep, code, curated, sources)
        signs += [
            f"{d} was built later" for d in deps if (up := load_report(ctx, d)) and _when(up) > _when(rep)
        ]
        if signs and name not in despite:
            print(f"  {name:<22} stays unknown: newer or different: {', '.join(signs[:4])}")
            continue
        note = f" (despite: {', '.join(signs[:4])})" if signs else ""
        print(f"  {name:<22} {'recorded as current' if confirm else 'can be recorded'}{note}")
        done.append(name)
        if not confirm:
            continue
        fp = {
            "code": code,
            "curated": curated,
            "stems": [],
            "raw": raw,
            "deps": {d: fpr.id_of(ctx, d) for d in deps},
            "lock": sources.lock,
            "adopted": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        }
        fp["id"] = fpr.identity(fp)
        rep[fpr.KEY] = fp
        write_json(rep, report_path(ctx, name))
    return done
