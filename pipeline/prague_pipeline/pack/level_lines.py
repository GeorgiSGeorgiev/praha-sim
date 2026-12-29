"""One even surface for all streets and tracks on the ground (user 2026-12-24: "the road is very bumpy now",
Čechův most).

Every graded line gets its height profile on its own (pack/grading.py). Two tracks in one street, a street
and the track in it, or two pieces of one track then differ by some decimetres, and up to a metre where one
of them runs along a slope; each corner of the terrain grid takes the height of the line nearest to it, so
the ground, and everything on it, hopped between them. Here all profiles are settled together, by least
squares over all their samples:

- lines that overlap or touch at one level have one height there (`BESIDE`);
- lines that meet at an end meet at one height (`JOINT`), and one going on in the other bends no more there
  than anywhere else;
- every profile stays smooth along (`BEND`) and near its own height (`OWN`);
- heights other steps set on purpose hold: the way into a tunnel, a deck's end, a street under a deck or
  over a tube (`HELD`).

Lines at different levels (a quay road under a street on the wall) are left apart: over `LEVEL_M`.
"""

from __future__ import annotations

import numpy as np
import shapely

from .grading_base import STEP_M, Profiles

OWN = 0.12
BEND = {False: 4.0, True: 25.0}  # streets, tracks: a track bends more slowly
BESIDE = 6.0
JOINT = 200.0
HELD = 60.0
LEVEL_M = 1.3
JOINT_LEVEL_M = 1.5  # ends further apart than this do not meet in truth (a mapping error, a wall)
PATH_JOINT_LEVEL_M = 6.0  # ... of footpaths: both ends are the same point of the map
FIXED = 1e4  # streets and tracks while the paths are settled onto them
SET_PATH = 2.0
TOUCH_M = 1.0  # edges this close are one surface
JOIN_M = 0.6
ON_COS = 0.85  # one line goes on in another when it turns less than about 30 degrees
MOUTH_M = 70.0
DECK_M = 8.0
SET_M = 0.05  # a later step moved a sample by more than this: on purpose
ITERATIONS = 600
RESIDUAL = 1e-5


class _Rows:
    """Weighted equations sum(coef * h[index]) = rhs with up to four terms each."""

    def __init__(self) -> None:
        self.idx: list[np.ndarray] = []
        self.coef: list[np.ndarray] = []
        self.w: list[np.ndarray] = []

    def add(self, idx: np.ndarray, coef: np.ndarray, w: np.ndarray) -> None:
        if not len(idx):
            return
        k = 4 - idx.shape[1]
        self.idx.append(np.pad(idx, ((0, 0), (0, k))))
        self.coef.append(np.pad(coef, ((0, 0), (0, k))))
        self.w.append(w)

    def done(self) -> tuple[np.ndarray, np.ndarray]:
        idx = np.concatenate(self.idx)
        return idx, np.concatenate(self.coef) * np.sqrt(np.concatenate(self.w))[:, None]


def _sample_points(P: Profiles) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    line = np.repeat(np.arange(len(P)), P.count)
    k = np.arange(len(P.h)) - P.start[line]
    s = np.minimum(k * STEP_M, P.length[line])
    return line, s, shapely.line_interpolate_point(P.geoms[line], s)


def _along(P: Profiles, line: np.ndarray, s: np.ndarray, rows: _Rows) -> None:
    """Every inner sample lies on the straight between its neighbours."""
    m = np.flatnonzero((line[2:] == line[1:-1]) & (line[:-2] == line[1:-1])) + 1
    if not len(m):
        return
    d0 = np.maximum(s[m] - s[m - 1], 1.0) / STEP_M
    d1 = np.maximum(s[m + 1] - s[m], 1.0) / STEP_M
    rail = P.rail[line[m]] if P.rail is not None else np.zeros(len(m), dtype=bool)
    rows.add(
        np.column_stack([m - 1, m, m + 1]),
        np.column_stack([1 / d0, -1 / d0 - 1 / d1, 1 / d1]),
        np.where(rail, BEND[True], BEND[False]),
    )


