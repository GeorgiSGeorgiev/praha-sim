"""`pp` command-line entry point: build, status, adopt, stats, inspect, net-audit, publish, fetch,
fetch-index, validate-curated, check-coords."""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from contextlib import nullcontext
from pathlib import Path

from .areas import AREAS, LOCAL_PROJ, ORIGIN_LAT, ORIGIN_LON, wgs84_to_local
from .context import Context
from .curated import validate_dir


def _ctx(args: argparse.Namespace) -> Context:
    return Context.for_area(args.area)


def _cmd_build(args: argparse.Namespace) -> int:
    from . import fingerprint as fpr

    sources = fpr.Sources()  # before the stages are imported: what runs is what was read

    from .heavy import heavy, wait_for_memory
    from .locks import Busy, area_lock
    from .runner import build, outdated, span
    from .stages import STAGES, topo_order
    from .trial import TrialFailed, trial

    ctx = _ctx(args)
    order = topo_order(STAGES)
    wanted = span(STAGES, order, args.stage, args.first, args.last)
    if args.plan:
        for state in outdated(ctx, STAGES, order, wanted, sources):
            print(f"  {state}")
        return 0
    small = args.area == "fixture"
    turn = nullcontext() if small else heavy(f"build {args.area}")

    def before(name: str) -> None:
        if name == "14_pack" and not small:
            wait_for_memory()

    if args.stage:
        plan = wanted
    else:
        stale = outdated(ctx, STAGES, order, wanted, sources)
        plan = wanted if args.force else [s.name for s in stale]
    # (CI has a job of its own that builds the small area, and no time to spare in the others)
    if plan and not (small or args.no_trial or os.environ.get("CI")):
        try:
            trial(plan, STAGES, order, sources)
        except TrialFailed as e:
            print(f"[pp] not built: the trial on the fixture area failed, {args.area} is untouched: {e}")
            return 1

    try:
        with area_lock(ctx.paths.build_root, args.area, "build"), turn:
            build(ctx, STAGES, order, args.stage, args.first, args.last, args.force, sources, before)
    except Busy as e:
        print(f"[pp] not built: {e}")
        return 1
    return 0


def _cmd_status(args: argparse.Namespace) -> int:
    from . import fingerprint as fpr
    from .locks import area_lock
    from .stages import STAGES, topo_order

    ctx = _ctx(args)
    lock = area_lock(ctx.paths.build_root, args.area, "status")
    if lock.owner():
        print(f"[pp] area={args.area} is taken by {lock.describe()}")
    found = fpr.states(ctx, STAGES, topo_order(STAGES), fpr.Sources())
    for state in found.values():
        print(f"  {state}")
    bad = sum(s.state != fpr.FRESH for s in found.values())
    print(f"[pp] area={args.area}: {len(found) - bad} stage(s) fresh, {bad} not")
    return 0


def _cmd_adopt(args: argparse.Namespace) -> int:
    from .adopt import adopt
    from .locks import Busy, area_lock
    from .stages import STAGES, topo_order

    ctx = _ctx(args)
    try:
        with area_lock(ctx.paths.build_root, args.area, "adopt"):
            despite = tuple(args.despite.split(",")) if args.despite else ()
            names = adopt(ctx, STAGES, topo_order(STAGES), args.confirm, despite)
    except Busy as e:
        print(f"[pp] nothing recorded: {e}")
        return 1
    if args.confirm:
        print(f"[pp] {len(names)} stage(s) recorded")
    else:
        print(
            f"[pp] {len(names)} stage(s) could be recorded; --confirm does it, if you know they are current"
        )
    return 0


def _cmd_fetch(args: argparse.Namespace) -> int:
    from .fetch import common
    from .stages import STAGES, topo_order

    common.RECORD_CHECKSUMS = args.record_checksums
    ctx = _ctx(args)
    for name in topo_order(STAGES):
        fetch = getattr(STAGES[name], "fetch", None)
        if fetch:
            fetch(ctx)
    print(f"[pp] fetched {len(ctx.inputs)} file(s) for area={args.area}")
    for w in ctx.warnings:
        print(f"  ! {w}")
    return 0


