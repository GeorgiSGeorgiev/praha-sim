"""Tunnel mouths moved out from under the streets that cross right behind them.

OSM splits a line at a tunnel mouth by eye. At the south mouth of the Těšnov tram underpass the ramp
from Hlávkův most crosses the tube a metre behind the mapped mouth: half the lane lay over the open
cutting, so the asphalt broke off at the headwall and cars dropped onto the trams 9 m below (user
2026-12-22). The headwall has to stand clear of such a street. Rule: where a street crosses a tunnel
line and its width comes closer to the mouth's opening than the headwall needs, the mouth moves out
along its own line (at most SHIFT_MAX_M) until it is clear; the tunnel line grows by the same piece.
Mouths side by side move together. A street running along the approach is never cleared and moves
nothing.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely
import shapely.ops

from . import lines as ln
from .portals import JOIN_M, RAIL_W, ROAD_SIDE, WALL_T_M

SHIFT_MAX_M = 9.0
SHIFT_STEP_M = 0.5
CLEAR_M = 1.0  # between the street's edge and the headwall's back
TUBE_END_M = 4.0  # the tunnel line's end lies this near the open line's
MAX_CLASS = 9
NEAR_M = 40.0  # a street crossing the tunnel farther in than this never reaches the mouth


def _mouths(lines: pd.DataFrame) -> list[tuple[int, bool]]:
    out = []
    for col, at_start in (("portal_start", True), ("portal_end", False)):
        if col in lines:
            out += [(int(r), at_start) for r in np.flatnonzero(lines[col].to_numpy(dtype=bool))]
    return out


def _at(g, at_start: bool, s: float) -> np.ndarray:
    p = g.interpolate(s if at_start else g.length - s)
    return np.array([p.x, p.y])


def clear_mouths(lines: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Lines with the mouths moved (geometry of the open line and of its tunnel), and counts."""
    out: dict = {"mouths_moved": 0, "mouths_moved_x_z_m": []}
    kind, cls = lines["kind"].to_numpy(), lines["cls"].to_numpy()
    geoms = lines["geometry"].to_numpy().copy()
    half = lines["width_m"].to_numpy(dtype=float) / 2
    streets = np.flatnonzero(
        (kind == ln.KIND_ROAD) & (cls <= MAX_CLASS) & ~lines["bridge"].to_numpy(dtype=bool)
    )
    tubes = np.flatnonzero(np.isin(kind, (ln.KIND_ROAD_TUNNEL, ln.KIND_RAIL_TUNNEL)))
    if not len(streets) or not len(tubes):
        return lines, out
    street_tree = shapely.STRtree(geoms[streets])
    tube_ends = shapely.STRtree(
        np.concatenate([shapely.get_point(geoms[tubes], 0), shapely.get_point(geoms[tubes], -1)])
    )
    found = []  # (row, at_start, tube row, tube at start, point, direction into the hill, shift)
    for r, at_start in _mouths(lines):
        g = geoms[r]
        m = _at(g, at_start, 0.0)
        near = tube_ends.query(shapely.Point(m), predicate="dwithin", distance=TUBE_END_M)
        near = [k for k in near.tolist() if kind[tubes[k % len(tubes)]] == kind[r] + 2]
        near.sort(key=lambda k: tube_ends.geometries[k].distance(shapely.Point(m)))
        if not near or g.length < 4.0:
            continue
        t, tube_start = int(tubes[near[0] % len(tubes)]), near[0] < len(tubes)
        d = _at(geoms[t], tube_start, 3.0) - m
        d /= max(float(np.hypot(*d)), 1e-9)
        side = np.array([-d[1], d[0]])
        inner = shapely.ops.substring(
            geoms[t],
            *((0.0, NEAR_M) if tube_start else (max(geoms[t].length - NEAR_M, 0.0), geoms[t].length)),
        )
        over = streets[street_tree.query(inner, predicate="crosses")]
        over = over[over != r]
        w = RAIL_W / 2 if kind[r] == ln.KIND_RAIL else half[r] + ROAD_SIDE
        shift = 0.0
        if len(over):

            def clear(s: float, g=g, at_start=at_start, d=d, side=side, w=w, over=over) -> bool:
                q = _at(g, at_start, s) + d * WALL_T_M
                face = shapely.LineString([q - side * w, q + side * w])
                return bool((shapely.distance(face, geoms[over]) >= half[over] + CLEAR_M).all())

            for s in np.arange(0.0, min(SHIFT_MAX_M, g.length - 2.0) + 0.01, SHIFT_STEP_M):
                if clear(s):
                    shift = float(s)
                    break
        found.append([r, at_start, t, tube_start, m, d, shift])
    for a in found:  # twins move together
        a.append(max(b[6] for b in found if np.hypot(*(a[4] - b[4])) < JOIN_M and float(a[5] @ b[5]) > 0.7))
    lines = lines.copy()
    for r, at_start, t, tube_start, m, d, _, shift in found:
        g = geoms[r]
        shift = min(shift, g.length - 2.0)
        if shift < SHIFT_STEP_M:
            continue
        L = g.length
        piece = shapely.ops.substring(g, *((0.0, shift) if at_start else (L - shift, L)))
        # the piece, from the new mouth inwards, goes before the tunnel's own points past the old mouth
        piece = np.asarray(piece.coords)[:, :2]
        piece = piece[::-1] if at_start else piece
        tc = np.asarray(geoms[t].coords)[:, :2]
        tc = tc if tube_start else tc[::-1]
        inside = np.flatnonzero((tc - m) @ d > 0.3)
        if not len(inside):
            continue
        tc = np.vstack([piece, tc[inside[0] :]])
        geoms[t] = shapely.LineString(tc if tube_start else tc[::-1])
        geoms[r] = shapely.ops.substring(g, *((shift, L) if at_start else (0.0, L - shift)))
        out["mouths_moved"] += 1
        out["mouths_moved_x_z_m"].append([round(float(m[0])), round(float(m[1])), shift])
    if out["mouths_moved"]:
        lines["geometry"] = geoms
    return lines, out
