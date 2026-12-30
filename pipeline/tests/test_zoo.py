"""Prague Zoo: the curated table is complete, and the outline tools close every yard."""

from __future__ import annotations

import datetime as dt
import json

import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, Polygon, box

from prague_pipeline.era.build import load_curated
from prague_pipeline.zoo.build import check_nav
from prague_pipeline.zoo.enclosures import Enclosure, _merge_short, sides
from prague_pipeline.zoo.faces import faces
from prague_pipeline.zoo.furnish import furnish
from prague_pipeline.zoo.nav import ways_for
from prague_pipeline.zoo.osm_zoo import Thing
from prague_pipeline.zoo.zone import THICK_M, closed, thick, zone

BARRIERS = {
    "rail", "wood", "logfence", "ropefence", "mesh", "wall", "glass", "ditch", "water", "rocks", "net",
    "bars", "steel", "electric", "hoarding",
}  # fmt: skip


def test_every_enclosure_has_known_animals_barriers_and_a_source():
    species = {s["id"]: s for s in load_curated("zoo_species")}
    rows = load_curated("zoo_enclosures")
    assert len(rows) >= 110
    assert len({r["id"] for r in rows}) == len(rows)
    for r in rows:
        assert r["name"]["cs"] and r["name"]["en"], r["id"]
        assert r["part"] in {"upper", "lower", "rock"}, r["id"]
        assert r["confidence"] in {"high", "medium", "low"}, r["id"]
        assert isinstance(r["verified"], dt.date) and r["sources"], r["id"]
        for side in ("front", "back"):
            assert r[side], r["id"]
            for b in r[side]:
                assert b["type"] in BARRIERS and 0.3 <= b["height_m"] <= 15, (r["id"], b)
        for a in r["animals"]:
            assert a["species"] in species, (r["id"], a["species"])
            assert len(a["count"]) == 3 and sum(a["count"]) > 0, r["id"]
        if r["animals"] and not r.get("count_known"):
            assert "count" in r["estimate"], f"{r['id']}: a guessed group size must say so"


def test_every_named_species_is_real_and_sized():
    for s in load_curated("zoo_species"):
        assert s["latin"][0].isupper() and " " in s["latin"], s["id"]
        assert 0.05 < s["length_m"] < 7 and 0.05 < s["height_m"] < 6, s["id"]


def test_talks_and_pavilions_point_at_things_that_exist():
    ids = {r["id"] for r in load_curated("zoo_enclosures")}
    species = {s["id"] for s in load_curated("zoo_species")}
    feeding = next(r for r in load_curated("zoo_visit") if r["id"] == "zoo-feeding")
    assert {t["enclosure"] for t in feeding["talks"]} <= ids
    for p in load_curated("zoo_pavilions"):
        assert set(p["species"]) <= species, p["id"]


def test_fences_that_nearly_meet_close_a_yard():
    fence = Thing("w1", LineString([(0, 0), (20, 0), (20, 10), (0, 10), (0, 1.5)]), {"barrier": "fence"})
    found = faces({"w1": fence})
    assert len(found) == 1 and found[0].area == pytest.approx(200, rel=0.02)


def test_sides_cover_the_whole_outline_without_a_gap():
    ring = box(0, 0, 30, 20)
    path = LineString([(-10, -4), (40, -4)])
    house = box(28, 5, 40, 15)
    got = sides(ring, path, house, Polygon(), island=False, walk=False)
    kinds = {k for k, _ in got}
    assert kinds == {"front", "back", "house"}
    for (_, a), (_, b) in zip(got, [*got[1:], got[0]], strict=True):
        assert np.allclose(a[-1], b[0])
    total = sum(np.hypot(*np.diff(p, axis=0).T).sum() for _, p in got)
    assert total == pytest.approx(ring.length, rel=1e-6)


def test_a_path_behind_the_yard_makes_no_visitors_side():
    ring = box(0, 0, 4, 20)  # narrow: the path to the west is within reach of the east fence
    path = LineString([(-1.5, -5), (-1.5, 25)])
    got = sides(ring, path, Polygon(), Polygon(), island=False, walk=False)
    east = [k for k, p in got if shapely.LineString(p).distance(shapely.Point(4, 10)) < 0.01]
    assert east == ["back"]


def test_short_runs_join_their_longer_neighbour():
    kinds = ["back"] * 5 + ["front"] + ["back"] * 5
    assert _merge_short(kinds, np.full(11, 1.5)) == ["back"] * 11


def yard(front, back, animals=(), water=None, **has) -> Enclosure:
    ring = box(0, 0, 40, 30)
    path = LineString([(-10, -4), (50, -4)])
    rec = {
        "id": "test", "part": "upper", "ground": "grass", "front": front, "back": back, "has": has,
        "animals": [{"species": s, "form": f, "length": n, "count": [1, 2, 0]} for s, f, n in animals],
    }  # fmt: skip
    e = Enclosure(rec, ring, ring, Polygon())
    e.sides = sides(ring, path, Polygon(), Polygon(), island=False, walk=False)
    return e


FENCE = [{"type": "mesh", "height_m": 2.0}]


