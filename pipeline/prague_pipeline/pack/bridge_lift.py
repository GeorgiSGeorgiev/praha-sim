"""Bridge decks over buildings: the deck height comes from its land ends (lines.BridgeHeights), so a
long viaduct can sag below a building standing under it (a restaurant under the Florenc flyover
showed its roof through the road). Where a car or rail deck passes over a building, the deck is
raised to clear the roof, with a smooth bump that fades out towards the land ends.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid

SAMPLE_M = 5.0  # deck sample spacing when looking for buildings below
CLEAR_M = 1.0  # deck stays this far above a roof below it
SPREAD_M = 120.0  # a lift fades out linearly over this distance along the deck
END_TAPER_M = 40.0  # ...and to nothing at the land ends, so the deck still meets the road
MAX_LIFT_M = 12.0  # a larger gap means a wrong match (a building the bridge enters), not a sag
MAX_ROAD_CLASS = 9  # roads up to service ways (footbridges into malls are left alone)


def lift_profile(xz: np.ndarray, ends: np.ndarray, at: np.ndarray, need: np.ndarray) -> np.ndarray:
    """Lift (m) at deck points `xz`: the largest needed lift, fading with distance from where it is
    needed and with nearness to the land ends."""
    d = np.sqrt(((xz[:, None, :] - at[None, :, :]) ** 2).sum(axis=2))
    lift = (need[None, :] * np.clip(1.0 - d / SPREAD_M, 0.0, 1.0)).max(axis=1)
    to_end = np.sqrt(((xz[:, None, :] - ends[None, :, :]) ** 2).sum(axis=2)).min(axis=1)
    return lift * np.clip(to_end / END_TAPER_M, 0.0, 1.0)


def _samples(geoms: np.ndarray) -> np.ndarray:
    out = []
    for g in geoms:
        n = max(int(np.ceil(g.length / SAMPLE_M)), 1)
        pts = shapely.line_interpolate_point(g, np.linspace(0.0, g.length, n + 1))
        out.append(np.column_stack([shapely.get_x(pts), shapely.get_y(pts)]))
    return np.vstack(out) if out else np.zeros((0, 2))


def building_lifts(lines: pd.DataFrame, bh, dem: Grid, foot: np.ndarray, top: np.ndarray) -> dict[str, int]:
    """Fill bh.lifts. `foot`: building footprints in the scene frame; `top`: their roof tops (m Bpv)."""
    tree = shapely.STRtree(foot)
    kind = lines["kind"].to_numpy()
    cls = lines["cls"].to_numpy()
    car = (kind == 1) | ((kind == 0) & (cls <= MAX_ROAD_CLASS))
    counts = {"bridge_groups_lifted": 0, "bridge_max_lift_cm": 0}
    for gid in np.unique(bh.group[bh.group >= 0]):
        rows = np.flatnonzero((bh.group == gid) & car)
        if not len(rows):
            continue
        xz = _samples(lines["geometry"].to_numpy()[rows])
        if not len(xz):
            continue
        hit_p, hit_b = tree.query(shapely.points(xz), predicate="within")
        if not len(hit_p):
            continue
        h = bh.heights(int(rows[0]), xz[hit_p], dem, lift=False)
        need = top[hit_b] + CLEAR_M - h
        ok = (need > 0) & (need <= MAX_LIFT_M)
        if not ok.any():
            continue
        bh.lifts[int(gid)] = (xz[hit_p][ok], need[ok])
        counts["bridge_groups_lifted"] += 1
        counts["bridge_max_lift_cm"] = max(counts["bridge_max_lift_cm"], int(need[ok].max() * 100))
    return counts
