"""M3 content: schema checks, landmark/notable merge, coordinate check and content.json packing."""

import datetime as dt
import gzip
import json

import pytest
import shapely

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.content import coords as cc
from prague_pipeline.content.load import merged
from prague_pipeline.content.pack import content_json, record
from prague_pipeline.content.schema import check_curiosity, check_landmark, check_place

SRC = [{"url": "https://example.org", "title": "x", "accessed": dt.date(2026, 12, 1)}]
BASE = {
    "id": "dancing-house",
    "name": {"cs": "Tančící dům", "en": "Dancing House"},
    "location": {"lat": 50.07549, "lon": 14.41418, "osm": "way/1", "wikidata": "Q1"},
    "summary": {"en": "An office building.", "cs": "Kancelářská budova."},
    "sources": SRC,
    "verified": dt.date(2026, 12, 1),
    "confidence": "high",
    "estimate": False,
    "image": None,
}


def test_place_needs_an_id_or_an_honest_low_confidence():
    assert check_place(BASE) == []
    no_ids = dict(BASE, location={"lat": 50.07, "lon": 14.41})
    assert any("no 'osm'" in p for p in check_place(no_ids))
    assert check_place(dict(no_ids, confidence="low", note="only an address is known")) == []


def test_summary_length_and_both_languages_are_required():
    long = dict(BASE, summary={"en": "x" * 301, "cs": "y"})
    assert any("max 300" in p for p in check_place(long))
    assert any("'summary'" in p for p in check_place(dict(BASE, summary={"en": "only english"})))


def test_landmark_needs_three_to_five_facts_and_sourced_heights():
    facts = [{"en": f"Fact {i}.", "cs": f"Fakt {i}."} for i in range(3)]
    ok = dict(BASE, facts=facts, height_m={"value": 24, "source": 0})
    assert check_landmark(ok) == []
    assert any("3 to 5" in p for p in check_landmark(dict(ok, facts=facts[:2])))
    assert any("height_m" in p for p in check_landmark(dict(ok, height_m={"value": 24})))


def test_curiosity_kind_hint_and_radius():
    rec = dict(
        BASE, kind="bunker", hint={"en": "Prague 2, a park", "cs": "Praha 2, park"}, reveal_radius_m=120
    )
    assert check_curiosity(rec) == []
    assert check_curiosity(dict(rec, kind="ghost", reveal_radius_m=5)) != []


def test_landmark_facts_merge_over_the_notable_record():
    notable = dict(BASE, built=1996, architect="Vlado Milunić", sources=[{"url": "https://a.org"}])
    landmark = dict(BASE, summary=None, facts=[{"en": "f", "cs": "f"}], sources=[{"url": "https://b.org"}])
    out = merged([("notable_buildings", notable), ("landmarks", landmark), ("landmark_models", BASE)])
    assert len(out) == 1
    rtype, rec = out[0]
    assert rtype == "landmark"
    assert rec["summary"] == BASE["summary"]  # the notable summary fills the gap
    assert rec["architect"] == "Vlado Milunić" and rec["facts"]
    assert [s["url"] for s in rec["sources"]] == ["https://b.org", "https://a.org"]


def test_an_id_shared_by_two_content_files_is_refused():
    with pytest.raises(ValueError, match="used by both"):
        merged([("landmarks", BASE), ("curiosities", BASE)])


def _check(rec, shapes, wd=None):
    p = cc.record_point(rec)
    bbox = (p.x - 1e5, p.y - 1e5, p.x + 1e5, p.y + 1e5)
    return cc.check_records([("t", rec)], shapes, wd or {}, bbox)[0]


def test_coordinate_check_against_the_osm_shape_and_wikidata():
    p = cc.record_point(BASE)
    inside = shapely.box(p.x - 10, p.y - 10, p.x + 10, p.y + 10)
    c = _check(BASE, {"w1": inside})
    assert c.ok and c.osm_m == 0 and c.checked_by == ["osm"]
    far = shapely.box(p.x + 60, p.y, p.x + 80, p.y + 20)
    c = _check(BASE, {"w1": far})
    assert not c.ok and "60 m from OSM way/1" in c.problems[0]
    # a Wikidata point 300 m away means the osm and wikidata ids name different places
    lon, lat = cc.wgs84_to_5514().transform(p.x + 300, p.y, direction="INVERSE")
    c = _check(BASE, {"w1": inside}, {"Q1": (lon, lat)})
    assert not c.ok and "Wikidata Q1" in c.problems[0]
    assert not _check(BASE, {}).ok  # the OSM object is missing from the extract


def test_a_mural_without_ids_is_confirmed_only_on_a_building_wall():
    mural = dict(BASE, location={"lat": 50.07549, "lon": 14.41418}, confidence="low", note="catalogue point")
    p = cc.record_point(mural)
    bbox = (p.x - 1e5, p.y - 1e5, p.x + 1e5, p.y + 1e5)
    near = shapely.STRtree([shapely.box(p.x + 5, p.y - 5, p.x + 20, p.y + 5).boundary])
    c = cc.check_records([("street_art", mural)], {}, {}, bbox, near)[0]
    assert c.ok and c.checked_by == ["building"] and not c.unchecked
    far = shapely.STRtree([shapely.box(p.x + 40, p.y, p.x + 60, p.y + 20).boundary])
    c = cc.check_records([("street_art", mural)], {}, {}, bbox, far)[0]
    assert c.unchecked  # passes the schema, but is not shipped
    assert cc.summary([c])["street_art"]["unchecked"] == 1


def test_record_and_content_json():
    r = record(
        "landmark",
        dict(BASE, height_m={"value": 24, "estimate": True}),
        (1.23, -4.56),
        float("nan"),
        True,
        [7],
    )
    assert r["y"] is None and r["height"] == {"value": 24, "estimate": True} and r["verified"] == "2026-12-01"
    data = content_json([r], {}, "fixture")
    assert data["byBuilding"] == {"7": ["dancing-house"]}
    assert data["meta"]["counts"]["landmark"] == {"total": 1, "inArea": 1, "estimate": 0}


@pytest.mark.data
@pytest.mark.parametrize("area", ["pilot"])
def test_built_content_is_fully_coordinate_checked(area):
    p = DATA_BUILD / area / "15_content" / "out" / "content.json.gz"
    if not p.exists():
        pytest.skip("15_content not built")
    data = json.loads(gzip.decompress(p.read_bytes()))
    assert all(s["failed"] == 0 for s in data["meta"]["checks"].values())
    assert all(r["sources"] and r["verified"] for r in data["records"])
    ids = [r["id"] for r in data["records"]]
    assert len(ids) == len(set(ids))
