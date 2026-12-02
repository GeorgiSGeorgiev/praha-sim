"""10_transit: PID GTFS cut to the area + 2 km, deduplicated into patterns, profiles and trips.

Source: PID / ROPID GTFS (CC BY 4.0), the whole of Central Bohemia. Three representative service days
(a Wednesday, a Saturday and a Sunday on or after the snapshot date, no public holiday, normal service) are
kept as a day mask per trip. Formats: docs/schemas.md ("Pipeline intermediates", 10_transit); the runtime
file is written by 14_pack (pack/sim_pack.py).
"""

from __future__ import annotations

import datetime as dt
import json
import zipfile
from pathlib import Path

import geopandas as gpd
import pandas as pd
import shapely

from ..boundaries import area_polygon
from ..context import Context, StageReport
from ..crs import wgs84_to_5514
from ..fetch.common import ensure
from ..fetch.sources import PID_GTFS, PID_GTFS_SNAPSHOT
from ..io import write_csv, write_json, write_layer
from ..transit import build as tb

STAGE = "10_transit"
DEPENDS = ["01_boundaries"]
GPKG = "transit.gpkg"
CUT_MARGIN_M = 2000.0


def fetch(ctx: Context) -> Path:
    return ensure(ctx, "pid_gtfs", PID_GTFS)


def _project(lon, lat):
    return wgs84_to_5514().transform(lon, lat)


def _join(values) -> str:
    return " ".join(str(v) for v in values)


def run(ctx: Context) -> StageReport:
    path = fetch(ctx)
    area = area_polygon(ctx).buffer(CUT_MARGIN_M)
    snapshot = dt.date.fromisoformat(PID_GTFS_SNAPSHOT)
    with zipfile.ZipFile(path) as zf:
        t = tb.build(zf, area, snapshot, _project)
    out = ctx.out(STAGE)
    rep = StageReport(warnings=list(t.warnings))
    stops = gpd.GeoDataFrame(
        t.stops.drop(columns=["x", "y"]),
        geometry=gpd.points_from_xy(t.stops["x"], t.stops["y"]),
        crs=ctx.crs,
    )
    shapes = gpd.GeoDataFrame(
        {"shape_idx": range(len(t.shapes)), "mode": [m for m, _ in t.shapes]},
        geometry=[shapely.linestrings(c) for _, c in t.shapes],
        crs=ctx.crs,
    )
    rep.outputs["gpkg:stops"] = write_layer(stops, out / GPKG, "stops")
    rep.outputs["gpkg:shapes"] = write_layer(shapes, out / GPKG, "shapes")
    rep.outputs["routes.csv"] = write_csv(t.routes, out / "routes.csv")
    pat = pd.DataFrame(
        {
            "pattern": range(len(t.patterns)),
            "shape": [p[0] for p in t.patterns],
            "stops": [_join(p[1]) for p in t.patterns],
            "dist_cm": [_join(p[2]) for p in t.patterns],
        }
    )
    rep.outputs["patterns.csv"] = write_csv(pat, out / "patterns.csv")
    prof = pd.DataFrame(
        {
            "profile": range(len(t.profiles)),
            "pattern": [p[0] for p in t.profiles],
            "arr": [_join(p[1]) for p in t.profiles],
            "dep": [_join(p[2]) for p in t.profiles],
        }
    )
    rep.outputs["profiles.csv"] = write_csv(prof, out / "profiles.csv")
    rep.outputs["trips.csv"] = write_csv(t.trips, out / "trips.csv")
    by_mode = tb.counts_by_mode(t)
    meta = {
        **t.meta,
        "snapshot": PID_GTFS_SNAPSHOT,
        "cut_margin_m": CUT_MARGIN_M,
        "by_mode": by_mode,
        "totals": {
            "routes": len(t.routes),
            "stops": len(t.stops),
            "shapes": len(t.shapes),
            "patterns": len(t.patterns),
            "profiles": len(t.profiles),
            "trips": len(t.trips),
        },
    }
    rep.outputs["transit_meta.json"] = write_json(meta, out / "transit_meta.json")
    rep.counts |= meta["totals"] | {"days": meta["days"], "by_mode": by_mode}
    for key in ("shape_dist_units", "route_types", "day_service_counts", "trips_touching_area"):
        rep.counts[key] = meta[key]
    for name, n in meta["totals"].items():
        if name != "trips" and n > 65535:
            ctx.warn(f"{n} {name}: more than a u16 index holds")
    ctx.log.info("[%s] %s: %s", ctx.area.name, STAGE, meta["totals"])
    return rep


def stats(ctx: Context) -> list[str]:
    p = ctx.paths.build(STAGE) / "transit_meta.json"
    if not p.exists():
        return []
    m = json.loads(p.read_text(encoding="utf-8"))
    lines = ["DAYS  " + " · ".join(f"{k} {v}" for k, v in m["days"].items())]
    for mode, c in m["by_mode"].items():
        if c["trips"]:
            lines.append(
                f"MODE  {mode:10s} routes {c['routes']:4d} trips {c['trips']:6d} patterns {c['patterns']:4d} "
                f"profiles {c['profiles']:5d} stops {c['stops']:4d}"
            )
    return lines