def _cmd_fetch_index(_: argparse.Namespace) -> int:
    from .fetch.sheets import INDEX, build_index, write_index

    rows = build_index()
    write_index(rows)
    print(f"[pp] {INDEX.name}: {len(rows)} sheets, {sum(1 for r in rows if r['ipr3d_item'])} with IPR 3D")
    return 0


def _cmd_stats(args: argparse.Namespace) -> int:
    from .runner import load_report
    from .stages import STAGES, topo_order

    ctx = _ctx(args)
    area = ctx.area
    print(f"area      : {area.name} — {area.description}")
    print(f"origin    : {ORIGIN_LAT}, {ORIGIN_LON}  -> local {wgs84_to_local(ORIGIN_LON, ORIGIN_LAT)}")
    print(f"local proj: {LOCAL_PROJ}")
    for name in topo_order(STAGES):
        rep = load_report(ctx, name)
        if rep is None:
            print(f"\n{name}: (not built)")
            continue
        print(f"\n{name}: {rep['seconds']} s, finished {rep['finished']}, {len(rep['warnings'])} warning(s)")
        for k, v in rep["counts"].items():
            print(f"  {k:<28} {v}")
        for w in rep["warnings"][:10]:
            print(f"  ! {w}")
        extra = getattr(STAGES[name], "stats", None)
        if extra:
            for line in extra(ctx):
                print(f"  {line}")
    return 0


def _cmd_inspect(args: argparse.Namespace) -> int:
    from .peek import inspect_layer

    cols = [c.strip() for c in args.columns.split(",")] if args.columns else None
    return inspect_layer(_ctx(args), args.layer, args.sample, cols, args.sort, args.where)


def _cmd_deck_profile(args: argparse.Namespace) -> int:
    from .pack.deck_probe import profile

    return profile(_ctx(args), args.way, args.step)


def _cmd_steps_near(args: argparse.Namespace) -> int:
    from .pack.step_probe import near

    return near(_ctx(args), args.point, args.radius)


def _cmd_ground(args: argparse.Namespace) -> int:
    from .pack.ground_probe import report

    return report(_ctx(args), args.points, args.radius, args.within)


def _cmd_trees(args: argparse.Namespace) -> int:
    from . import tree_probe

    if args.trial:
        return tree_probe.trial(_ctx(args))
    if args.crowns:
        return tree_probe.crowns_near(_ctx(args), args.crowns)
    if args.near:
        return tree_probe.near(_ctx(args), args.near, args.radius)
    return tree_probe.cover(_ctx(args), args.out)


def _cmd_faces_near(args: argparse.Namespace) -> int:
    from .pack.building_probe import near

    return near(_ctx(args), args.point, args.radius, args.min_h, args.walls)


def _cmd_landmarks(args: argparse.Namespace) -> int:
    from .pack.building_probe import landmarks_report

    return landmarks_report(_ctx(args), Path(args.out) if args.out else None)


def _cmd_net_audit(args: argparse.Namespace) -> int:
    from .roads.netaudit import run

    return run(_ctx(args), args.top)


def _cmd_new_trams(args: argparse.Namespace) -> int:
    from .pack.sim_transit import new_trams_report

    print(json.dumps(new_trams_report(_ctx(args)), ensure_ascii=False, indent=1))
    return 0


def _cmd_boats(args: argparse.Namespace) -> int:
    from .pack.boats import report

    return report(_ctx(args), args.out)


def _cmd_stops(args: argparse.Namespace) -> int:
    from .pack.stops_load import report

    return report(_ctx(args), args.out)


def _cmd_furniture(args: argparse.Namespace) -> int:
    from .pack.furniture_load import report

    return report(_ctx(args), args.out)


def _cmd_staircases(args: argparse.Namespace) -> int:
    from .pack.staircase_load import report

    return report(_ctx(args), args.out)


def _cmd_rail_signals(args: argparse.Namespace) -> int:
    from .pack.rail_signals import report

    return report(_ctx(args), args.out)


def _cmd_fairs(args: argparse.Namespace) -> int:
    from .pack.fairs import report

    return report(_ctx(args), args.out)


def _cmd_gatherings(args: argparse.Namespace) -> int:
    from .pack.gatherings import report

    return report(_ctx(args), args.out, args.films, args.survey)


