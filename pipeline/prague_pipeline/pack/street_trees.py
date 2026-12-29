"""No vehicle drives through a tree (user 2026-12-27). A survey's point lies a metre or two off, a lane is
drawn wider than the real one: a trunk that stands where a body passes (pack/vehicle_room.py) goes to the
nearest free place beside it, and only one without any within MOVE_M is left out, and counted.
A crown over a lane is pruned up, as street trees are (flag PRUNED; web: render/trees/tree-look.ts): it no
longer hangs into lorries and buses."""

from __future__ import annotations

import numpy as np
import shapely

from .. import tree_kinds
from . import stop_posts as sp

MOVE_M = 6.0
STEP_M = 0.3
TRUNK_M = 0.2  # half a trunk, as drawn, at the foot of a tall tree
HOUSE_M = 0.8
APART_M = 1.5  # from the next trunk
RAISED = tree_kinds.PRUNED  # tree flag: the crown starts above the vehicles
LAMP_FREE_M = 0.3  # between a lamp post and the nearest leaves
LOWEST_RAISED_M = 6.5  # a pruned street tree is at least this high
CLEAR_H_M = 4.0  # web: tree-look.ts RAISED_M


def settle(trees: np.ndarray, vehicles: np.ndarray, houses: np.ndarray, others: np.ndarray) -> tuple:
    """`trees`: rows x, z, height, flags, crown width. `vehicles`: shapes nothing may stand in; `others`:
    tracks, water, crossings, the middle of ways, where a moved trunk may not go either.
    Returns (rows, counts)."""
    out = trees.copy()
    pts = shapely.points(out[:, 0], out[:, 1])
    room = shapely.STRtree(vehicles)
    bad = np.unique(room.query(pts, predicate="dwithin", distance=TRUNK_M)[0])
    house, other, trunk = shapely.STRtree(houses), shapely.STRtree(others), shapely.STRtree(pts)
    moved, gone = [], []
    spots = sp.spiral(MOVE_M, STEP_M)
    placed: list[np.ndarray] = []
    for i in bad:
        p = out[i, :2]
        at = shapely.Point(p)
        cand = p + spots
        c = shapely.points(cand)
        ok = np.ones(len(cand), bool)
        for tree, geoms, least in (
            (room, vehicles, TRUNK_M),
            (house, houses, HOUSE_M),
            (other, others, TRUNK_M),
            (trunk, pts, APART_M),
        ):
            for k in tree.query(at, predicate="dwithin", distance=MOVE_M + least):
                if geoms is pts and k == i:
                    continue
                ok[ok] &= shapely.distance(geoms[k], c[ok]) >= least
        for q in placed:
            ok &= np.hypot(*(cand - q).T) >= APART_M
        if not ok.any():
            gone.append(i)
            continue
        q = cand[int(np.argmax(ok))]
        moved.append(float(np.hypot(*(q - p))))
        out[i, :2] = q
        placed.append(q)
        # its crown keeps off the wall there (trees.clear_buildings)
        near = house.query_nearest(shapely.Point(q), return_distance=True, all_matches=False)[1]
        if len(near):
            out[i, 4] = max(min(out[i, 4], 2 * float(near[0])), 1.5)
    keep = np.ones(len(out), bool)
    keep[gone] = False
    lost = [[round(float(v)) for v in trees[i, :2]] for i in gone[:20]]
    out = out[keep]
    pts = shapely.points(out[:, 0], out[:, 1])
    reach = out[:, 4] / 2
    over = np.unique(room.query(pts, predicate="dwithin", distance=0.95 * reach)[0])
    out[over, 3] = out[over, 3].astype(int) | RAISED
    out[over, 2] = np.maximum(out[over, 2], LOWEST_RAISED_M)
    return out, {
        "in_the_way": len(bad),
        "moved": len(moved),
        "moved_m_p50_p95_max": [round(float(v), 1) for v in np.percentile(moved or [0], [50, 95, 100])],
        "left_out_no_verge": len(gone),
        "left_out_at": lost,
        "crowns_raised": len(over),
    }


def clear_lamps(trees: np.ndarray, lamps: np.ndarray) -> tuple[np.ndarray, dict]:
    """No lamp post goes through a crown: one at its rim ends before the lamp, one deeper in is pruned up over
    it, as it is over a lane."""
    out = trees.copy()
    if not len(lamps) or not len(out):
        return out, {"crowns_cut_back": 0, "crowns_raised": 0}
    tree = shapely.STRtree(shapely.points(lamps[:, 0], lamps[:, 1]))
    pair, d = tree.query_nearest(
        shapely.points(out[:, 0], out[:, 1]), max_distance=12.0, return_distance=True, all_matches=False
    )
    i = pair[0]
    r = out[i, 4] / 2
    rim = (d < r + LAMP_FREE_M) & (d - LAMP_FREE_M >= 0.6 * r)
    deep = (d < r + LAMP_FREE_M) & ~rim
    out[i[rim], 4] = 2 * (d[rim] - LAMP_FREE_M)
    out[i[deep], 3] = out[i[deep], 3].astype(int) | RAISED
    out[i[deep], 2] = np.maximum(out[i[deep], 2], LOWEST_RAISED_M)
    return out, {"crowns_cut_back": int(rim.sum()), "crowns_raised": int(deep.sum())}


def others(ctx, houses: np.ndarray) -> np.ndarray:
    """What a moved trunk keeps off besides vehicles: tracks, zebras, cycle paths, middles of walks, water."""
    from . import stops_load
    from .peds_rules import load_water

    parts, _ = stops_load.grounds(ctx, houses)
    shapes = [*(g for k in ("track", "zebra", "cycleway", "walkway") for g in parts[k]), *load_water(ctx)]
    out = np.empty(len(shapes), dtype=object)
    out[:] = shapes
    return out[~(shapely.is_missing(out) | shapely.is_empty(out))]
