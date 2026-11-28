"""`pp` command-line entry point: build / stats / inspect / validate-curated."""

from __future__ import annotations

import argparse
import sys

from .areas import AREAS, DATA_BUILD, LOCAL_PROJ, ORIGIN_LAT, ORIGIN_LON, wgs84_to_local
from .curated import validate_dir
from .stages import STAGES


def _cmd_build(args: argparse.Namespace) -> int:
    if not STAGES:
        print(f"[pp] area={args.area}: no stages implemented yet (they arrive in M1). Nothing to do.")
        return 0
    print("[pp] stage runner not implemented yet")
    return 1


def _cmd_stats(args: argparse.Namespace) -> int:
    area = AREAS[args.area]
    print(f"area      : {area.name} — {area.description}")
    print(f"bbox wgs84: {area.bbox}")
    print(f"origin    : {ORIGIN_LAT}, {ORIGIN_LON}  -> local {wgs84_to_local(ORIGIN_LON, ORIGIN_LAT)}")
    print(f"local proj: {LOCAL_PROJ}")
    built = sorted(p.name for p in DATA_BUILD.glob("*") if p.is_dir()) if DATA_BUILD.exists() else []
    print(f"built     : {', '.join(built) if built else '(nothing built yet)'}")
    return 0


def _cmd_inspect(args: argparse.Namespace) -> int:
    print(f"[pp] inspect '{args.layer}': no layers exist yet (arrives with M1 stages).")
    return 0


def _cmd_validate_curated(_: argparse.Namespace) -> int:
    problems = validate_dir()
    for p in problems:
        print(f"  - {p}")
    print(f"[pp] curated data: {'OK' if not problems else f'{len(problems)} problem(s)'}")
    return 1 if problems else 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="pp", description="Praha Sim data pipeline")
    sub = parser.add_subparsers(dest="cmd", required=True)

    b = sub.add_parser("build", help="run pipeline stages")
    b.add_argument("--area", choices=sorted(AREAS), default="fixture")
    b.add_argument("--stage", help="run only this stage (dependencies must already exist)")
    b.set_defaults(func=_cmd_build)

    s = sub.add_parser("stats", help="summary of areas and built layers (use instead of opening data)")
    s.add_argument("--area", choices=sorted(AREAS), default="pilot")
    s.set_defaults(func=_cmd_stats)

    i = sub.add_parser("inspect", help="print a few rows of a built layer")
    i.add_argument("layer")
    i.add_argument("--sample", type=int, default=5)
    i.set_defaults(func=_cmd_inspect)

    v = sub.add_parser("validate-curated", help="check data/curated/*.yaml against the curate-facts rules")
    v.set_defaults(func=_cmd_validate_curated)

    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    sys.exit(main())