def _beside(P: Profiles, line: np.ndarray, pts: np.ndarray, rows: _Rows) -> int:
    """A sample inside another line's band has that line's height there."""
    reach = float(P.half.max()) * 2 + TOUCH_M
    ends = P.start + P.count - 1
    n = 0
    for a in range(0, len(pts), 200_000):
        i, j = P.tree.query(pts[a : a + 200_000], predicate="dwithin", distance=reach)
        i += a
        ok = line[i] != j
        i, j = i[ok], j[ok]
        d = shapely.distance(pts[i], P.geoms[j])
        ok = d < P.half[line[i]] + P.half[j] + TOUCH_M
        i, j, d = i[ok], j[ok], d[ok]
        f = shapely.line_locate_point(P.geoms[j], pts[i])
        k0 = P.start[j] + np.minimum((f / STEP_M).astype(np.int64), np.maximum(P.count[j] - 2, 0))
        k1 = np.minimum(k0 + 1, ends[j])
        s0 = (k0 - P.start[j]) * STEP_M
        s1 = np.minimum((k1 - P.start[j]) * STEP_M, P.length[j])
        t = ((f - s0) / np.maximum(s1 - s0, 1e-6)).clip(0, 1)
        there = P.h[k0] * (1 - t) + P.h[k1] * t
        ok = np.abs(P.h[i] - there) < LEVEL_M
        i, k0, k1, t, d, j = i[ok], k0[ok], k1[ok], t[ok], d[ok], j[ok]
        # full weight where the bands overlap by much, less where they only touch
        deep = ((P.half[line[i]] + P.half[j] + TOUCH_M - d) / 2.0).clip(0.05, 1)
        rows.add(np.column_stack([i, k0, k1]), np.column_stack([np.ones(len(i)), t - 1, -t]), BESIDE * deep)
        n += len(i)
    return n


def _joints(P: Profiles, rows: _Rows, within: np.ndarray | None = None) -> int:
    n = len(P)
    ends = np.concatenate([shapely.get_point(P.geoms, 0), shapely.get_point(P.geoms, -1)])
    at = np.concatenate([P.start, P.start + P.count - 1])
    inner = np.concatenate([P.start + np.minimum(1, P.count - 1), P.start + np.maximum(P.count - 2, 0)])
    d = np.minimum(8.0, P.length)
    back = np.concatenate(
        [shapely.line_interpolate_point(P.geoms, d), shapely.line_interpolate_point(P.geoms, P.length - d)]
    )
    u = np.column_stack(
        [shapely.get_x(back) - shapely.get_x(ends), shapely.get_y(back) - shapely.get_y(ends)]
    )
    u /= np.maximum(np.hypot(u[:, 0], u[:, 1]), 1e-9)[:, None]
    a, b = shapely.STRtree(ends).query(ends, predicate="dwithin", distance=JOIN_M)
    # (`within`: per line, how far apart its ends may lie and still meet)
    lim = JOINT_LEVEL_M if within is None else np.maximum(within[a % n], within[b % n])
    m = (a < b) & (np.abs(P.h[at[a]] - P.h[at[b]]) < lim)
    a, b = a[m], b[m]
    rows.add(np.column_stack([at[a], at[b]]), np.tile([1.0, -1.0], (len(a), 1)), np.full(len(a), JOINT))
    on = (u[a] * u[b]).sum(axis=1) < -ON_COS
    a, b = a[on], b[on]
    rail = P.rail[a % n] if P.rail is not None else np.zeros(len(a), dtype=bool)
    d0 = np.maximum(np.minimum(P.length[a % n], STEP_M), 1.0) / STEP_M
    d1 = np.maximum(np.minimum(P.length[b % n], STEP_M), 1.0) / STEP_M
    rows.add(
        np.column_stack([inner[a], at[a], at[b], inner[b]]),
        np.column_stack([1 / d0, -1 / d0, -1 / d1, 1 / d1]),
        np.where(rail, BEND[True], BEND[False]),
    )
    return int(m.sum())


