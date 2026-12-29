"""Prague Zoo: the curated table is complete, and the outline tools close every yard."""

from __future__ import annotations

import datetime as dt

import numpy as np
import pytest
import shapely
from shapely.geometry import LineString, Polygon, box

from prague_pipeline.era.build import load_curated
from prague_pipeline.zoo.enclosures import _merge_short, sides
from prague_pipeline.zoo.faces import faces
from prague_pipeline.zoo.osm_zoo import Thing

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
