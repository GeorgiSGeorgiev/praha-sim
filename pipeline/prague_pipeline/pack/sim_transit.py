"""transit.bin.gz (kind 3) and transitNames.json from the 10_transit intermediates (docs/schemas.md)."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import shapely

from ..context import Context
from ..io import read_json, read_layer
from . import new_trams, off_road
from . import sim_heights as sh
from . import sim_transit_shapes as ts
from . import under as un
from .binfmt import KIND_TRANSIT, Arr, encode_container, gzip_bytes
from .frame import krovak_to_scene
from .sim_network import _scene_lines

HEIGHT_MODE = {0: "tram", 1: "metro", 2: "rail", 3: "road", 4: "none", 7: "rail", 11: "road"}
U16_MAX = 65535


def _ints(s: str) -> np.ndarray:
    return np.array(s.split(), dtype=np.int64) if isinstance(s, str) and s else np.empty(0, np.int64)


def encode(
    modes: np.ndarray,
    colors: np.ndarray,
    stop_cm: np.ndarray,
    stop_flags: np.ndarray,
    shapes: list[tuple[np.ndarray, np.ndarray, np.ndarray]],
    patterns: list[tuple[int, np.ndarray, np.ndarray]],
    profiles: list[tuple[int, np.ndarray, np.ndarray]],
    trips: pd.DataFrame,
    days_ymd: tuple[int, int, int],
) -> bytes:
    """Pure encoder. shapes: (xz_cm (n, 2) i32, y u16, vflags u8); patterns: (shape, stops, dist cm);
    profiles: (pattern, arr, dep); trips: route, profile, start, days (sorted by start)."""
    for what, n in (("routes", len(modes)), ("stops", len(stop_cm)), ("shapes", len(shapes))):
        if n > U16_MAX + 1:
            raise ValueError(f"{n} {what} do not fit a u16 index")
    if len(patterns) > U16_MAX + 1 or len(profiles) > 2**32:
        raise ValueError("too many patterns")
    vs = np.concatenate([[0], np.cumsum([len(s[1]) for s in shapes])]).astype(np.uint32)
    ss = np.concatenate([[0], np.cumsum([len(p[1]) for p in patterns])]).astype(np.uint32)
    ts = np.concatenate([[0], np.cumsum([len(p[1]) for p in profiles])]).astype(np.uint32)

    def cat(parts: list[np.ndarray], dt) -> np.ndarray:
        return np.concatenate(parts).astype(dt) if parts else np.empty(0, dt)

    sections = {
        0: [
            np.array(
                [
                    1,
                    len(modes),
                    len(stop_cm),
                    len(shapes),
                    len(patterns),
                    len(profiles),
                    len(trips),
                    *days_ymd,
                ],
                np.int32,
            )
        ],
        1: [modes.astype(np.uint8), colors.astype(np.uint32)],
        2: [Arr(stop_cm.astype(np.int32).reshape(-1), delta=2), stop_flags.astype(np.uint8)],
        3: [
            vs,
            Arr(cat([s[0].reshape(-1) for s in shapes], np.int32), delta=2),
            cat([s[1] for s in shapes], np.uint16),
            cat([s[2] for s in shapes], np.uint8),
        ],
        4: [
            np.array([p[0] for p in patterns], np.uint16),
            ss,
            cat([p[1] for p in patterns], np.uint16),
            cat([p[2] for p in patterns], np.uint32),
        ],
        5: [
            np.array([p[0] for p in profiles], np.uint16),
            ts,
            cat([p[1] for p in profiles], np.uint16),
            cat([p[2] for p in profiles], np.uint16),
        ],
        6: [
            trips["route"].to_numpy(dtype=np.uint16),
            trips["profile"].to_numpy(dtype=np.uint32),
            Arr(trips["start"].to_numpy(dtype=np.uint32), delta=1),
            trips["days"].to_numpy(dtype=np.uint8),
        ],
    }
    return gzip_bytes(encode_container(sections, KIND_TRANSIT))


def _shapes(
    hm: sh.HeightModel, shapes_df, road_gate, snapper: ts.ShapeSnapper
) -> tuple[list, np.ndarray, list, dict]:
    """Scene polylines with heights; per shape the scene/5514 length ratio (for stop distances) and the
    arc-length maps of snapping (pack/sim_transit_shapes.py)."""
    geoms = shapes_df.geometry.to_numpy()
    modes = shapes_df["mode"].to_numpy()
    new_xy, maps = [], []
    for g, mode in zip(geoms, modes, strict=True):
        xy, mp = snapper.process(int(mode), np.asarray(g.coords)[:, :2])
        new_xy.append(xy)
        maps.append(mp)
    polys = _scene_lines(np.array([shapely.linestrings(c) for c in new_xy], dtype=object))
    len_5514 = np.array([float(np.hypot(*np.diff(c, axis=0).T).sum()) for c in new_xy])
    out, scale = [], np.ones(len(polys))
    deck_v = tunnel_v = high_v = 0
    steep: list = []
    astray: dict = {}
    under_counts: dict = {}
    for k, (p, mode) in enumerate(zip(polys, modes, strict=True)):
        mode = int(mode)
        m = HEIGHT_MODE[mode]
        if mode == ts.METRO:
            p2, y, f = ts.metro_flags(snapper, hm, p)
        else:
            _, f = sh.annotate(hm, p, m, road_gate=road_gate)
            if f.any():
                p2 = sh.densify_flagged(p, f > 0)
                y, f = sh.annotate(hm, p2, m, road_gate=road_gate)
            else:
                p2, y = p, np.full(len(p), sh.DRAPE, dtype=np.uint16)
            under = snapper.tunnel_flags(mode, p2)
            f = f | np.where(under, sh.V_UNDER, 0).astype(np.uint8)
            min_run = un.MIN_TRAM_RUN_M if mode == ts.TRAM else un.MIN_TRANSIT_RUN_M
            y, f, st = un.settle(p2, y, f, hm.ground, min_run_m=min_run)
            f = sh.mark_high(hm, p2, y, f)
            high_v += int((f & sh.V_HIGH).astype(bool).sum())
            un.add_counts(under_counts, st)
            _steep(steep, mode, p2, y, f, hm)
            if m == "road":
                off_road.add(astray, hm, p2, f)
        scale[k] = float(np.hypot(*np.diff(p, axis=0).T).sum()) / max(float(len_5514[k]), 1e-9)
        seg = np.hypot(*np.diff(p2, axis=0).T)
        u = ((f[:-1] & sh.V_UNDER) > 0) & ((f[1:] & sh.V_UNDER) > 0)
        snapper.add_under(mode, float(seg.sum()), float(seg[u].sum()))
        deck_v += int((f & sh.V_DECK).astype(bool).sum())
        tunnel_v += int((f & sh.V_UNDER).astype(bool).sum())
        out.append((np.rint(p2 * 100).astype(np.int32), y, f))
    counts = {
        "deck_vertices": deck_v,
        "high_deck_vertices": high_v,
        "tunnel_vertices": tunnel_v,
        "under": under_counts,
    }
    counts["bus_vertices_kept_on_street_over_tunnels"] = hm.kept_on_street
    counts["bus_stretches_over_tunnels_x_z_m_share_kept"] = [
        list(t) for t in sorted({tuple(t) for t in hm.stretches}, key=lambda t: t[3])
    ]
    counts["bus_vertices_underground_beside_the_tube"] = hm.driven_on
    counts["buses_away_from_any_road"] = off_road.report(astray)
    counts["tram_vertices_kept_off_road_decks"] = hm.tram_kept_off_road_decks
    counts["tram_kept_cells_x_z"] = sorted(hm.tram_kept_at)[:80]
    counts["network_and_transit_vertices_dips_filled"] = hm.dips_filled
    # surface segments climbing or dropping more than STEEP_M at over STEEP_GRADE: a vehicle jumping
    # onto a deck or off it (user 2026-12-17); one per 50 m cell and mode
    cells = {(m, int(x) // 50, int(z) // 50): (m, x, z, d) for m, x, z, d in steep}
    modes = sorted({s[0] for s in steep})
    counts["steep_segments_by_mode"] = {int(m): sum(1 for s in steep if s[0] == m) for m in modes}
    by = sorted(cells.values(), key=lambda c: -abs(c[3]))
    counts["steep_mode_x_z_dy"] = [c for m in modes for c in [b for b in by if b[0] == m][:12]]
    return out, scale, maps, counts


STEEP_M, STEEP_GRADE = 3.0, 0.3


def _steep(out: list, mode: int, p: np.ndarray, y: np.ndarray, f: np.ndarray, hm: sh.HeightModel) -> None:
    """Append (mode, x, z, dy) for each steep surface segment of one shape (heights u16, DRAPE: ground)."""
    if len(p) < 2:
        return
    ym = np.where(y == sh.DRAPE, hm.ground(p), y.astype(float) / 100.0 + sh.H_OFFSET_M)
    surface = ((f[:-1] | f[1:]) & sh.V_UNDER) == 0
    dy = np.diff(ym)
    run = np.hypot(*np.diff(p, axis=0).T)
    for k in np.flatnonzero(surface & (np.abs(dy) > STEEP_M) & (np.abs(dy) > STEEP_GRADE * run)):
        out.append((int(mode), round(float(p[k, 0])), round(float(p[k, 1])), round(float(dy[k]), 1)))


def build(ctx: Context, hm: sh.HeightModel, road_gate) -> tuple[bytes, bytes, dict]:
    d = ctx.paths.build("10_transit")
    meta = read_json(d / "transit_meta.json")
    routes = pd.read_csv(d / "routes.csv", keep_default_na=False)
    stops = read_layer(d / "transit.gpkg", "stops")
    shapes_df = read_layer(d / "transit.gpkg", "shapes")
    pats = pd.read_csv(d / "patterns.csv")
    profs = pd.read_csv(d / "profiles.csv")
    trips = pd.read_csv(d / "trips.csv")

    sx, sz = krovak_to_scene(
        shapely.get_x(stops.geometry.to_numpy()), shapely.get_y(stops.geometry.to_numpy())
    )
    stop_cm = np.rint(np.column_stack([sx, sz]) * 100).astype(np.int32)
    snapper = ts.ShapeSnapper(ctx)
    shapes, scale, maps, c = _shapes(hm, shapes_df, road_gate, snapper)
    patterns = []
    for shape, st, dist in zip(pats["shape"], pats["stops"], pats["dist_cm"], strict=True):
        dm = np.rint(ts.remap(_ints(dist).astype(float), maps[shape]) * scale[shape]).astype(np.int64)
        top = int(np.rint(np.hypot(*np.diff(shapes[shape][0].astype(float), axis=0).T).sum()))
        patterns.append((int(shape), _ints(st), np.minimum(np.maximum.accumulate(dm), top)))
    profiles = [
        (int(p), _ints(a), _ints(b))
        for p, a, b in zip(profs["pattern"], profs["arr"], profs["dep"], strict=True)
    ]
    ymd = tuple(int(meta["days"][k].replace("-", "")) for k in ("weekday", "saturday", "sunday"))
    short = [str(a) for a in routes["short"]]
    tram = [int(m) == ts.TRAM for m in shapes_df["mode"]]
    new = new_trams.build(
        [str(n) for n in stops["name"]], short, shapes, patterns, profiles, lambda s: tram[s]
    )
    c["new_trams"] = new.info
    today = len(shapes), len(patterns), len(profiles), len(trips)
    shapes, patterns, profiles = shapes + new.shapes, patterns + new.patterns, profiles + new.profiles
    trips.loc[trips["route"].isin(new.replaced), "days"] |= new_trams.ONLY_OLD
    more = pd.DataFrame(new.trips, columns=["route", "profile", "start", "days"])
    trips = pd.concat([trips, more], ignore_index=True).sort_values("start", kind="stable")
    n_new = len(new.routes)
    routes = pd.concat(
        [
            routes,
            pd.DataFrame(
                {
                    "mode": [ts.TRAM] * n_new,
                    "color": [int(routes.loc[routes["mode"] == ts.TRAM, "color"].iloc[0])] * n_new,
                    "short": [r[0] for r in new.routes],
                    "long": [r[1] for r in new.routes],
                }
            ),
        ],
        ignore_index=True,
    )
    stop_cm = np.vstack([stop_cm, np.rint(new.stop_xz * 100).astype(np.int32)])
    under = np.r_[stops["underground"].to_numpy(dtype=bool), np.zeros(len(new.stop_names), dtype=bool)]
    blob = encode(
        routes["mode"].to_numpy(),
        routes["color"].to_numpy(),
        stop_cm,
        under.astype(np.uint8),
        shapes,
        patterns,
        profiles,
        trips,
        ymd,  # type: ignore[arg-type]
    )
    names = {
        "version": 1,
        "days": list(ymd),
        "routes": [[str(a), str(b)] for a, b in zip(routes["short"], routes["long"], strict=True)],
        "stops": [*(str(n) for n in stops["name"]), *new.stop_names],
    }
    names_bytes = (json.dumps(names, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    counts = {
        "routes": len(routes),
        "stops": len(stops),
        "shapes": today[0],
        "patterns": today[1],
        "profiles": today[2],
        "trips": today[3],
        "shape_vertices": int(sum(len(s[1]) for s in shapes)),
        "bytes_transit": len(blob),
        "bytes_transit_names": len(names_bytes),
        **c,
        "by_mode": snapper.totals.counts(),
        # tram shapes continued along the tracks before their first stop (transit/extend.py)
        "tram_lead_in": {
            "shapes": len(snapper.tram_lead_m),
            "with_lead": int(sum(v > 1.0 for v in snapper.tram_lead_m)),
            "mean_m": round(float(np.mean(snapper.tram_lead_m)), 1) if snapper.tram_lead_m else 0.0,
        },
        # bus and trolleybus shapes continued along the roads at both ends (M5: a bus no longer
        # dissolves at a terminus in view)
        "buses_over_the_kerb": snapper.kerb_report(),
        "bus_run_on": {
            "shapes": len(snapper.bus_run_m),
            "with_run_out": int(sum(v > 1.0 for v in snapper.bus_run_m)),
            "with_lead": int(sum(v > 1.0 for v in snapper.bus_lead_m)),
            "mean_run_out_m": round(float(np.mean(snapper.bus_run_m)), 1) if snapper.bus_run_m else 0.0,
        },
    }
    return blob, names_bytes, counts


def new_trams_report(ctx: Context) -> dict:
    """new_trams on the tram shapes of 10_transit without heights: seconds instead of the whole 14_pack."""
    d = ctx.paths.build("10_transit")
    shapes_df = read_layer(d / "transit.gpkg", "shapes")
    pats, profs = pd.read_csv(d / "patterns.csv"), pd.read_csv(d / "profiles.csv")
    snapper = ts.ShapeSnapper(ctx)
    tram = [int(m) == ts.TRAM for m in shapes_df["mode"]]
    shapes, maps, scale = [], [], []
    for g, is_tram in zip(shapes_df.geometry, tram, strict=True):
        xy = np.asarray(g.coords)[:, :2]
        xy, mp = snapper.process(ts.TRAM, xy) if is_tram else (xy, None)
        p = np.column_stack(krovak_to_scene(xy[:, 0], xy[:, 1]))
        scale.append(np.hypot(*np.diff(p, axis=0).T).sum() / np.hypot(*np.diff(xy, axis=0).T).sum())
        maps.append(mp)
        flat = np.zeros(len(p), dtype=np.uint8)
        shapes.append((np.rint(p * 100).astype(np.int32), np.full(len(p), sh.DRAPE, np.uint16), flat))
    patterns = []
    for s, st, dist in zip(pats["shape"], pats["stops"], pats["dist_cm"], strict=True):
        dm = _ints(dist).astype(float)
        patterns.append((int(s), _ints(st), ts.remap(dm, maps[s]) * scale[s] if tram[s] else dm))
    profiles = [
        (int(p), _ints(a), _ints(b))
        for p, a, b in zip(profs["pattern"], profs["arr"], profs["dep"], strict=True)
    ]
    names = [str(n) for n in read_layer(d / "transit.gpkg", "stops")["name"]]
    short = [str(a) for a in pd.read_csv(d / "routes.csv", keep_default_na=False)["short"]]
    return new_trams.build(names, short, shapes, patterns, profiles, lambda s: tram[s]).info