def _cmd_zoo(args: argparse.Namespace) -> int:
    ctx = Context.for_area(args.area)
    if args.build or args.publish:
        return _locked(ctx, "zoo", "15_content", args.publish, lambda: _zoo(args, ctx))
    return _zoo(args, ctx)


def _zoo(args: argparse.Namespace, ctx: Context) -> int:
    from .zoo import osm_zoo

    if args.survey:
        osm_zoo.survey(ctx, args.survey)
    if args.sheet:
        from .zoo import sheet

        sheet.write(ctx, tuple(float(v) for v in args.box.split(",")), args.sheet, args.table, bare=args.bare)
    if args.table:
        from .zoo import table

        return table.report(ctx)
    if args.report:
        from .zoo import report

        return report.write(ctx, args.report)
    if args.build or args.check:
        from .zoo import build

        bad = build.summary(ctx, keep=not args.check)
        if not args.check:
            from .runner import touch

            touch(ctx, "15_content")  # (17_gardens reads zoo.json)
        if bad:
            return bad
    if args.publish:
        from .areas import WEB_DATA
        from .zoo import build

        idx_path = WEB_DATA / "index.json"
        idx = json.loads(idx_path.read_text(encoding="utf-8"))
        build.publish(ctx.paths.build("15_content") / "out" / "zoo.json", WEB_DATA, idx)
        text = json.dumps(idx, indent=2, ensure_ascii=False, sort_keys=True) + "\n"
        idx_path.write_text(text, encoding="utf-8")
        print(f"[pp] zoo.json published, {len(idx['gone'])} houses taken away")
    return 0


def _cmd_gardens(args: argparse.Namespace) -> int:
    ctx = Context.for_area(args.area)
    if args.publish:
        return _locked(ctx, "gardens", "17_gardens", True, lambda: _gardens(args, ctx))
    return _gardens(args, ctx)


def _gardens(args: argparse.Namespace, ctx: Context) -> int:
    if args.probe:
        from .gardens.probe import probe

        probe(ctx)
    if args.at:
        from .gardens.place import draw, show

        at = [float(v) for v in args.at.split(",")]
        if args.draw:
            draw(ctx, *at, args.radius, Path(args.draw))
        else:
            show(ctx, *at, args.radius)
    if args.report:
        rep = json.loads((ctx.paths.build("17_gardens") / "report.json").read_text(encoding="utf-8"))
        print(json.dumps(rep["counts"], indent=1, ensure_ascii=False))
    if args.publish:
        from .areas import WEB_DATA
        from .gardens import cells

        idx_path = WEB_DATA / "index.json"
        idx = json.loads(idx_path.read_text(encoding="utf-8"))
        idx["gardens"] = cells.publish(ctx.paths.build("17_gardens") / "out", WEB_DATA)
        text = json.dumps(idx, indent=2, ensure_ascii=False, sort_keys=True) + "\n"
        idx_path.write_text(text, encoding="utf-8")
        print(f"[pp] {len(idx['gardens']['has'])} garden squares published")
    return 0


def _locked(ctx: Context, who: str, stage: str, publishes: bool, run) -> int:
    """Not beside a build of the area; publishing one part says so if that part is out of date, and
    ends with the same check of the index as `pp publish`."""
    from .areas import WEB_DATA
    from .locks import Busy, area_lock
    from .publish import check_index, stale_stages

    try:
        with area_lock(ctx.paths.build_root, ctx.area.name, who):
            if publishes:
                for state in stale_stages(ctx, (stage,)):
                    print(f"[pp] warning: publishing what is out of date: {state}")
            code = run()
            if publishes and not code:
                bad = check_index(WEB_DATA)
                for line in bad[:20]:
                    print(f"  {line}")
                code = 1 if bad else 0
            return code
    except Busy as e:
        print(f"[pp] not done: {e}")
        return 1


def _cmd_use(args: argparse.Namespace) -> int:
    from .usage import probe, report

    if args.report:
        return report.write(_ctx(args), args.report)
    if args.sheets:
        return probe.sheets(_ctx(args), args.which, args.sample, args.seed, args.sheets)
    x, z = (float(v) for v in args.at.split(","))
    return probe.near(_ctx(args), x, z, args.radius)


def _cmd_animals(args: argparse.Namespace) -> int:
    from .content.animals import report

    return report(_ctx(args), args.out)


