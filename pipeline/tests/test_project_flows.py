"""What construction projects change: new residents and jobs (demand/projects.py), and planned tram lines put
together from today's lines and a new track (pack/new_trams.py)."""

from __future__ import annotations

import numpy as np
import pytest

from prague_pipeline.demand import projects
from prague_pipeline.era.build import load_curated
from prague_pipeline.pack import new_trams as nt
from prague_pipeline.pack import sim_heights as sh


def _shape(pts) -> tuple:
    xz = np.array(pts, dtype=float) * 100
    return xz.astype(np.int32), np.full(len(xz), sh.DRAPE, np.uint16), np.zeros(len(xz), np.uint8)


def _today() -> nt.Today:
    # line 1 runs east along z = 0 (A, B, C); line 2 north along x = 500 (D, B2, E), B2 is also named B
    names = ["A", "B", "C", "D", "B", "E"]
    shapes = [_shape([(0, 0), (1000, 0)]), _shape([(500, 500), (500, -500)])]
    patterns = [
        (0, np.array([0, 1, 2]), np.array([0, 45_000, 100_000])),
        (1, np.array([3, 4, 5]), np.array([0, 55_000, 100_000])),
    ]
    profiles = [(0, np.array([0, 60, 140]), np.array([0, 80, 140]))]
    return nt.Today(names, shapes, patterns, profiles, lambda s: True)


def test_a_line_turns_from_one_track_to_another() -> None:
    way, curves = _today().ways(["A", "B", "E"])
    assert len(curves) == 1
    assert way.stops[0][0] == 0 and way.stops[-1][0] == 5
    assert way.stops[1][0] in (1, 4)  # B is called at once, on either platform
    assert len(way.stops) == 3
    turns = np.degrees(np.abs(np.diff(np.arctan2(*np.diff(way.xz, axis=0).T))))
    assert turns.max() < 35
    assert np.hypot(*np.diff(way.xz, axis=0).T).min() > 0.01


def test_a_new_track_joins_today_and_is_lengthened_to_reach_it() -> None:
    t = nt.track([np.array([[700.0, -200.0], [700.0, -25.0]])], [(6, np.array([702.0, -100.0]))])
    way, curves = nt.way_of([{"track": "n"}, ["B", "C"]], {"n": t}, _today())
    assert [i for i, _ in way.stops] == [6, 2]
    assert len(curves) == 1
    arr, dep = nt.profile(way)
    assert (np.diff(arr) > 0).all() and dep[-1] == arr[-1]


def test_tracks_that_do_not_meet_are_an_error() -> None:
    t = nt.track([np.array([[700.0, -900.0], [700.0, -700.0]])], [(6, np.array([700.0, -800.0]))])
    with pytest.raises(ValueError, match="do not meet"):
        nt.way_of([{"track": "n"}, ["B", "C"]], {"n": t}, _today())


def test_trips_start_at_the_published_intervals() -> None:
    s = nt.starts(
        [{"days": 1, "from": 6, "to": 7, "every": 10}, {"days": 6, "from": 6, "to": 7, "every": 20}], 0
    )
    assert len(s) == 6
    assert s[6 * 3600] == 7 and s[6 * 3600 + 600] == 1


def test_new_houses_bring_their_people() -> None:
    recs = {r["id"]: r for r in load_curated("constructions")}
    people = projects.new_people(recs["con-so-ho-2"])  # 197 flats
    assert sum(p[1] for p in people) == pytest.approx(197 * projects.PERSONS_PER_FLAT)
    offices = projects.new_people(recs["con-smichov-city"])
    assert sum(p[2] for p in offices) > 1000
    for r in recs.values():
        assert all(b["use"] in projects.USE_CLASS for b in r.get("buildings") or [])
