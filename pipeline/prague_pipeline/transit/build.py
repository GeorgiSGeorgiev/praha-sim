"""Compact the PID GTFS feed into stops, shapes, patterns, profiles and trips for the area (10_transit).

Pure functions over an open GTFS zip, so tests can feed a synthetic one. Coordinates leave `project`
(lon, lat -> metres) as EPSG:5514 in the stage and as plain metres in tests.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import zipfile
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field

import numpy as np
import pandas as pd
import shapely

from . import calendar as cal
from . import cut, feed

MAX_OFFSET_S = 65535  # profile times are u16 seconds after the trip start
STOP_FAR_M = 50.0  # a stop farther than this from its cut shape is reported
Project = Callable[[np.ndarray, np.ndarray], tuple[np.ndarray, np.ndarray]]


@dataclass
class Transit:
    routes: pd.DataFrame  # route_idx, route_id, mode, color, short, long
    stops: pd.DataFrame  # stop_idx, stop_id, name, x, y, underground
    shapes: list[tuple[int, np.ndarray]]  # (mode, (n, 2) metres)
    patterns: list[tuple[int, list[int], list[int]]]  # (shape, stop_idx[], dist cm[])
    profiles: list[tuple[int, list[int], list[int]]]  # (pattern, arr[], dep[])
    trips: pd.DataFrame  # route, profile, start, days (sorted by start)
    meta: dict = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)


def _fix_times(a: np.ndarray, d: np.ndarray) -> tuple[np.ndarray, np.ndarray] | None:
    """Fill blank times, make dep >= arr and the whole sequence non-decreasing."""
    a, d = a.astype(np.int64).copy(), d.astype(np.int64).copy()
    a[(a < 0) & (d >= 0)] = d[(a < 0) & (d >= 0)]
    d[(d < 0) & (a >= 0)] = a[(d < 0) & (a >= 0)]
    bad = a < 0
    if bad.all():
        return None
    if bad.any():
        idx = np.arange(len(a))
        a[bad] = np.rint(np.interp(idx[bad], idx[~bad], a[~bad])).astype(np.int64)
        d[bad] = a[bad]
    x = np.maximum.accumulate(np.column_stack([a, np.maximum(d, a)]).reshape(-1))
    return x[0::2], x[1::2]


def _read_shapes(zf: zipfile.ZipFile, need: set[str], project: Project) -> tuple[dict, dict]:
    """shape_id -> (n, 2) metres, and shape_id -> metres per shape_dist unit (None if unknown)."""
    if not need or "shapes.txt" not in zf.namelist():
        return {}, {}
    cols = ["shape_id", "shape_pt_lat", "shape_pt_lon", "shape_pt_sequence", "shape_dist_traveled"]
    parts = []
    for ch in feed.chunks(zf, "shapes.txt", cols, dtype={"shape_id": str}):
        ch = ch[ch["shape_id"].isin(need)]
        if len(ch):
            parts.append(ch)
    if not parts:
        return {}, {}
    df = pd.concat(parts, ignore_index=True)
    if "shape_dist_traveled" not in df:
        df["shape_dist_traveled"] = np.nan
    df = df.sort_values(["shape_id", "shape_pt_sequence"], kind="stable")
    e, n = project(df["shape_pt_lon"].to_numpy(dtype=float), df["shape_pt_lat"].to_numpy(dtype=float))
    df["e"], df["n"] = e, n
    coords, units = {}, {}
    for sid, g in df.groupby("shape_id", sort=True):
        c = g[["e", "n"]].to_numpy()
        coords[sid] = c
        units[sid] = cut.shape_unit(float(cut.cumulative(c)[-1]), float(g["shape_dist_traveled"].max()))
    return coords, units


def build(zf: zipfile.ZipFile, area: object, today: dt.date, project: Project) -> Transit:
    """`area`: shapely polygon (metres) a stop must lie in; pass the area grown by the cut margin."""
    warnings: list[str] = []
    c, exc = cal.prepare_calendar(feed.table(zf, "calendar.txt"), feed.table(zf, "calendar_dates.txt"))
    days, day_counts = cal.pick_days(c, exc, today)
    masks = cal.service_masks(c, exc, days)

    stops = feed.table(zf, "stops.txt", usecols=lambda k: k in {
        "stop_id", "stop_name", "stop_lat", "stop_lon", "location_type", "level_id",
    }, dtype={"stop_id": str, "level_id": str})  # fmt: skip
    assert stops is not None
    stops = stops[stops["location_type"].fillna(0).astype(int) == 0] if "location_type" in stops else stops
    stops = stops.sort_values("stop_id", kind="stable", ignore_index=True)
    sx, sy = project(stops["stop_lon"].to_numpy(dtype=float), stops["stop_lat"].to_numpy(dtype=float))
    near = shapely.contains_xy(area, sx, sy)
    level = pd.to_numeric(stops.get("level_id", pd.Series(np.nan, index=stops.index)), errors="coerce")
    stop_index = pd.Index(stops["stop_id"])

    routes = feed.table(zf, "routes.txt", dtype={"route_id": str, "route_color": str})
    assert routes is not None
    raw_types: dict[int, dict] = {}
    for rt, g in routes.groupby("route_type"):
        raw_types[int(rt)] = {"routes": len(g), "examples": sorted(g["route_short_name"].astype(str))[:8]}
    routes = routes.assign(mode=[feed.map_route_type(int(t)) for t in routes["route_type"]])
    routes = routes[routes["mode"].notna()].sort_values("route_id", kind="stable", ignore_index=True)
    route_code = pd.Index(routes["route_id"])

    trips = feed.table(
        zf, "trips.txt", dtype={"trip_id": str, "route_id": str, "service_id": str, "shape_id": str}
    )
    assert trips is not None
    if "shape_id" not in trips:
        trips["shape_id"] = None
    trips = trips[trips["service_id"].isin(masks) & trips["route_id"].isin(route_code)]
    trips = trips.sort_values("trip_id", kind="stable", ignore_index=True)
    trip_index = pd.Index(trips["trip_id"])
    st = feed.read_stop_times(zf, trip_index, stop_index, near)
    st = st[st["stop"] >= 0].reset_index(drop=True)
    runs = cut.kept_runs(st["trip"].to_numpy(), near[st["stop"].to_numpy()])

    t_trip = st["trip"].to_numpy()
    t_stop, t_arr, t_dep = st["stop"].to_numpy(), st["arr"].to_numpy(), st["dep"].to_numpy()
    t_dist = st["dist"].to_numpy() if "dist" in st else np.full(len(st), np.nan, dtype=np.float32)
    first_rows = np.array([lo for lo, _ in runs], dtype=int)
    touched = trips["shape_id"].iloc[np.unique(t_trip[first_rows])] if len(first_rows) else []
    shape_ids = {s for s in touched if isinstance(s, str)}
    shape_xy, shape_unit = _read_shapes(zf, shape_ids, project)
    unit_count = Counter("m" if u == 1.0 else "km" if u == 1000.0 else "unknown" for u in shape_unit.values())

    trip_route = route_code.get_indexer(trips["route_id"])
    trip_mode = routes["mode"].to_numpy(dtype=int)[trip_route]
    trip_mask = trips["service_id"].map(masks).to_numpy()
    trip_shape = trips["shape_id"].to_numpy()

    shapes: list[tuple[int, np.ndarray]] = []
    shape_key: dict[tuple, int] = {}
    patterns: list[tuple[int, list[int], list[int]]] = []
    pattern_key: dict[tuple, int] = {}
    profiles: list[tuple[int, list[int], list[int]]] = []
    profile_key: dict[tuple, int] = {}
    proj_cache: dict[tuple, tuple | None] = {}
    merged: dict[tuple[int, int, int], int] = {}
    dropped = Counter()
    far = 0
    no_shape = 0
    for lo, hi in runs:
        t = int(t_trip[lo])
        sc = t_stop[lo:hi]
        if len(sc) < 2:
            dropped["fewer than 2 stops"] += 1
            continue
        times = _fix_times(t_arr[lo:hi], t_dep[lo:hi])
        if times is None:
            dropped["no times"] += 1
            continue
        a, d = times
        start = int(a[0])
        if int(d[-1]) - start > MAX_OFFSET_S:
            dropped["longer than 18 h"] += 1
            continue
        mode = int(trip_mode[t])
        sid = trip_shape[t] if isinstance(trip_shape[t], str) and trip_shape[t] in shape_xy else None
        ck = (sid, sc.tobytes())
        if ck not in proj_cache:
            xy = np.column_stack([sx[sc], sy[sc]])
            res = None
            if sid is not None:
                u = shape_unit.get(sid)
                hints = t_dist[lo:hi].astype(float) * u if u else None
                pos, off = cut.project_monotone(shape_xy[sid], xy, hints)
                if pos[-1] - pos[0] >= 1.0:
                    res = (cut.cut_polyline(shape_xy[sid], pos[0], pos[-1]), pos - pos[0], float(off.max()))
            if res is None:
                joined = cut.cumulative(xy)
                res = (xy, joined, 0.0) if joined[-1] >= 1.0 else None
                no_shape += res is not None and sid is None
            proj_cache[ck] = res
        res = proj_cache[ck]
        if res is None:
            dropped["zero-length shape"] += 1
            continue
        coords, dist_m, offmax = res
        far += offmax > STOP_FAR_M
        dig = hashlib.sha1(np.rint(coords * 100).astype(np.int64).tobytes()).digest()
        sk = (mode, dig)
        if sk not in shape_key:
            shape_key[sk] = len(shapes)
            shapes.append((mode, coords))
        shape = shape_key[sk]
        pk = (shape, sc.tobytes())
        if pk not in pattern_key:
            pattern_key[pk] = len(patterns)
            cm = np.maximum.accumulate(np.rint(dist_m * 100).astype(np.int64))
            patterns.append((shape, sc.tolist(), (cm - cm[0]).tolist()))
        pat = pattern_key[pk]
        off_a, off_d = a - start, d - start
        fk = (pat, off_a.tobytes(), off_d.tobytes())
        if fk not in profile_key:
            profile_key[fk] = len(profiles)
            profiles.append((pat, off_a.tolist(), off_d.tolist()))
        key = (int(trip_route[t]), profile_key[fk], start)
        merged[key] = merged.get(key, 0) | int(trip_mask[t])

    # compact route and stop indices -------------------------------------------------------------
    keys = sorted(merged, key=lambda k: (k[2], k[0], k[1]))
    used_routes = sorted({k[0] for k in keys})
    r_new = {r: i for i, r in enumerate(used_routes)}
    used_stops = sorted({s for _, ss, _ in patterns for s in ss})
    s_new = {s: i for i, s in enumerate(used_stops)}
    metro_stops = {s for sh, ss, _ in patterns if shapes[sh][0] == 1 for s in ss}
    patterns = [(sh, [s_new[s] for s in ss], dm) for sh, ss, dm in patterns]
    rt = routes.iloc[used_routes].reset_index(drop=True)
    color = [
        int(str(v).strip(), 16) if isinstance(v, str) and len(v.strip()) == 6 else feed.MODE_COLOR[int(m)]
        for v, m in zip(
            rt["route_color"] if "route_color" in rt else [None] * len(rt), rt["mode"], strict=True
        )
    ]
    out_routes = pd.DataFrame(
        {
            "route_idx": np.arange(len(rt)),
            "route_id": rt["route_id"],
            "mode": rt["mode"].astype(int),
            "color": color,
            "short": rt["route_short_name"].fillna("").astype(str),
            "long": (rt["route_long_name"] if "route_long_name" in rt else pd.Series("", index=rt.index))
            .fillna("")
            .astype(str),
        }
    )
    us = np.array(used_stops, dtype=int)
    out_stops = pd.DataFrame(
        {
            "stop_idx": np.arange(len(us)),
            "stop_id": stops["stop_id"].to_numpy()[us],
            "name": stops["stop_name"].fillna("").astype(str).to_numpy()[us],
            "x": sx[us],
            "y": sy[us],
            "underground": [bool(s in metro_stops or level.iloc[s] < 0) for s in us],
        }
    )
    out_trips = pd.DataFrame(
        {
            "route": [r_new[k[0]] for k in keys],
            "profile": [k[1] for k in keys],
            "start": [k[2] for k in keys],
            "days": [merged[k] for k in keys],
        }
    )
    if far:
        warnings.append(f"{far} stop/shape cuts have a stop more than {STOP_FAR_M:.0f} m from the shape")
    if no_shape:
        warnings.append(f"{no_shape} patterns have no GTFS shape: built by joining the stops")
    for why, k in dropped.items():
        warnings.append(f"{k} trips dropped: {why}")
    meta = {
        "days": {k: v.isoformat() for k, v in days.items()},
        "day_service_counts": day_counts,
        "route_types": {str(k): v for k, v in sorted(raw_types.items())},
        "shape_dist_units": dict(unit_count),
        "trips_in_feed_on_days": int(len(trips)),
        "trips_touching_area": len(runs),
        "patterns_without_shape": int(no_shape),
        "stop_far_from_shape": int(far),
    }
    return Transit(out_routes, out_stops, shapes, patterns, profiles, out_trips, meta, warnings)


def counts_by_mode(t: Transit) -> dict[str, dict[str, int]]:
    """Routes, trips, patterns, profiles, shapes and stops per mode name."""
    mode_of_pat = [t.shapes[sh][0] for sh, _, _ in t.patterns]
    mode_of_prof = [mode_of_pat[p] for p, _, _ in t.profiles]
    out: dict[str, dict[str, int]] = {}
    route_mode = t.routes["mode"].to_numpy()
    for m in feed.MODES:
        stops = {s for (sh, ss, _), pm in zip(t.patterns, mode_of_pat, strict=True) if pm == m for s in ss}
        out[feed.MODE_NAME[m]] = {
            "routes": int((route_mode == m).sum()),
            "trips": int((route_mode[t.trips["route"].to_numpy()] == m).sum()) if len(t.trips) else 0,
            "patterns": mode_of_pat.count(m),
            "profiles": mode_of_prof.count(m),
            "shapes": sum(1 for mm, _ in t.shapes if mm == m),
            "stops": len(stops),
        }
    return out