def _cmd_course(args: argparse.Namespace) -> int:
    from .pack.sim_events import report_course

    return report_course(_ctx(args))


def _cmd_publish(args: argparse.Namespace) -> int:
    from .areas import WEB_DATA
    from .publish import check_index, publish

    if args.check:
        bad = check_index(args.to or WEB_DATA)
        for line in bad[:30]:
            print(f"  {line}")
        print(f"[pp] index and files: {'agree' if not bad else f'{len(bad)} difference(s)'}")
        return 1 if bad else 0

    ctx = _ctx(args)
    return (
        publish(ctx, args.to, gardens=not args.no_gardens)
        if args.to
        else publish(ctx, gardens=not args.no_gardens)
    )


def _cmd_calibration(args: argparse.Namespace) -> int:
    """Per TSK section: model / count, sorted by ratio, and the calibration rounds (11_demand_assignment)."""
    path = _ctx(args).paths.build("11_demand_assignment") / "calibration.json"
    if not path.exists():
        print(f"[pp] 11_demand_assignment is not built for area={args.area}")
        return 1
    cal = json.loads(path.read_text(encoding="utf-8"))
    print("  ratio   model   count edges  within  street (between) — match")
    for r in sorted(cal["records"], key=lambda r: r["ratio"]):
        print(
            f"  {r['ratio']:5.2f} {r['model']:7d} {r['count']:7d} {r['edges']:5d}"
            f"  {'yes' if r['within'] else ' - ':4s}{'held' if r['held_out'] else '    '}"
            f"  {r['street']} ({r['between']}) — {r.get('note', '')}"
        )
    for u in cal["unmatched"]:
        print(f"  unmatched: {u['street']} ({u['between']}): {u['reason']}")
    for h in cal["rounds"]:
        print("  round " + " ".join(f"{k} {v}" for k, v in h.items()))
    for name, sm in (("all sections", cal["summary"]), ("the M5 sections", cal["m5"]["summary"])):
        print(
            f"[pp] {name}: within ±25 %: {sm['within_25pct']}/{sm['matched']} ({sm['share_within_25pct']}),"
            f" fitted {sm.get('share_fitted')}, held out {sm.get('share_held_out')} of {sm.get('held_out')},"
            f" median {sm['median_ratio']}"
        )
    return 0


def _cmd_rings(args: argparse.Namespace) -> int:
    from .city_rings import report

    return report(_ctx(args), args.points, args.out)


def _cmd_prune_raw(args: argparse.Namespace) -> int:
    from .fetch.prune import report

    return report(_ctx(args), args.delete)


def _cmd_validate_curated(_: argparse.Namespace) -> int:
    from .content.load import load_records, merged

    problems = validate_dir()
    try:  # one id per place across all content files, else 15_content stops
        merged(load_records())
    except ValueError as e:
        problems.append(str(e))
    for p in problems:
        print(f"  - {p}")
    print(f"[pp] curated data: {'OK' if not problems else f'{len(problems)} problem(s)'}")
    return 1 if problems else 0


