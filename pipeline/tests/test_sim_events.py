"""city_events.json: the marathon's Praha 1 streets and the demonstration square matched by name."""

import json

import numpy as np
import shapely

from prague_pipeline.pack.sim_events import build_json

EVENTS = [
    {
        "id": "event-prague-marathon",
        "name": {"cs": "Maraton", "en": "Marathon"},
        "location": {"lat": 50.0875, "lon": 14.42139},
        "venues": [{"name": "Praha 1 route: Pařížská, Staroměstské nám., Celetná"}],
    },
    {
        "id": "event-demonstrations-central-prague",
        "name": {"cs": "Demonstrace", "en": "Demonstration"},
        "location": {"lat": 50.0823, "lon": 14.42614},
        "effects": {"duration_h": {"value": 3, "estimate": True}},
    },
    {"id": "something-else", "location": {"lat": 50, "lon": 14}},
]


def test_streets_matched_by_name_and_merged():
    names = ["Pařížská", "Pařížská", "Staroměstské náměstí", "Václavské náměstí", "Jiná"]
    geoms = np.empty(5, dtype=object)
    geoms[:] = [
        shapely.linestrings([[0, 0], [10, 0]]),
        shapely.linestrings([[10, 0], [20, 0]]),
        shapely.linestrings([[0, 30], [10, 30]]),
        shapely.linestrings([[0, 60], [10, 60]]),
        shapely.linestrings([[0, 90], [10, 90]]),
    ]
    data, counts = build_json(EVENTS, names, geoms)
    doc = json.loads(data)
    assert doc["version"] == 1
    by = {e["kind"]: e for e in doc["events"]}
    assert set(by) == {"marathon", "demonstration"}
    m = by["marathon"]
    # the two Pařížská pieces merge into one line; "nám." matches "náměstí"
    assert len(m["lines"]) == 2
    assert [0.0, 0.0, 20.0, 0.0] in m["lines"]
    assert counts["marathon"]["missing"] == ["Celetná"]
    assert abs(m["x"]) < 20 and abs(m["z"]) < 20  # Old Town Square: by the scene origin
    d = by["demonstration"]
    assert d["hours"] == 3.0
    assert d["lines"] == [[0.0, 60.0, 10.0, 60.0]]
