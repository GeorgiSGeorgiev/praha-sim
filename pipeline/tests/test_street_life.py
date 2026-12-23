"""streetLife.json (pack/street_life.py)."""

from __future__ import annotations

import json

import pytest

from prague_pipeline.era.build import load_curated
from prague_pipeline.pack import street_life as sl


def test_buskers_stand_only_at_allowed_places_in_their_hours():
    recs = load_curated("street_people")
    rows = sl.buskers(recs)
    assert len(rows) == sum(r["kind"] == "busking_place" for r in recs)
    for x, z, a, b, parity, n in rows:
        assert 8 <= a < b <= 22 and parity in (-1, 0, 1) and 1 <= n <= sl.MAX_GROUPS
        # nobody plays on Old Town Square (banned): its middle is the scene's origin
        assert (x * x + z * z) ** 0.5 > 150


def test_people_without_a_home_are_spread_at_the_city_mean():
    data, counts = sl.build(100_000.0, 10.0)
    doc = json.loads(data)
    assert counts["homeless_expected"] == pytest.approx(53, abs=0.1)
    assert doc["homeless"]["perM"] * 100_000 == pytest.approx(53, abs=0.5)
    # the file names no place for them, only a density
    assert set(doc["homeless"]) == {"perM", "winterNight"}
    assert len(doc["drunk"]["share"]) == 24 and max(doc["drunk"]["share"][5:20]) < 0.1
