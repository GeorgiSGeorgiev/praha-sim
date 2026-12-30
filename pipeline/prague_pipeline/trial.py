"""Small first: what is to be built runs on the `fixture` area before it runs on a big one.

Only what is out of date there runs (about a minute when a stage or two changed). If the packing
stages are among it, the final files are written too and checked like a real publish.
"""

from __future__ import annotations

import shutil

from . import fingerprint as fpr
from .context import Context
from .locks import area_lock
from .publish import SOURCES_OF_PUBLISH, publish
from .runner import build

AREA = "fixture"


class TrialFailed(RuntimeError):
    pass


def trial(
    plan: list[str], stages: dict, order: list[str], sources: fpr.Sources, ctx: Context | None = None
) -> None:
    ctx = ctx or Context.for_area(AREA)
    packs = any(n in SOURCES_OF_PUBLISH for n in plan)
    last = order[-1] if packs else max(plan, key=order.index)
    out = ctx.paths.area_root() / ".trial-publish"
    print(f"[pp] first on {AREA}: up to {last}{', and its published files' if packs else ''}", flush=True)
    try:
        with area_lock(ctx.paths.build_root, AREA, "trial"):
            build(ctx, stages, order, last=last, sources=sources)
        if packs:
            if publish(ctx, out):
                raise TrialFailed("the published files of the trial were refused (above)")
            shutil.rmtree(out)
    except TrialFailed:
        raise
    except Exception as e:
        raise TrialFailed(f"{type(e).__name__}: {e}") from e
