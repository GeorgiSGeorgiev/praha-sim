import numpy as np
import shapely

from prague_pipeline.pack import grading, sidewalks


def _profiles(geoms, half, heights) -> grading.Profiles:
    geoms = np.array(geoms, dtype=object)
    length = shapely.length(geoms)
    count = (np.ceil(length / grading.STEP_M).astype(np.int64) + 1).clip(2)
    start = np.r_[0, np.cumsum(count)[:-1]]
    h = np.concatenate(
        [
            np.asarray(f(np.minimum(np.arange(c) * grading.STEP_M, L)), dtype=float)
            for f, c, L in zip(heights, count, length, strict=True)
        ]
    )
    return grading.Profiles(
        geoms, np.asarray(half, dtype=float), start, count, length, h, shapely.STRtree(geoms)
    )


def test_a_pavement_beside_a_street_takes_its_level_and_a_path_across_it_does_not():
    street = _profiles([shapely.LineString([(0, 0), (100, 0)])], [4.0], [lambda s: 196.0 + 0 * s])
    # a pavement 6 m from the centre (2 m beyond the edge) whose DEM flips between the quay and the street
    flip = lambda s: np.where((s // 8) % 2 == 0, 192.0, 199.0)  # noqa: E731
    across = lambda s: 196.0 + 0.1 * s  # noqa: E731
    paths = _profiles(
        [shapely.LineString([(0, 6), (100, 6)]), shapely.LineString([(50, -30), (50, 30)])],
        [1.0, 1.0],
        [flip, across],
    )
    before = paths.h.copy()
    n = sidewalks.follow_streets(paths, street)
    s0, c0 = paths.start[0], paths.count[0]
    assert n >= c0
    assert np.allclose(paths.h[s0 : s0 + c0], 196.0)
    s1, c1 = paths.start[1], paths.count[1]
    assert np.allclose(paths.h[s1 : s1 + c1], before[s1 : s1 + c1])  # crosses the street: its own profile


def test_a_pavement_between_two_streets_at_two_levels_stays_on_one():
    """-1455, -2238 (user 2026-12-29): a yard 2.5 m over the street; the pavement between them hopped."""
    street = _profiles(
        [shapely.LineString([(0, 0), (100, 0)]), shapely.LineString([(0, 11), (100, 11)])],
        [3.8, 3.8],
        [lambda s: 194.0 + 0 * s, lambda s: 196.6 + 0 * s],
    )
    # it winds a little: now this, now that edge is nearer
    path = shapely.LineString([(x, 5.5 + (0.6 if x // 10 % 2 else -0.6)) for x in range(0, 101, 5)])
    paths = _profiles([path], [1.0], [lambda s: 195.0 + 0 * s])
    sidewalks.follow_streets(paths, street)
    assert np.ptp(paths.h) < 0.01
