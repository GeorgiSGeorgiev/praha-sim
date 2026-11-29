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


def test_district_prior_shares_must_sum_to_one():
    from prague_pipeline.curated_types import check_district_style_priors

    ok = {"ku": "727091", "era_shares": {"E03": 0.7, "E05": 0.3}, "wealth": "rich"}
    assert check_district_style_priors(ok) == []
    bad = {"ku": "72709", "era_shares": {"E03": 0.7, "E99": 0.1}, "wealth": "golden"}
    problems = check_district_style_priors(bad)
    assert any("6-digit" in p for p in problems)
    assert any("unknown eras" in p for p in problems)
    assert any("wealth" in p for p in problems)


def test_era_params_ranges_and_vocabulary():
    from prague_pipeline.curated_types import check_era_params

    ok = {
        "code": "E05",
        "years": [1860, 1914],
        "floors": [3, 6],
        "storey_h": [3.2, 3.8],
        "ground_h": [3.8, 4.8],
        "bay_w": [2.6, 3.4],
        "ornament": [2, 6],
        "window": {"w": [1.1, 1.3], "h": [1.9, 2.3], "shape": "rect"},
        "wall_material": "plaster",
        "roof": {"shapes": ["hipped", "mansard"], "material": "tile", "dormers": "few"},
        "ground_floor": ["shopfront", "portal"],
        "corner": ["oriel"],
        "details": ["cornice", "balcony_iron"],
        "variants": [{"key": "rich"}, {"key": "plain"}],
    }
    assert check_era_params(ok) == []
    window = {"w": [1, 1.2], "h": [2, 2.2], "shape": "x"}
    bad = dict(ok, storey_h=[3.8, 3.2], details=["gargoyle"], window=window)
    problems = check_era_params(bad)
    assert any("storey_h" in p for p in problems)
    assert any("details" in p for p in problems)
    assert any("shape" in p for p in problems)


def test_palette_and_override_colours_are_hex():
    from prague_pipeline.curated_types import check_era_palettes, check_notable_buildings

    pal = {"code": "E03", "part": "wall", "colors": ["#E9D9B5", "pink"], "variation": "wide"}
    assert any("invalid colours" in p for p in check_era_palettes(pal))
    nb = {"era": "E14", "location": {"osm": "way/1"}, "override": {"wall": "#fff", "sparkle": 1}}
    problems = check_notable_buildings(nb)
    assert any("override.wall" in p for p in problems)
    assert any("unknown keys" in p for p in problems)
