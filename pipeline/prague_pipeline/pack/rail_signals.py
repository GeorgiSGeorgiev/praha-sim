"""Railway signals (rail_signals.json): where OSM maps them (`railway=signal`), beside their track, facing
the trains they are for. Main signals get a mast, shunting signals stand low. What they show: rail-signals.ts.
Signals on bridges and in tunnels are left out: the web stands them on the drawn ground."""

from __future__ import annotations

import json

import numpy as np
import shapely

from .. import osm
from ..boundaries import area_bbox
from .frame import krovak_to_scene

ASIDE_M = 2.7  # from the middle of the track; Czech signals stand on the right (estimate)
ON_TRACK_M = 1.0
MAIN = ("railway_signal_main", "railway_signal_combined", "railway_signal_distant")
LOW = ("railway_signal_shunting", "railway_signal_minor")


def place(
    pts: np.ndarray, forward: np.ndarray, lines: list[np.ndarray], open_line: np.ndarray
) -> tuple[list[tuple[float, float, float]], np.ndarray]:
    """Mast position (x east, z south) and the heading of the trains it is for (degrees from north), for each
    signal point whose track is found on the ground; and which those are."""
    out, kept = [], np.zeros(len(pts), bool)
    for i, p in enumerate(pts):
        best, seg = ON_TRACK_M, None
        for k, q in enumerate(lines):
            a, d = q[:-1], np.diff(q, axis=0)
            n = np.maximum((d**2).sum(1), 1e-9)
            t = np.clip(((p - a) * d).sum(1) / n, 0, 1)
            dist = np.hypot(*(a + d * t[:, None] - p).T)
            j = int(dist.argmin())
            if dist[j] < best:
                best, seg = float(dist[j]), (d[j] / np.sqrt(n[j]), bool(open_line[k]))
        if seg is None or not seg[1]:
            continue
        ux, uz = seg[0] if forward[i] else -seg[0]
        # right of the way it goes (x east, z south): (-uz, ux)
        out.append((p[0] - uz * ASIDE_M, p[1] + ux * ASIDE_M, float(np.degrees(np.arctan2(ux, -uz)) % 360)))
        kept[i] = True
    return out, kept


def _scene(g) -> np.ndarray:
    c = shapely.get_coordinates(g)
    return np.column_stack(krovak_to_scene(c[:, 0], c[:, 1]))


def build(ctx) -> tuple[bytes, dict]:
    path, bbox = osm.fetch(ctx), area_bbox(ctx, 0.0)
    pts = osm.read(path, "points", bbox, "railway = 'signal'")
    rail = osm.read(path, "lines", area_bbox(ctx, 100.0), "railway = 'rail'")
    has = lambda cols: np.any([pts[c].notna().to_numpy() for c in cols], axis=0)  # noqa: E731
    main, low = has(MAIN), has(LOW)
    way = pts["railway_signal_direction"].fillna("").to_numpy()
    known = np.isin(way, ("forward", "backward")) & (main | low)
    p = _scene(pts.geometry.to_numpy())[known] if len(pts) else np.empty((0, 2))
    ground = (rail["bridge"].isna() & rail["tunnel"].isna()).to_numpy()
    rows, kept = place(p, way[known] == "forward", [_scene(g) for g in rail.geometry], ground)
    # 0 shunting, 1 main, 2 only a distant signal
    kind = np.where(main, np.where(has(MAIN[:2]), 1, 2), 0)[known][kept]
    s = [[round(x, 2), round(z, 2), round(h, 1), int(t)] for (x, z, h), t in zip(rows, kind, strict=True)]
    counts = {
        "mapped": len(pts),
        "with_direction_and_type": int(known.sum()),
        "placed": len(s),
        "main": int((kind == 1).sum()),
        "distant": int((kind == 2).sum()),
        "on_bridge_or_in_tunnel_or_off_track": int((~kept).sum()),
    }
    return json.dumps({"version": 1, "signals": s}, separators=(",", ":")).encode(), counts


def report(ctx, out=None) -> int:
    data, counts = build(ctx)
    print(f"[pp] railway signals: {counts}")
    if out:
        out.write_bytes(data)
    return 0
