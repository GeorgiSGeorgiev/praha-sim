"""pack/peds_cross: a walkway over a road at street level gets a crossing over the carriageway."""

import numpy as np
import shapely

from prague_pipeline.pack import peds_cross as pcx

FOOT, CROSS = 2, 7


def attrs(n: int, typ: int = FOOT) -> dict[str, np.ndarray]:
    return {
        "type": np.full(n, typ),
        "xkind": np.zeros(n, dtype=np.int64),
        "bridge": np.zeros(n, dtype=bool),
        "tunnel": np.zeros(n, dtype=bool),
        "width": np.full(n, np.nan),
    }


def walks(*lines) -> np.ndarray:
    out = np.empty(len(lines), dtype=object)
    out[:] = [shapely.LineString(ln) for ln in lines]
    return out


ROAD = walks([(0, 0), (100, 0)])


def test_a_walkway_over_a_road_is_cut_into_pavement_crossing_pavement():
    g, a, n = pcx.split_crossings(
        walks([(50, -20), (50, 20)]), attrs(1), (FOOT,), CROSS, ROAD, np.array([4.0])
    )
    assert n == 1
    assert a["type"].tolist() == [FOOT, CROSS, FOOT]
    assert a["xkind"].tolist() == [0, pcx.UNMARKED, 0]
    assert abs(g[1].length - 2 * (4.0 + pcx.KERB_M)) < 1e-6


def test_no_crossing_along_a_road_at_a_kerb_end_or_beside_a_mapped_one():
    along = walks([(10, 1), (40, 1.5)])
    assert pcx.split_crossings(along, attrs(1), (FOOT,), CROSS, ROAD, np.array([4.0]))[2] == 0
    ends = walks([(50, -20), (50, 0)])
    assert pcx.split_crossings(ends, attrs(1), (FOOT,), CROSS, ROAD, np.array([4.0]))[2] == 0
    two = walks([(50, -20), (50, 20)], [(54, -5), (54, 5)])
    a = attrs(2)
    a["type"][1] = CROSS
    assert pcx.split_crossings(two, a, (FOOT,), CROSS, ROAD, np.array([4.0]))[2] == 0


def test_two_walkways_meeting_on_the_road_from_both_sides_cross_it():
    two = walks([(50, -20), (50, 0)], [(50, 0), (50, 20)])
    g, a, n = pcx.split_crossings(two, attrs(2), (FOOT,), CROSS, ROAD, np.array([4.0]))
    assert n == 2
    assert sorted(a["type"].tolist()) == [FOOT, FOOT, CROSS, CROSS]