@pytest.mark.parametrize(
    "front",
    [
        FENCE,
        [{"type": "rail", "height_m": 1.1}, {"type": "ditch", "height_m": 2.0}],
        [{"type": "ropefence", "height_m": 1.1}, *FENCE, {"type": "electric", "height_m": 1.0}],
        [{"type": "water", "height_m": 1.2}],
        [{"type": "wall", "height_m": 1.0}, {"type": "glass", "height_m": 2.5}],
    ],
)  # fmt: skip
def test_the_ring_round_the_animals_is_closed(front):
    e = yard(front, FENCE)
    z = zone(e, Polygon())
    assert closed(e, z) < 0.1
    assert z.land.within(e.ring.buffer(0.01)) and z.land.area > 0.6 * e.ring.area
    for hole, _, _ in z.holes:
        assert z.land.intersection(hole).area < 0.01


def test_a_missing_fence_is_noticed():
    e = yard(FENCE, FENCE)
    z = zone(e, Polygon())
    z.lines = [line for line in z.lines if line[2] != "back"]
    assert closed(e, z) > 50


def test_animals_have_places_and_never_cross_a_barrier():
    ditch = [{"type": "rail", "height_m": 1.1}, {"type": "ditch", "height_m": 2.0}]
    e = yard(ditch, FENCE, [("lev", "lion", 1.9), ("slon", "elephant", 4.0)], rocks=4, gates=1)
    z = zone(e, Polygon())
    f = furnish(e, z, np.zeros((0, 2)), Polygon(), Polygon())
    for a in e.rec["animals"]:
        nav = ways_for(e, z, f, np.zeros((0, 2)), Polygon(), Polygon(), a)
        assert len(nav.nodes) > 4 and nav.ways
        assert check_nav(e, z, a, nav) == []
        # a place moved out of the yard is found
        nav.nodes[0] = (-30.0, -30.0, 0, 0.0)
        assert check_nav(e, z, a, nav)


def test_furniture_is_the_same_every_time_and_inside():
    def make():
        e = yard(FENCE, FENCE, [("a", "monkey", 0.5)], rocks=5, climb=2, feed=1, pool=1, gates=1)
        return e, furnish(e, zone(e, Polygon()), np.zeros((0, 2)), Polygon(), Polygon())

    (e, a), (_, b) = make(), make()
    assert a.props == b.props and len(a.props) >= 5
    assert all(e.ring.contains(shapely.Point(x, y)) for _, x, y, _, _ in a.props)
    assert a.gates


@pytest.mark.data
def test_the_built_zoo_has_no_problems():
    from prague_pipeline.context import Context

    doc = json.loads(
        (Context.for_area("pilot").paths.build("15_content") / "out" / "zoo.json").read_text("utf-8")
    )
    assert doc["version"] == 1 and len(doc["enclosures"]) >= 110
    for e in doc["enclosures"]:
        ring = Polygon(np.reshape(e["ring"], (-1, 2)))
        stones = shapely.union_all(
            [
                LineString(np.reshape(q, (-1, 2))).buffer(thick(t, bool(e["has"].get("basalt"))) - 0.05)
                for t, _, _, q in e["lines"]
                if t in THICK_M
            ]
        )
        for a in e["animals"]:
            at = np.reshape(a["p"], (-1, 4))
            assert sum(a["n"]) > 0 and len(at) > 1, (e["id"], a["s"])
            assert shapely.distance(shapely.points(at[:, :2]), ring).max() < 2.5, (e["id"], a["s"])
            assert a["s"] in doc["species"]
            on_land = at[at[:, 2] == 0][:, :2]
            assert not shapely.contains(stones, shapely.points(on_land)).any(), (e["id"], a["s"])
        if not e["has"].get("walk"):
            assert e["look"] or e["has"].get("closed") or not e["animals"], e["id"]


def test_a_yard_off_the_path_still_has_a_side_for_visitors():
    """Fennecs, bat-eared foxes: nobody stands before the wall at the back."""
    import shapely

    from prague_pipeline.zoo.enclosures import FAR_FRONT_M, sides

    yard = shapely.box(0, 0, 10, 10)
    path = shapely.LineString([(-9, -20), (-9, 30)])
    none = shapely.Polygon()
    seen = [{k for k, _ in sides(yard, path, none, none, False, False, v)} for v in (4.0, *FAR_FRONT_M)]
    assert "front" not in seen[0]
    assert "front" in seen[2]


def test_nobody_looks_in_from_inside_a_boulder():
    from prague_pipeline.zoo.visit import room_to_stand

    rocks = ["rocks", 1.5, "front", [0, 0, 10, 0]]
    fence = ["mesh", 2.0, "front", [0, 5, 10, 5]]
    rows = [
        {"id": "a", "lines": [rocks], "look": [[5, 0.75, 0, 0, 1], [5, 2.0, 0, 0, 1]]},
        {"id": "b", "lines": [fence], "look": [[5, 1.0, 0, 0, 1]]},
        {"id": "c", "lines": [], "look": [[5, 5.75, 0, 0, 1]]},
    ]
    assert room_to_stand(rows) == ["b"]
    assert [len(r["look"]) for r in rows] == [1, 0, 1]


@pytest.mark.parametrize(("has", "free"), [({}, 1.15), ({"basalt": True}, 0.45)])
def test_animals_keep_out_of_a_rock_wall(has, free):
    e = yard([{"type": "rocks", "height_m": 2.0}], [{"type": "rocks", "height_m": 2.0}], **has)
    z = zone(e, Polygon())
    assert abs(z.land.distance(e.ring.exterior) - free) < 0.02
    assert closed(e, z) == 0
