"""transit.bin.gz (kind 3) and transitNames.json from the 10_transit intermediates (docs/schemas.md)."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import shapely

from ..context import Context
from ..io import read_json, read_layer
from . import sim_heights as sh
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


def _shapes(hm: sh.HeightModel, shapes_df, road_gate) -> tuple[list, np.ndarray, dict]:
    """Scene polylines with heights; per shape the scene/5514 length ratio (for stop distances)."""
    polys = _scene_lines(shapes_df.geometry.to_numpy())
    len_5514 = shapely.length(shapes_df.geometry.to_numpy())
    out, scale = [], np.ones(len(polys))
    deck_v = tunnel_v = 0
    for k, (p, mode) in enumerate(zip(polys, shapes_df["mode"].to_numpy(), strict=True)):
        m = HEIGHT_MODE[int(mode)]
        _, f = sh.annotate(hm, p, m, road_gate=road_gate)
        if f.any():
            p2 = sh.densify_flagged(p, f > 0)
            y, f = sh.annotate(hm, p2, m, road_gate=road_gate)
        else:
            p2, y = p, np.full(len(p), sh.DRAPE, dtype=np.uint16)
        scale[k] = float(np.hypot(*np.diff(p, axis=0).T).sum()) / max(float(len_5514[k]), 1e-9)
        deck_v += int((f & sh.V_DECK).astype(bool).sum())
        tunnel_v += int((f & sh.V_UNDER).astype(bool).sum())
        out.append((np.rint(p2 * 100).astype(np.int32), y, f))
    return out, scale, {"deck_vertices": deck_v, "tunnel_vertices": tunnel_v}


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
    shapes, scale, c = _shapes(hm, shapes_df, road_gate)
    patterns = []
    for shape, st, dist in zip(pats["shape"], pats["stops"], pats["dist_cm"], strict=True):
        dm = np.rint(_ints(dist) * scale[shape]).astype(np.int64)
        top = int(np.rint(np.hypot(*np.diff(shapes[shape][0].astype(float), axis=0).T).sum()))
        patterns.append((int(shape), _ints(st), np.minimum(np.maximum.accumulate(dm), top)))
    profiles = [
        (int(p), _ints(a), _ints(b))
        for p, a, b in zip(profs["pattern"], profs["arr"], profs["dep"], strict=True)
    ]
    ymd = tuple(int(meta["days"][k].replace("-", "")) for k in ("weekday", "saturday", "sunday"))
    blob = encode(
        routes["mode"].to_numpy(),
        routes["color"].to_numpy(),
        stop_cm,
        stops["underground"].to_numpy(dtype=bool).astype(np.uint8),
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
        "stops": [str(n) for n in stops["name"]],
    }
    names_bytes = (json.dumps(names, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    counts = {
        "routes": len(routes),
        "stops": len(stops),
        "shapes": len(shapes),
        "patterns": len(patterns),
        "profiles": len(profiles),
        "trips": len(trips),
        "shape_vertices": int(sum(len(s[1]) for s in shapes)),
        "bytes_transit": len(blob),
        "bytes_transit_names": len(names_bytes),
        **c,
    }
    return blob, names_bytes, counts
