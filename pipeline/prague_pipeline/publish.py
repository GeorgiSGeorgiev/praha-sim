"""`pp publish`: the built outputs of an area as web/public/data.

The files are put together beside the old ones, checked against index.json, and only then swapped
in. Refused while the area is being built, or when a stage they come from is out of date.
"""

from __future__ import annotations

import json
import os
import shutil
from pathlib import Path

from . import fingerprint as fpr
from .areas import WEB_DATA
from .context import Context
from .locks import Busy, DirLock, area_lock

SOURCES_OF_PUBLISH = ("14_pack", "15_content", "17_gardens")


def named_files(idx: dict) -> set[str]:
    """Every file the web can ask for by what index.json says."""
    out = {"index.json", *idx.get("globals", {}).values()}
    for t in idx.get("tiles", []):
        for lod in range(len(t.get("bytes", []))):
            out.add(idx["tilePath"].format(lod=lod, tx=t["tx"], tz=t["tz"]))
        if "attrBytes" in t:
            out.add(idx["attrPath"].format(tx=t["tx"], tz=t["tz"]))
    for section, keys in (("near", "squares"), ("squares", "bytes"), ("gardens", "has")):
        part = idx.get(section)
        if part:
            out.update(part["path"].replace("{q}", str(k)).replace("{key}", str(k)) for k in part[keys])
    return out


def check_index(web: Path) -> list[str]:
    """Files index.json names and are not there, and files that are there unnamed."""
    idx = json.loads((web / "index.json").read_text(encoding="utf-8"))
    named = named_files(idx)
    there = {p.relative_to(web).as_posix() for p in web.rglob("*") if p.is_file()}
    bad = [f"named by index.json but missing: {f}" for f in sorted(named - there)]
    return bad + [f"published but not named by index.json: {f}" for f in sorted(there - named)]


def stale_stages(ctx: Context, wanted: tuple[str, ...]) -> list[fpr.State]:
    from .stages import STAGES, topo_order

    found = fpr.states(ctx, STAGES, topo_order(STAGES), fpr.Sources())
    return [found[n] for n in wanted if found[n].state != fpr.FRESH]


def assemble(ctx: Context, to: Path, gardens: bool = True) -> None:
    """Writes the published files of the area into the empty directory `to`."""
    from .pack import near, squares, thin

    shutil.copytree(ctx.paths.build("14_pack") / "out", to, dirs_exist_ok=True)
    content = ctx.paths.build("15_content") / "out" / "content.json.gz"
    idx_path = to / "index.json"
    idx = json.loads(idx_path.read_text(encoding="utf-8"))
    if content.exists():  # M3 content: a global of its own, listed in index.json
        shutil.copy2(content, to / content.name)
        idx["globals"]["content"] = content.name
        for extra in ("greens", "animals", "projects", "overview", "homes"):
            src_file = content.with_name(f"{extra}.json")
            if src_file.exists():
                shutil.copy2(src_file, to / src_file.name)
                idx["globals"][extra] = src_file.name
        if content.with_name("zoo.json").exists():
            from .zoo import build as zoo

            zoo.publish(content.with_name("zoo.json"), to, idx)
    else:
        print("[pp] 15_content is not built: the web runs without curated places")
    # what the simulation loads by district (pack/squares.py)
    idx["squares"] = squares.publish(to)
    idx["globals"]["crossings"] = "crossings.bin.gz"
    near.publish(to, idx)
    if "transit" in idx["globals"]:
        was, now = thin.publish(to / idx["globals"]["transit"])
        print(f"[pp] timetable: {was / 1e3:.0f} kB, its lines thinned: {now / 1e3:.0f} kB")
    plots = ctx.paths.build("17_gardens") / "out"
    if gardens and plots.exists():
        from .gardens import cells

        idx["gardens"] = cells.publish(plots, to)
    text = json.dumps(idx, indent=2, ensure_ascii=False, sort_keys=True) + "\n"
    idx_path.write_text(text, encoding="utf-8")
    size = sorted(idx["squares"]["bytes"].values())
    print(f"[pp] {len(size)} squares: {sum(size) / 1e6:.2f} MB, the largest {size[-1] / 1e3:.0f} kB")


def publish(ctx: Context, to: Path = WEB_DATA, gardens: bool = True) -> int:
    area = ctx.area.name
    if not (ctx.paths.build("14_pack") / "out" / "index.json").exists():
        print(f"[pp] 14_pack is not built for area={area}")
        return 1
    try:
        with (
            area_lock(ctx.paths.build_root, area, "publish"),
            DirLock(ctx.paths.build_root / ".publish.lock", f"publish {area}"),
        ):
            return _publish(ctx, to, gardens)
    except Busy as e:
        print(f"[pp] not published: {e}")
        return 1


def _publish(ctx: Context, to: Path, gardens: bool) -> int:
    stale = stale_stages(ctx, SOURCES_OF_PUBLISH if gardens else SOURCES_OF_PUBLISH[:2])
    if stale and os.environ.get("CI"):
        # CI builds one commit from nothing, in jobs that each fetch for themselves: a source renewed
        # between two of them reads as out of date and would cost the whole run, so it only says it
        for s in stale:
            print(f"[pp] warning: out of date: {s}")
    elif stale:
        print(f"[pp] not published, out of date (see `pp status --area {ctx.area.name}`):")
        for s in stale:
            print(f"  {s}")
        return 1
    staging = ctx.paths.area_root() / ".publish"
    if staging.exists():
        shutil.rmtree(staging)
    assemble(ctx, staging, gardens)
    bad = check_index(staging)
    if bad:
        print(f"[pp] not published, the index and the files differ ({len(bad)}), left in {staging}:")
        for line in bad[:20]:
            print(f"  {line}")
        return 1
    if to.exists():
        shutil.rmtree(to)
    to.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(staging, to)
    files = [p for p in to.rglob("*") if p.is_file()]
    size = sum(p.stat().st_size for p in files)
    print(f"[pp] published area={ctx.area.name}: {len(files)} files, {size / 1e6:.1f} MB -> {to}")
    return 0
