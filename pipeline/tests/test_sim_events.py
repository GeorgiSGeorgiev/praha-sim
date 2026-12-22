"""city_events.json: the marathon's Praha 1 streets and the demonstration square matched by name."""

import json

import numpy as np
import shapely

from prague_pipeline.pack import course as cs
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
    assert doc["version"] == 2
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


def _ways():
    # a square of four streets, a footbridge across its middle, and stairs that would be shorter
    lines = [
        [[0, 0], [100, 0], [200, 0]],
        [[200, 0], [200, 100], [200, 200]],
        [[200, 200], [0, 200]],
        [[0, 200], [0, 100], [0, 0]],
        [[0, 100], [200, 100]],
        [[0, 0], [200, 200]],
    ]
    return cs.Ways(
        [np.array(p, float) for p in lines],
        ["a", "b", "c", "d", "bridge", "stairs"],
        ["residential", "residential", "residential", "residential", "pedestrian", "steps"],
        [False, False, False, False, True, False],
        [False] * 6,
        [8.0] * 6,
    )


def test_course_is_one_line_through_the_streets_in_order():
    w = _ways()
    route, missing = cs.find(w, ["b", "nowhere", "bridge"], {"a", "b", "bridge"}, (0, 0))
    assert missing == ["nowhere"]
    xz, level, half = cs.points(w, cs.without_spurs(route))
    step = np.hypot(*np.diff(xz, axis=0).T)
    assert step.max() < cs.STEP_M + 0.5  # no gap anywhere
    assert np.hypot(*xz[0]) < 9 and np.hypot(*xz[-1]) < 20  # starts and ends at the start
    assert (level == cs.BRIDGE).any()
    assert ((half >= cs.HALF_M[0]) & (half <= cs.HALF_M[1])).all()


def test_streets_of_another_level_are_their_own_lines():
    geoms = np.empty(2, dtype=object)
    geoms[:] = [shapely.linestrings([[0, 0], [10, 0]]), shapely.linestrings([[10, 0], [20, 0]])]
    data, counts = build_json(EVENTS[:1], ["Pařížská", "Pařížská"], geoms, np.array([0, 1]), _ways(), None)
    m = json.loads(data)["events"][0]
    assert sorted(m["levels"]) == [0, 1] and len(m["lines"]) == 2
    assert len(m["course"]) == 4 * counts["marathon"]["points"]


def test_course_keeps_clear_of_houses_and_of_itself():
    w = _ways()
    # a house in the corner where the smoothed line would cut across
    house = shapely.box(3, 3, 40, 97)
    houses = cs.Houses([house, shapely.box(3, 104, 60, 120)])
    w.houses(houses)
    route, _ = cs.find(w, ["b"], {"a", "b"}, (0, 0))
    xz, level, half = cs.points(w, cs.without_spurs(route), houses)
    line = shapely.linestrings(xz)
    assert not line.intersects(house)
    d = houses.distance(shapely.points(xz))
    assert (half <= d + 1e-6).all()
    cross = np.array([[0, 0], [300, 0], [300, 200], [150, 200], [150, -200], [400, -200]], float)
    pts = np.concatenate([np.linspace(a, b, 30)[:-1] for a, b in zip(cross[:-1], cross[1:], strict=True)])
    assert len(cs.crossings(pts, np.zeros(len(pts), int))) >= 1