def _cmd_check_coords(args: argparse.Namespace) -> int:
    import importlib

    from .content.coords import summary

    stage = importlib.import_module("prague_pipeline.stages.15_content")
    _, checks, _ = stage.run_checks(_ctx(args))
    for c in checks:
        if not c.ok:
            print(f"  - {c.file}:{c.id}: {'; '.join(c.problems)}")
        elif c.unchecked:
            print(f"  ? {c.file}:{c.id}: nothing confirms the position (not shipped)")
    for f, s in summary(checks).items():
        print(
            f"  {f:<20} {s['ok']}/{s['total']} confirmed, {s['unchecked']} unchecked "
            f"(osm {s['osm']}, wikidata {s['wikidata']}, building {s['building']})"
        )
    bad = sum(not c.ok for c in checks)
    print(f"[pp] coordinate check: {'OK' if not bad else f'{bad} failure(s)'}")
    return 1 if bad else 0


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S"
    )
    logging.getLogger("pyogrio").setLevel(logging.WARNING)
    for stream in (sys.stdout, sys.stderr):  # Czech names on a cp1252 Windows console
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(prog="pp", description="Praha Sim data pipeline")
    sub = parser.add_subparsers(dest="cmd", required=True)
    areas = sorted(AREAS)

    b = sub.add_parser("build", help="run pipeline stages (fetching missing sources)")
    b.add_argument("--area", choices=areas, default="fixture")
    b.add_argument("--stage", help="run only this stage (dependencies must already exist)")
    b.add_argument("--from", dest="first", help="start with this stage (those before must already exist)")
    b.add_argument("--to", dest="last", help="end with this stage")
    b.add_argument("--force", action="store_true", help="also what is up to date")
    b.add_argument("--plan", action="store_true", help="only say what is out of date and why")
    b.add_argument("--no-trial", action="store_true", help="not first on the fixture area")
    b.set_defaults(func=_cmd_build)

    stt = sub.add_parser("status", help="which stages are up to date, and why the others are not")
    stt.add_argument("--area", choices=areas, default="pilot")
    stt.set_defaults(func=_cmd_status)

    ad = sub.add_parser("adopt", help="outputs from before fingerprints: record them as current")
    ad.add_argument("--area", choices=areas, default="pilot")
    ad.add_argument("--despite", help="these stages too, comma-separated, though something is newer")
    ad.add_argument("--confirm", action="store_true", help="write it; without this only a list")
    ad.set_defaults(func=_cmd_adopt)

    f = sub.add_parser("fetch", help="download the sources the stages need for an area")
    f.add_argument("--area", choices=areas, default="fixture")
    f.add_argument("--record-checksums", action="store_true", help="pin sha256 of new immutable files")
    f.set_defaults(func=_cmd_fetch)

    fi = sub.add_parser("fetch-index", help="regenerate fetch/sm5_sheets.json (network)")
    fi.set_defaults(func=_cmd_fetch_index)

    s = sub.add_parser("stats", help="summary of built layers (use instead of opening data)")
    s.add_argument("--area", choices=areas, default="pilot")
    s.set_defaults(func=_cmd_stats)

    i = sub.add_parser("inspect", help="print a few rows of a built layer or table")
    i.add_argument("layer")
    i.add_argument("--area", choices=areas, default="fixture")
    i.add_argument("--sample", type=int, default=5)
    i.add_argument("--columns", help="comma-separated columns to show")
    i.add_argument("--sort", help="sort descending by this column before sampling")
    i.add_argument("--where", help="pandas query filter, e.g. \"class == 'unknown'\"")
    i.set_defaults(func=_cmd_inspect)

    dp = sub.add_parser("deck-profile", help="packed bridge/tunnel heights along an OSM way vs the DEM")
    dp.add_argument("way", help='OSM id (w123), name, or a scene point "x,z" or "x,z,r" (ways within r m, 3)')
    dp.add_argument("--area", choices=areas, default="pilot")
    dp.add_argument("--step", type=float, default=25.0, help="profile sample spacing (m)")
    dp.set_defaults(func=_cmd_deck_profile)

    sn = sub.add_parser("steps-near", help="terrain steps (retaining walls) of the last pack near a point")
    sn.add_argument("point", help='scene point "x,z" (after -- when x is negative)')
    sn.add_argument("--area", choices=areas, default="pilot")
    sn.add_argument("--radius", type=float, default=40.0)
    sn.set_defaults(func=_cmd_steps_near)

    gr = sub.add_parser("ground", help="drawn ground near scene points; ground in the way under all decks")
    gr.add_argument("points", nargs="*", help='scene points "x,z" (after -- when x is negative)')
    gr.add_argument("--area", choices=areas, default="pilot")
    gr.add_argument("--radius", type=float, default=30.0)
    gr.add_argument("--within", type=float, help="rebuild only the lines this near the points (m)")
    gr.set_defaults(func=_cmd_ground)

    fn = sub.add_parser("faces-near", help="buildings and roof faces near a scene point (landmark checks)")
    fn.add_argument("point", help='scene point "x,z" (after -- when x is negative)')
    fn.add_argument("--area", choices=areas, default="pilot")
    fn.add_argument("--radius", type=float, default=10.0)
    fn.add_argument("--min-h", type=float, default=0.0, help="only faces reaching this height above the base")
    fn.add_argument("--walls", action="store_true", help="the outline's walls instead of the roof faces")
    fn.set_defaults(func=_cmd_faces_near)

    lm = sub.add_parser("landmarks", help="landmark models against the IPR model: turrets, doubled tops")
    lm.add_argument("--area", choices=areas, default="pilot")
    lm.add_argument("--out", help="also write the landmarks.json it gives to this file")
    lm.set_defaults(func=_cmd_landmarks)

    ca = sub.add_parser(
        "calibration", help="macro model against the TSK counts, per section (11_demand_assignment)"
    )
    ca.add_argument("--area", choices=areas, default="pilot")
    ca.set_defaults(func=_cmd_calibration)

    na = sub.add_parser("net-audit", help="car-network faults of 06_roads (doubled paths, gaps, kinks)")
    na.add_argument("--area", choices=areas, default="pilot")
    na.add_argument("--top", type=int, default=20, help="worst places listed per fault")
    na.set_defaults(func=_cmd_net_audit)

    co = sub.add_parser("course", help="the marathon's course: crossings, houses in the way, narrow places")
    co.add_argument("--area", choices=areas, default="pilot")
    co.set_defaults(func=_cmd_course)

    fa = sub.add_parser("fairs", help="plans of the markets and festivals: stalls placed, trees, garlands")
    fa.add_argument("--area", choices=areas, default="pilot")
    fa.add_argument("--out", type=Path, help="write fairs.json here")
    fa.set_defaults(func=_cmd_fairs)
    ga = sub.add_parser("gatherings", help="protests, marches and yearly street events: crowds and ways")
    ga.add_argument("--area", choices=areas, default="pilot")
    ga.add_argument("--out", type=Path, help="write them here")
    ga.add_argument("--films", action="store_true", help="only the film sets")
    ga.add_argument("--survey", help="only the ground round the film scenes with this in their id")
    ga.set_defaults(func=_cmd_gatherings)
    an = sub.add_parser("animals", help="free places of the pigeons, squirrels and coypu")
    an.add_argument("--area", choices=areas, default="pilot")
    an.add_argument("--out", type=Path, help="write animals.json here")
    an.set_defaults(func=_cmd_animals)
    ga = sub.add_parser("gardens", help="plots and gardens round the houses: sources, one place, checks")
    ga.add_argument("--area", choices=areas, default="pilot")
    ga.add_argument("--probe", action="store_true", help="what the sources hold")
    ga.add_argument("--at", help='what is known round a scene point: --at="x,z"')
    ga.add_argument("--radius", type=float, default=60.0)
    ga.add_argument("--draw", help="with --at: the mapped areas and lines as a plan, into this SVG file")
    ga.add_argument("--report", action="store_true", help="what the last build made, in numbers")
    ga.add_argument("--publish", action="store_true", help="only the gardens into the published data")
    ga.set_defaults(func=_cmd_gardens)
    us = sub.add_parser("use", help="what each building near a place is (home, technical, ...) and why")
    us.add_argument("--area", choices=areas, default="pilot")
    us.add_argument("--at", default="0,0", help='scene point "x,z"')
    us.add_argument("--sheets", type=Path, help="write orthophoto sheets of a sample here, to check by eye")
    us.add_argument("--report", type=Path, help="write a map, a list of the uncertain ones and the numbers")
    us.add_argument("--which", default="unknown", help="unknown, or an estimated class")
    us.add_argument("--sample", type=int, default=200)
    us.add_argument("--seed", type=int, default=2026)
    us.add_argument("--radius", type=float, default=100.0)
    us.set_defaults(func=_cmd_use)
    zo = sub.add_parser("zoo", help="Prague Zoo: what OSM has there, the enclosures and their checks")
    zo.add_argument("--area", choices=areas, default="pilot")
    zo.add_argument("--survey", nargs="?", const=".", help="list what OSM has mapped (a pattern on the tags)")
    zo.add_argument(
        "--sheet", type=Path, help="write a working sheet (HTML, over the orthophoto) of --box here"
    )
    zo.add_argument("--box", default="-1600,-3790,-690,-3010", help="x0,z0,x1,z1 in scene metres")
    zo.add_argument("--bare", action="store_true", help="the sheet's photo without the map")
    zo.add_argument("--table", action="store_true", help="the enclosures and what is wrong with them")
    zo.add_argument("--report", type=Path, help="write the enclosures as an HTML table here")
    zo.add_argument("--build", action="store_true", help="make zoo.json alone and check it")
    zo.add_argument("--check", action="store_true", help="as --build, but writes nothing")
    zo.add_argument("--publish", action="store_true", help="only the zoo into the published data")
    zo.set_defaults(func=_cmd_zoo)
    nt = sub.add_parser("new-trams", help="the lines planned on a tram track still being built")
    nt.add_argument("--area", default="pilot")
    nt.set_defaults(func=_cmd_new_trams)

    bo = sub.add_parser("boats", help="the boats' ways on the river, their berths, locks and weirs")
    bo.add_argument("--area", choices=areas, default="pilot")
    bo.add_argument("--out", type=Path, help="write boats.json here")
    bo.set_defaults(func=_cmd_boats)
    st = sub.add_parser("stops", help="posts and shelters at the stops, stairs into the metro")
    st.add_argument("--area", choices=areas, default="pilot")
    st.add_argument("--out", type=Path, help="write stops.json here")
    st.set_defaults(func=_cmd_stops)
    fn2 = sub.add_parser("furniture", help="benches, litter bins and street lamps, mapped and our own")
    fn2.add_argument("--area", choices=areas, default="pilot")
    fn2.add_argument("--out", type=Path, help="write furniture.json here")
    fn2.set_defaults(func=_cmd_furniture)

    sc2 = sub.add_parser("staircases", help="the staircases that get real steps, and why others do not")
    sc2.add_argument("--area", choices=areas, default="pilot")
    sc2.add_argument("--out", type=Path, help="write staircases.json here")
    sc2.set_defaults(func=_cmd_staircases)
    rs = sub.add_parser("rail-signals", help="railway signals of OSM placed beside their tracks")
    rs.add_argument("--area", choices=areas, default="pilot")
    rs.add_argument("--out", type=Path, help="write rail_signals.json here")
    rs.set_defaults(func=_cmd_rail_signals)

    tr = sub.add_parser(
        "trees", help="tree cover, real and simulated, and where it differs; trees near a point"
    )
    tr.add_argument("--area", choices=areas, default="pilot")
    tr.add_argument("--near", help='the trees round a scene point "x,z" instead (--near=-10,20)')
    tr.add_argument("--radius", type=float, default=25.0)
    tr.add_argument("--crowns", help='only find the crowns in the square of each scene point "x,z;x,z"')
    tr.add_argument("--trial", action="store_true", help="work the trees out anew and only count them")
    tr.add_argument("--out", type=Path, help="also write the numbers and the map (.json, .png) here")
    tr.set_defaults(func=_cmd_trees)

    pr = sub.add_parser("prune-raw", help="raw files of areas of before that the last build did not read")
    pr.add_argument("--area", choices=areas, default="pilot")
    pr.add_argument("--delete", action="store_true", help="delete them (CI, before it saves its cache)")
    pr.set_defaults(func=_cmd_prune_raw)
    ri = sub.add_parser("rings", help="the rings of cadastral areas the city grows by, round a built area")
    ri.add_argument("--area", choices=areas, default="pilot")
    ri.add_argument(
        "--points", type=Path, help="JSON list of places (lat, lon): adds ring, ku and mc to each"
    )
    ri.add_argument("--out", type=Path, help="write the places here instead of over the list")
    ri.set_defaults(func=_cmd_rings)

    pb = sub.add_parser("publish", help="copy the built 14_pack output of an area to web/public/data")
    pb.add_argument("--area", choices=areas, default="pilot")
    pb.add_argument("--to", type=Path, help="publish into this directory instead")
    pb.add_argument("--check", action="store_true", help="only compare index.json with the files there")
    pb.add_argument(
        "--no-gardens", action="store_true", help="without 17_gardens (CI, which adds them later)"
    )
    pb.set_defaults(func=_cmd_publish)

    v = sub.add_parser("validate-curated", help="check data/curated/*.yaml against the curate-facts rules")
    v.set_defaults(func=_cmd_validate_curated)

    cc = sub.add_parser("check-coords", help="check curated positions against OSM and Wikidata")
    cc.add_argument("--area", choices=areas, default="pilot")
    cc.set_defaults(func=_cmd_check_coords)

    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    sys.exit(main())
