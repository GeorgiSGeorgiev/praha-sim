"""Raw files left over from an area of before: queries carry the area's rectangle in their name, so each ring
fetched a new set and the old one stayed in the build server's cache (3.5 GB with ring 1, 2.7 GB needed)."""

from __future__ import annotations

import json
from pathlib import Path

from ..context import Context
from .common import MANIFEST

BY_AREA = ("ipr_3d", "ipr_landuse", "ipr_trees", "ipr_age", "ipr_flood", "ipr_ortho", "dmr5g")
"""Sources cut by the area. (The others are read by later stages too, which may not have run yet.)"""


def used(build: Path) -> set[str]:
    """ "source/name" of every raw file the stages built last have read."""
    out: set[str] = set()
    for p in build.glob("*/report.json"):
        out |= set(json.loads(p.read_text(encoding="utf-8")).get("inputs", {}))
    return out


def stale(raw: Path, keep: set[str]) -> list[Path]:
    """Nothing of a source that no stage has read: that is a build not run, not a file left over."""
    out = []
    for source in BY_AREA:
        if not any(k.startswith(source + "/") for k in keep):
            continue
        for p in sorted((raw / source).glob("*")):
            if p.is_file() and p.name != MANIFEST and f"{source}/{p.name}" not in keep:
                out.append(p)
    return out


def report(ctx: Context, delete: bool) -> int:
    raw = ctx.paths.raw("ipr_3d").parent
    old = stale(raw, used(ctx.paths.build("01_boundaries").parent))
    size = sum(p.stat().st_size for p in old) / 1e6
    if delete:
        for p in old:
            p.unlink()
    left = sum(p.stat().st_size for p in raw.rglob("*") if p.is_file()) / 1e6
    gone = " deleted" if delete else ""
    print(f"[pp] {len(old)} raw files not read any more, {size:.0f} MB{gone}; {left:.0f} MB there")
    return 0
