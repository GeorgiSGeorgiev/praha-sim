"""Unfinished tower tops are found (landmarks/audit.py): user 2026-12-23, "your check didn't catch that"."""

from prague_pipeline.landmarks.audit import _tops


def _lm(**part):
    return {"id": "c", "parts": [{"type": "tower", "name": "t", "bodyTop": 20, "roofTop": 40, **part}]}


def test_windows_above_the_walls():
    assert _tops(_lm(tiers=[{"from": 10, "to": 20}])) == []
    assert _tops(_lm(tiers=[{"from": 22, "to": 26}])) == [["c", "t", "tier above the walls", 6]]
    stages = [[4, 6, 20, 24], [8, 5, 24, 30]]
    assert _tops(_lm(stages=stages, tiers=[{"from": 25, "to": 30}])) == []


def test_gaps_and_sunken_roofs():
    assert _tops(_lm(stages=[[4, 6, 20, 24], [8, 5, 26, 30]])) == [["c", "t", "gap between stages", 2]]
    assert _tops(_lm(roofTop=17))[0][2] == "roof inside the walls"
