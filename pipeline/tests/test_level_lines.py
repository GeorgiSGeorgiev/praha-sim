"""Streets and tracks settled to one even surface (pack/level_lines.py) and its measure (pack/evenness.py)."""

from __future__ import annotations

import numpy as np
import shapely
from shapely.geometry import LineString

from prague_pipeline.pack import evenness, level_lines
from prague_pipeline.pack.grading_base import STEP_M, Profiles, profile_height


def _profiles(rows) -> Profiles:
    """rows: (points, half width, is a track, height at a distance along)."""
    geoms = np.array([LineString(r[0]) for r in rows], dtype=object)
    length = shapely.length(geoms)
    count = np.ceil(length / STEP_M).astype(int) + 1
    start = np.r_[0, np.cumsum(count)[:-1]]
    h = np.concatenate(
        [
            np.array([r[3](s) for s in np.minimum(np.arange(n) * STEP_M, d)], dtype=float)
            for r, n, d in zip(rows, count, length, strict=True)
        ]
    )
    rail = np.array([r[2] for r in rows])
    half = np.array([r[1] for r in rows], dtype=float)
    return Profiles(geoms, half, start, count, length, h, shapely.STRtree(geoms), rail=rail)


def test_two_tracks_in_one_street_get_one_height():
    P = _profiles(
        [
            ([(0, 0), (120, 0)], 1.3, True, lambda s: 196.0),
            ([(0, 2.8), (120, 2.8)], 1.3, True, lambda s: 196.8),
        ]
    )
    level_lines.settle(P, P.h.copy())
    a, b = P.h[P.start[0] : P.start[0] + P.count[0]], P.h[P.start[1] : P.start[1] + P.count[1]]
    assert np.abs(a - b).max() < 0.05
    assert abs(a.mean() - 196.4) < 0.1


def test_a_track_going_on_in_another_has_no_step():
    P = _profiles(
        [
            ([(0, 0), (60, 0)], 1.3, True, lambda s: 196.0),
            ([(60, 0), (120, 0)], 1.3, True, lambda s: 196.7),
        ]
    )
    ends = P.start, P.start + P.count - 1
    assert len(evenness.joints(P.geoms, P.h[ends[0]], P.h[ends[1]])) == 1
    level_lines.settle(P, P.h.copy())
    assert len(evenness.joints(P.geoms, P.h[ends[0]], P.h[ends[1]])) == 0

    def at(x, _z):
        i = (x > 60).astype(int)
        return profile_height(P, i, np.where(i, x - 60, x))

    assert len(evenness.bumps(P.geoms, at)) == 0


def test_a_quay_under_a_street_on_the_wall_stays_down():
    P = _profiles(
        [
            ([(0, 0), (120, 0)], 3.0, False, lambda s: 188.0),
            ([(0, 5), (120, 5)], 3.0, False, lambda s: 194.0),
        ]
    )
    level_lines.settle(P, P.h.copy())
    assert np.allclose(P.h[: P.count[0]], 188.0, atol=0.02)
    assert np.allclose(P.h[P.start[1] :], 194.0, atol=0.02)


def test_heights_set_on_purpose_hold():
    first = _profiles([([(0, 0), (120, 0)], 3.0, False, lambda s: 200.0)])
    P = _profiles([([(0, 0), (120, 0)], 3.0, False, lambda s: 200.0 + max(0.0, 1.5 - s / 20))])
    level_lines.settle(P, first.h)
    assert abs(P.h[0] - 201.5) < 0.1


def test_a_hump_is_found():
    g = np.array([LineString([(0, 0), (60, 0)])], dtype=object)
    rows = evenness.bumps(g, lambda x, z: 200 + 0.5 * np.exp(-(((x - 30) / 3) ** 2)))
    assert len(evenness.places(rows)) == 1
    assert len(evenness.bumps(g, lambda x, z: 200 + 0.06 * x)) == 0


def test_a_path_meets_the_street_and_the_next_path_at_their_height():
    """Mlýnská (user 2026-12-29): a path under the railway met its street 3 m higher; stairs may."""
    P = _profiles([([(0, 0), (60, 0)], 3.8, False, lambda s: 184.0)])
    rows = [
        ([(60, 0), (60, 60)], 1.0, False, lambda s: 187.0),
        ([(60, 60), (60, 120)], 1.0, False, lambda s: 185.5),
        ([(0, 0), (0, 40)], 1.0, False, lambda s: 187.0),
    ]
    Q = _profiles(rows)
    level_lines.settle_paths(Q, P, Q.h.copy(), np.array([False, False, True]))
    first, last = Q.h[Q.start], Q.h[Q.start + Q.count - 1]
    assert np.allclose(P.h, 184.0)
    assert abs(first[0] - 184.0) < 0.1
    assert abs(last[0] - first[1]) < 0.1
    assert first[2] > 186.5  # stairs start where they start
