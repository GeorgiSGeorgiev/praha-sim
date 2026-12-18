"""logistics.json (pack/sim_logistics.py) from small curated records."""

from __future__ import annotations

import json

from prague_pipeline.pack import sim_logistics as sl
from prague_pipeline.pack.frame import wgs84_to_scene


def test_logistics_json_keeps_estimates_and_places_sites() -> None:
    profiles = [
        {
            "id": "p",
            "type": "delivery_profile",
            "hourly_share": [1 / 24] * 24,
            "days": ["mon"],
            "estimate": True,
        },
        {"id": "w", "type": "delivery_profile", "hourly_share": None, "estimate": False},
        {
            "id": "win",
            "type": "delivery_profile",
            "season": {"from": "11-01", "to": "03-31"},
            "days": ["mon"],
        },
        {"id": "m", "type": "vehicle_mix", "values": {"vans": 0.09}, "estimate": True},
    ]
    sites = [
        {
            "id": "s",
            "type": "police_station",
            "name": {"cs": "Služebna"},
            "location": {"lat": 50.0875, "lon": 14.4212},
        },
        {"id": "n", "type": "note"},
        {"id": "x", "type": "parcel_hub"},  # no location: left out
    ]
    enf = [
        {"id": "r", "type": "enforcement_rate", "value": 5, "unit": "per year", "estimate": False},
        {"id": "pt", "type": "enforcement_model", "values": {"speeding": 0.1}, "estimate": True},
    ]
    data, counts = sl.build_json(profiles, sites, enf)
    doc = json.loads(data)
    assert doc["version"] == sl.VERSION
    assert list(doc["profiles"]) == ["p", "win"] and doc["profiles"]["p"]["estimate"] is True
    assert doc["profiles"]["win"]["share"] is None and doc["profiles"]["win"]["season"] == ["11-01", "03-31"]
    assert doc["mix"] == {"values": {"vans": 0.09}, "estimate": True}
    (s,) = doc["sites"]
    x, z = wgs84_to_scene(14.4212, 50.0875)
    assert s["id"] == "s" and abs(s["x"] - x) < 0.1 and abs(s["z"] - z) < 0.1 and abs(s["x"]) < 5
    assert doc["rates"]["r"]["value"] == 5 and doc["probabilities"]["values"]["speeding"] == 0.1
    assert counts["sites"] == {"police_station": 1}


def test_emergency_stations_and_rules():
    stations = [
        {
            "id": "hs1",
            "type": "fire_station",
            "station_no": 1,
            "name": {"cs": "Stanice 1"},
            "location": {"lat": 50.0875, "lon": 14.4212},
        },
        {"id": "er", "type": "hospital_er", "trauma_centre": True, "location": {"lat": 50.08, "lon": 14.42}},
        {"id": "std", "type": "standard"},  # not a place
    ]
    rules = [
        {"id": "rule-x", "type": "rule", "rule": {"speed": {"value": 80, "estimate": True}}, "estimate": True}
    ]
    data, counts = sl.build_json([], [], [], stations, rules)
    doc = json.loads(data)
    em = doc["emergency"]
    assert [s["id"] for s in em["stations"]] == ["hs1", "er"]
    assert em["stations"][0]["no"] == 1 and em["stations"][1]["trauma"] is True
    assert em["rules"]["rule-x"]["rule"]["speed"]["value"] == 80 and em["rules"]["rule-x"]["estimate"] is True
    assert counts["emergency"] == 2
