"""Walls moved off the corners of the footways on their top.

OSM ties a footway to a retaining wall by a shared node where the way bends or ends at the wall's edge.
The wall then ran through the corner of the pavement, and people on it dropped 4 m to the foot and
climbed back (beside Hlávkův most, user 2026-12-22: "people walk on a hill there"). Rule: where a wall
touches a footway that stays on its top, the wall steps out round it, over TAPER_M on each side. A
footway that goes on beyond the wall crosses it and is not touched (step_lines.clear_crossings).

The same the other way round: a pavement at the foot of a wall, mapped a little inside it, pulled single
corners of the upper ground down to itself and tore the wall open (the embankment under Letná, -269 -725,
user 2026-12-24). There the wall steps back from the pavement, as far as the street on its top leaves room.
"""

from __future__ import annotations

import numpy as np
import shapely

from .grading import Profiles, profile_height
from .step_core import Step, simplify

CLEAR_M = 0.5  # between the footway's edge and the wall
MAX_M = 2.5  # a wall moves at most this far
TAPER_M = 5.0
SIMPLIFY_M = 0.5  # as steps.SIMPLIFY_M
LEVEL_M = 1.2  # the footway lies this near the wall's top (or foot) ...
RISE_M = 1.5  # ... and this far from its foot (or top)
BEYOND_M = 2.5  # a footway reaching this far past the wall's face crosses it


def step_round(
    steps: list[Step], paths: Profiles | None, streets: Profiles | None = None, cutting=False
) -> dict:
    """Walls (in place) stepped round footway corners; counts, with the places. `cutting`: walls of tunnel
    approaches, which only step back from pavements at their foot, and not at their joined ends."""
    out: dict = {"walls_off_path_corners": 0, "walls_off_path_corners_x_z_m": []}
    out |= {"walls_off_paths_at_foot": 0, "walls_off_paths_at_foot_x_z_m": []}
    if paths is None or not len(paths):
        return out
    reach = float(paths.half.max()) + CLEAR_M
    for st in steps:
        line = shapely.LineString(st.xz)
        if line.length < 4.0 or not len(paths.tree.query(line, predicate="dwithin", distance=reach)):
            continue
        cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(st.xz, axis=0).T))]
        s = np.unique(np.r_[cum, np.arange(0.0, line.length, 1.0)])
        p = shapely.line_interpolate_point(line, s)
        top, foot = np.interp(s, cum, st.top), np.interp(s, cum, st.bottom)
        a = shapely.get_coordinates(shapely.line_interpolate_point(line, np.maximum(s - 0.5, 0.0)))
        b = shapely.get_coordinates(shapely.line_interpolate_point(line, np.minimum(s + 0.5, line.length)))
        u = (b - a) / np.maximum(np.hypot(*(b - a).T), 1e-9)[:, None]
        low = np.column_stack([u[:, 1], -u[:, 0]])  # towards the foot: the upper side is on the left
        need = _needs(line, paths, s, p, u, low, top, foot, reach)
        back = _needs(line, paths, s, p, u, -low, foot, top, reach)
        back = np.minimum(back, _space(streets, p, u, -low, top)) * (need < 0.2)
        if cutting:
            need[:] = 0.0
            back *= (s > 4 * TAPER_M) & (s < line.length - 4 * TAPER_M)
        if max(need.max(), back.max()) < 0.2:
            continue
        c = shapely.get_coordinates(p)
        for name, by in (("walls_off_path_corners", need), ("walls_off_paths_at_foot", back)):
            if by.max() >= 0.2:
                k = int(np.argmax(by))
                out[name] += 1
                out[f"{name}_x_z_m"].append(
                    [round(float(c[k, 0])), round(float(c[k, 1])), round(float(by[k]), 1)]
                )
        near = np.clip(1 - np.abs(s[:, None] - s[None, :]) / TAPER_M, 0, 1)
        move = np.max(need[None, :] * near, axis=1) - np.max(back[None, :] * near, axis=1)
        # the wall's own points stay as they are outside the bulge (a wall resampled whole was simplified
        # to another line 14 m away and ran past the end of a deck standing on it, 1130, -901)
        moved = move != 0
        r = simplify(st, SIMPLIFY_M) or st
        rs = shapely.line_locate_point(line, shapely.points(r.xz))
        far = np.min(np.where(moved, np.abs(s[None, :] - rs[:, None]), np.inf), axis=1) > 1.0
        at = np.r_[rs[far], s[moved]]
        o = np.argsort(at, kind="stable")
        st.xz = np.vstack([r.xz[far], (c + low * move[:, None])[moved]])[o]
        st.top, st.bottom = np.r_[r.top[far], top[moved]][o], np.r_[r.bottom[far], foot[moved]][o]
        st.done = True
    return out


def _needs(line, paths: Profiles, s, p, u, out, own, other, reach: float) -> np.ndarray:
    """Metres the wall has to move at each point `p` towards `out` (unit vectors across it) to clear the
    footways that lie at its `own` level and not at the `other` one."""
    # `out` to the right of the wall's direction is the foot's side
    right = float(np.median(u[:, 0] * out[:, 1] - u[:, 1] * out[:, 0])) < 0
    face = shapely.buffer(line, -40.0 if right else 40.0, single_sided=True)
    inner = shapely.buffer(line, BEYOND_M)
    need = np.zeros(len(s))
    for i in paths.tree.query(line, predicate="dwithin", distance=reach).tolist():
        g = paths.geoms[i]
        near = shapely.intersection(g, shapely.buffer(line, 12.0))
        if shapely.length(shapely.intersection(shapely.difference(near, inner), face)) > 0.5:
            continue  # it goes on beyond the wall
        at = shapely.line_locate_point(g, p)
        q = shapely.line_interpolate_point(g, at)
        v = profile_height(paths, np.full(len(s), i), at)
        off = shapely.get_coordinates(q) - shapely.get_coordinates(p)
        past = (off * out).sum(axis=1)  # the footway's middle, metres past the wall's line
        beside = np.abs((off * u).sum(axis=1)) < 1.0
        want = past + float(paths.half[i]) + CLEAR_M
        ok = beside & (np.abs(v - own) < LEVEL_M) & (np.abs(v - other) > RISE_M) & (want < MAX_M + 0.01)
        need = np.maximum(need, np.where(ok, want, 0.0))
    return need


def _space(streets: Profiles | None, p, u, out, top) -> np.ndarray:
    """How far the wall may step back at each point before it stands in a street on its top."""
    free = np.full(len(p), MAX_M)
    if streets is None or not len(streets):
        return free
    pi, li = streets.tree.query(p, predicate="dwithin", distance=MAX_M + float(streets.half.max()))
    if not len(pi):
        return free
    at = shapely.line_locate_point(streets.geoms[li], p[pi])
    q = shapely.line_interpolate_point(streets.geoms[li], at)
    off = shapely.get_coordinates(q) - shapely.get_coordinates(p[pi])
    past = (off * out[pi]).sum(axis=1)
    on = (np.abs(profile_height(streets, li, at) - top[pi]) < LEVEL_M) & (past > 0)
    np.minimum.at(free, pi[on], np.maximum(past[on] - streets.half[li[on]] - 0.2, 0.0))
    return free
