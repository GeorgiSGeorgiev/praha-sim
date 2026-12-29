"""How evenly a street or a track runs over the ground as it is drawn (user 2026-12-24: "the road is very
bumpy now", Čechův most). Used by `pp ground` and by the data tests, so a change that makes streets ride
humps again fails.

Two measures over all graded streets (motorway to residential) and tracks:
- `joints`: lines that go on in each other but end at different heights: the ground steps there;
- `bumps`: the drawn ground along the line stands off the chord of the points BASE_M before and after it.
"""

from __future__ import annotations

import numpy as np
import shapely

from .grading_base import profile_height

BASE_M = 7.0
STEP_M = 1.0
BUMP_M = 0.15  # what one sees as a hump in a street at this base
JOINT_M = 0.15
SAME_M = 0.6  # ends this close are one point
ONE_PLACE_M = 25.0
MAX_CLASS = 7  # residential streets and better


def samples(geoms: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """(line, distance, x, z) every STEP_M along the lines, up to both ends."""
    length = shapely.length(geoms)
    n = np.floor(length / STEP_M).astype(int) + 1
    line = np.repeat(np.arange(len(geoms)), n)
    s = (np.arange(n.sum()) - np.repeat(np.r_[0, np.cumsum(n)[:-1]], n)) * STEP_M
    p = shapely.line_interpolate_point(geoms[line], s)
    return line, s, shapely.get_x(p), shapely.get_y(p)


def bumps(geoms: np.ndarray, at) -> np.ndarray:
    """Rows (height off the chord, x, z, line) of every sample more than BUMP_M off, `at(x, z)` = ground."""
    if not len(geoms):
        return np.empty((0, 4))
    at_ = samples(geoms)
    line, _s, x, z = at_
    off = offsets(at_, at)
    bad = np.flatnonzero(np.abs(off) > BUMP_M)
    return np.column_stack([off[bad], x[bad], z[bad], line[bad]])


def offsets(sampled: tuple, at) -> np.ndarray:
    """Height of every sample (from `samples`) off the chord BASE_M to either side."""
    line, _s, x, z = sampled
    h = at(x, z)
    k = round(BASE_M / STEP_M)
    off = np.zeros(len(h))
    mid = np.arange(k, len(h) - k)
    ok = (line[mid - k] == line[mid]) & (line[mid + k] == line[mid])
    mid = mid[ok]
    off[mid] = h[mid] - (h[mid - k] + h[mid + k]) / 2
    return np.nan_to_num(off)


def places(rows: np.ndarray) -> np.ndarray:
    """The worst row of every place (rows within ONE_PLACE_M of a worse one are the same place)."""
    rows = rows[np.argsort(-np.abs(rows[:, 0]), kind="stable")]
    kept: list[int] = []
    cells: dict[tuple[int, int], list[int]] = {}
    for i, (x, z) in enumerate(rows[:, 1:3]):
        c, r = int(x // ONE_PLACE_M), int(z // ONE_PLACE_M)
        near = (j for a in (-1, 0, 1) for b in (-1, 0, 1) for j in cells.get((c + a, r + b), ()))
        if any(np.hypot(rows[j, 1] - x, rows[j, 2] - z) < ONE_PLACE_M for j in near):
            continue
        cells.setdefault((c, r), []).append(i)
        kept.append(i)
    return rows[kept]


def joints(geoms: np.ndarray, h_start: np.ndarray, h_end: np.ndarray) -> np.ndarray:
    """Rows (difference, x, z, line) of line ends that meet at different heights."""
    pts = np.concatenate([shapely.get_point(geoms, 0), shapely.get_point(geoms, -1)])
    h = np.concatenate([h_start, h_end])
    a, b = shapely.STRtree(pts).query(pts, predicate="dwithin", distance=SAME_M)
    n = len(geoms)
    m = (a < b) & (a % n != b % n) & (np.abs(h[a] - h[b]) > JOINT_M)
    a, b = a[m], b[m]
    return np.column_stack([h[a] - h[b], shapely.get_x(pts[a]), shapely.get_y(pts[a]), a % n])


def paths_report(P, Q, cls: np.ndarray, stairs: int, at) -> dict:
    """The same for footways and paths `Q` (`cls` of their lines; no stairs), and `off_street`: path ends that
    meet a street or track of `P` at another height (one walked up through the air, user 2026-12-29)."""
    if Q is None or not len(Q):
        return {}
    out = report(Q, np.where(cls != stairs, 0, 99), at)
    walk = np.flatnonzero(cls != stairs)
    ends = np.concatenate([shapely.get_point(Q.geoms[walk], 0), shapely.get_point(Q.geoms[walk], -1)])
    h = np.concatenate([Q.h[Q.start[walk]], Q.h[Q.start[walk] + Q.count[walk] - 1]])
    e, s = P.tree.query(ends, predicate="dwithin", distance=SAME_M)
    d = h[e] - profile_height(P, s, shapely.line_locate_point(P.geoms[s], ends[e]))
    bad = np.flatnonzero(np.abs(d) > JOINT_M)
    rows = np.column_stack(
        [d[bad], shapely.get_x(ends[e[bad]]), shapely.get_y(ends[e[bad]]), walk[e[bad] % len(walk)]]
    )
    off = places(rows)
    return out | {"off_street": len(off), "worst_off_street": np.round(off[:12, :3], 1).tolist()}


def report(P, cls: np.ndarray, at) -> dict:
    """Bumps and joints of the graded profiles `P` (streets of class <= MAX_CLASS and tracks; `cls`: the class
    of each profile's line) over the drawn ground `at(x, z)`, for the pack report and the data tests."""
    sel = np.flatnonzero(P.rail | (cls <= MAX_CLASS))
    geoms = P.geoms[sel]
    b = places(bumps(geoms, at))
    j = places(joints(geoms, P.h[P.start[sel]], P.h[P.start[sel] + P.count[sel] - 1]))
    return {
        "bumps": len(b),
        "bumps_over_30_cm": int((np.abs(b[:, 0]) > 0.3).sum()),
        "joints": len(j),
        "worst_bumps": np.round(b[:12, :3], 1).tolist(),
        "worst_joints": np.round(j[:12, :3], 1).tolist(),
    }