def _own(P: Profiles, first: np.ndarray, line: np.ndarray, s: np.ndarray, pts: np.ndarray) -> np.ndarray:
    """How firmly each sample keeps its height."""
    w = np.full(len(P.h), OWN)
    w[np.abs(P.h - first) > SET_M] = HELD
    if P.portal is not None:
        w[P.portal[line, 0] & (s < MOUTH_M)] = HELD
        w[P.portal[line, 1] & (P.length[line] - s < MOUTH_M)] = HELD
    if P.aprons:
        a = np.asarray(P.aprons, dtype=float)
        k, i = shapely.STRtree(pts).query(
            shapely.points(a[:, 0], a[:, 1]), predicate="dwithin", distance=DECK_M
        )
        near = np.abs(P.h[i] - a[k, 2]) < 0.5
        w[i[near]] = HELD
    return w


def settle_paths(Q: Profiles, P: Profiles, first: np.ndarray, stairs: np.ndarray) -> dict:
    """The footways and paths `Q` on one surface too, with the settled streets and tracks `P`, which stay
    where they are: a path met the next one, or its street, up to 4 m higher or lower (Mlýnská under the
    railway, user 2026-12-29). `first`: the paths' heights before the streets beside them set some; `stairs`:
    per path, it climbs in steps (its ends lie where they lie)."""
    if not len(Q) or not len(P):
        return {}
    both = Profiles(
        np.concatenate([P.geoms, Q.geoms]),
        np.concatenate([P.half, Q.half]),
        np.concatenate([P.start, Q.start + len(P.h)]),
        np.concatenate([P.count, Q.count]),
        np.concatenate([P.length, Q.length]),
        np.concatenate([P.h, Q.h]),
        shapely.STRtree(np.concatenate([P.geoms, Q.geoms])),
    )
    both.rail = np.concatenate(
        [P.rail if P.rail is not None else np.zeros(len(P), dtype=bool), np.zeros(len(Q), dtype=bool)]
    )
    within = np.concatenate([np.zeros(len(P)), np.where(stairs, JOINT_LEVEL_M, PATH_JOINT_LEVEL_M)])
    own = np.full(len(both.h), FIXED)
    # a pavement at its street's level, or a path lowered under a deck, holds that; the others give way
    own[len(P.h) :] = np.where(np.abs(Q.h - first) > SET_M, SET_PATH, OWN)
    got = _settle(both, own, within)
    Q.h[:] = both.h[len(P.h) :]
    return got


def settle(P: Profiles, first: np.ndarray) -> dict:
    """Settle all profiles of `P` together, in place; `first`: the heights before the steps that set some
    on purpose. Returns counts for the report."""
    if not len(P):
        return {}
    line, s, pts = _sample_points(P)
    return _settle(P, _own(P, first, line, s, pts), None)


def _settle(P: Profiles, own: np.ndarray, within: np.ndarray | None) -> dict:
    """`own`: how firmly each sample keeps its height."""
    if not len(P):
        return {}
    lost = ~np.isfinite(P.h)  # samples outside the elevation model take no part
    P.h[lost] = 0.0
    line, s, pts = _sample_points(P)
    rows = _Rows()
    _along(P, line, s, rows)
    beside = _beside(P, line, pts, rows)
    joints = _joints(P, rows, within)
    idx, coef = rows.done()
    coef[(lost[idx] & (coef != 0)).any(axis=1)] = 0.0
    n = len(P.h)
    base = P.h.copy()

    def normal(v: np.ndarray) -> np.ndarray:
        r = (coef * v[idx]).sum(axis=1)
        return own * v + np.bincount(idx.ravel(), (coef * r[:, None]).ravel(), minlength=n)

    # conjugate gradients on the change of the heights, scaled by the diagonal
    diag = own + np.bincount(idx.ravel(), (coef**2).ravel(), minlength=n)
    x = np.zeros(n)
    r = own * base - normal(base)
    q = r / diag
    p = q.copy()
    rq = float(r @ q)
    stop = RESIDUAL**2 * max(rq, 1e-12)
    it = 0
    while it < ITERATIONS and rq > stop:
        ap = normal(p)
        a = rq / float(p @ ap)
        x += a * p
        r -= a * ap
        q = r / diag
        new = float(r @ q)
        p = q + (new / rq) * p
        rq = new
        it += 1
    P.h[:] = base + x
    P.h[lost] = np.nan
    return {
        "samples": n,
        "beside_pairs": beside,
        "joints": joints,
        "iterations": it,
        "moved_over_30_cm": int((np.abs(x) > 0.3).sum()),
        "moved_most_m": round(float(np.abs(x).max()), 2),
    }
