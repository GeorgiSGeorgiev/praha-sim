"""Walls that a bridge ends just in front of: the wall is that bridge's abutment and stands at its end.

A wall found between two lines, mapped, or beside a road under a deck is some decimetres off; where a deck
ended up to a metre and a half before it, the track or street stepped off the deck onto the low ground
before the wall and up again (three tracks at (1141, -1163): 4.6 to 6.3 m, 2026-12-24).
"""

from __future__ import annotations

import numpy as np
import shapely

from .step_core import Step

END_M = 1.5  # a deck ending this near before a wall ends at it
PAST_M = 0.15  # the wall then stands this far under the deck
EASE_M = 12.0  # along the wall, back to its own line
TUNNEL = ("portal", "approach")  # stand where their tunnel's opening and cutting are, and stay there


def _moved(st: Step, ends: np.ndarray) -> Step | None:
    line = shapely.LineString(st.xz)
    p = shapely.points(ends)
    s = shapely.line_locate_point(line, p)
    at = shapely.get_coordinates(shapely.line_interpolate_point(line, s))
    a = shapely.get_coordinates(shapely.line_interpolate_point(line, np.maximum(s - 1, 0)))
    b = shapely.get_coordinates(shapely.line_interpolate_point(line, np.minimum(s + 1, line.length)))
    d = b - a
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
    low = np.column_stack([d[:, 1], -d[:, 0]])  # the upper side is on the left
    off = ((ends - at) * low).sum(axis=1)
    # (beside the wall, not beyond one of its ends)
    ok = (off > 0) & (off <= END_M) & (s > 0.5) & (s < line.length - 0.5)
    if not ok.any():
        return None
    s, off, low = s[ok], off[ok] + PAST_M, low[ok]
    k = shapely.line_locate_point(line, shapely.points(st.xz))
    extra = np.concatenate([s, s - EASE_M, s + EASE_M])
    at_k = np.unique(np.round(np.concatenate([k, extra[(extra > 0) & (extra < line.length)]]), 2))
    xz = shapely.get_coordinates(shapely.line_interpolate_point(line, at_k))
    w = off[None, :] * (1 - np.abs(at_k[:, None] - s[None, :]) / EASE_M).clip(0, 1)
    j = w.argmax(axis=1)
    xz = xz + low[j] * w.max(axis=1)[:, None]
    return Step(xz, np.interp(at_k, k, st.top), np.interp(at_k, k, st.bottom), st.source, st.done, st.back)


def settle(steps: list[Step], ends: np.ndarray) -> list:
    """Move the walls (in place) to the deck ends `ends` (n, 2) just before them; returns where."""
    if not len(ends) or not steps:
        return []
    tree = shapely.STRtree(shapely.points(ends))
    lines = np.array([shapely.LineString(s.xz) for s in steps], dtype=object)
    i, e = tree.query(lines, predicate="dwithin", distance=END_M)
    out = []
    for k in np.unique(i):
        if steps[k].source in TUNNEL:
            continue
        st = _moved(steps[k], ends[e[i == k]])
        if st is not None:
            steps[k] = st
            out.append([round(float(v)) for v in ends[e[i == k]][0]])
    return out


def deck_ends(lines) -> np.ndarray:
    """Where a road or track leaves a bridge for the ground (n, 2)."""
    geoms = lines["geometry"].to_numpy()
    kind = lines["kind"].isin([0, 1]).to_numpy()
    deck = lines["bridge"].to_numpy(dtype=bool)

    def ends(m: np.ndarray) -> np.ndarray:
        return np.concatenate([shapely.get_point(geoms[m], k) for k in (0, -1)])

    if not (kind & deck).any() or not (kind & ~deck).any():
        return np.empty((0, 2))
    p = ends(kind & deck)
    on = np.unique(shapely.STRtree(ends(kind & ~deck)).query(p, predicate="dwithin", distance=0.5)[0])
    return shapely.get_coordinates(p[on])
