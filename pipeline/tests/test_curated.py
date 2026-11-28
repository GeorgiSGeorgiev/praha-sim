import datetime as dt

from prague_pipeline.curated import validate_dir, validate_records

GOOD = {
    "id": "example",
    "name": {"cs": "Příklad", "en": "Example"},
    "location": {"lat": 50.0875, "lon": 14.4212},
    "sources": [{"url": "https://example.org", "title": "x", "accessed": dt.date(2026, 11, 28)}],
    "verified": dt.date(2026, 11, 28),
}


def test_valid_record_passes():
    assert validate_records([GOOD], "t.yaml") == []


def test_missing_sources_and_duplicates_are_reported():
    bad = dict(GOOD, sources=[])
    problems = validate_records([GOOD, bad], "t.yaml")
    assert any("missing 'sources'" in p for p in problems)
    assert any("duplicate id" in p for p in problems)


def test_location_outside_prague_is_reported():
    far = dict(GOOD, id="far", location={"lat": 48.2, "lon": 16.37})  # Vienna
    assert any("outside" in p for p in validate_records([far], "t.yaml"))


def test_repository_curated_data_is_valid():
    assert validate_dir() == []
