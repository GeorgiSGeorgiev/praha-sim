"""Schema checks for the M3 content files (rules: .claude/skills/curate-facts/SKILL.md).

Each check returns a list of problems for one record (empty = valid); `curated.validate_dir` runs
them through `curated_types.CHECKS`. Content files hold places shown in the game: every record has a
location with an `osm` or `wikidata` id (or `confidence: low` with a `note` saying why), a short
summary in both languages and its type-specific fields.
"""

from __future__ import annotations

import re
from collections.abc import Callable

from .construction import check_age_group, check_construction, check_first_names, check_mood_factor

OSM_REF = re.compile(r"^(node|way|relation)/\d+$")
QID = re.compile(r"^Q\d+$")
SUMMARY_MAX = 300
CONFIDENCE = ("high", "medium", "low")
CURIOSITY_KINDS = (
    "art",
    "history",
    "oddity",
    "bunker",
    "technology",
    "nature",
    "memorial",
    "sculpture",
    "transport",
    "religion",
    "grave",
)
# `places.yaml` types: services, utilities, government, sports, cemeteries and tourism
PLACE_TYPES = ("service", "utility", "government", "sports", "pool", "cemetery", "tourism", "coach_parking")
SOURCE_TYPES = ("ares", "official", "other")


def _bilingual(v: object, key: str, out: list[str], limit: int | None = SUMMARY_MAX) -> None:
    if not isinstance(v, dict) or not all(isinstance(v.get(k), str) and v[k].strip() for k in ("en", "cs")):
        out.append(f"'{key}' needs non-empty 'en' and 'cs' text")
        return
    if limit:
        for k in ("en", "cs"):
            if len(v[k]) > limit:
                out.append(f"'{key}.{k}' is {len(v[k])} characters (max {limit})")


def _number(v: object, key: str, out: list[str]) -> None:
    """A sourced number: {value, source: index} or {value, estimate: true} (or null)."""
    if v is None:
        return
    if not isinstance(v, dict) or not isinstance(v.get("value"), int | float):
        out.append(f"'{key}' must be {{value, source}} or {{value, estimate: true}}")
        return
    if "source" not in v and v.get("estimate") is not True and v.get("measured") is None:
        out.append(f"'{key}' needs 'source' (index), 'measured' or 'estimate: true'")


def check_place(rec: dict) -> list[str]:
    """Fields every located content record shares."""
    out: list[str] = []
    _bilingual(rec.get("name"), "name", out, limit=None)
    _bilingual(rec.get("summary"), "summary", out)
    loc = rec.get("location")
    if not isinstance(loc, dict) or loc.get("lat") is None or loc.get("lon") is None:
        out.append("'location' needs lat and lon")
        return out
    osm, wd = loc.get("osm"), loc.get("wikidata")
    if osm is not None and not (isinstance(osm, str) and OSM_REF.match(osm)):
        out.append(f"'location.osm' = {osm!r} is not node/…, way/… or relation/…")
    if wd is not None and not (isinstance(wd, str) and QID.match(wd)):
        out.append(f"'location.wikidata' = {wd!r} is not a Q-id")
    if not osm and not wd and not (rec.get("confidence") == "low" and rec.get("note")):
        out.append("no 'osm' or 'wikidata' id: set confidence: low and a 'note' saying why")
    if rec.get("confidence") not in CONFIDENCE:
        out.append("'confidence' must be high, medium or low")
    if not isinstance(rec.get("estimate"), bool):
        out.append("'estimate' must be true or false")
    img = rec.get("image")
    if img is not None and not (
        isinstance(img, dict)
        and str(img.get("commons", "")).startswith("File:")
        and img.get("author")
        and img.get("license")
    ):
        out.append("'image' must be null or {commons: File:…, author, license}")
    return out


def check_landmark(rec: dict) -> list[str]:
    out = check_place(rec)
    facts = rec.get("facts")
    if not isinstance(facts, list) or not 3 <= len(facts) <= 5:
        out.append("'facts' must list 3 to 5 items")
    else:
        for i, f in enumerate(facts):
            _bilingual(f, f"facts[{i}]", out)
    if rec.get("style") is not None:
        _bilingual(rec.get("style"), "style", out, limit=80)
    _number(rec.get("height_m"), "height_m", out)
    return out


def check_curiosity(rec: dict) -> list[str]:
    out = check_place(rec)
    _bilingual(rec.get("hint"), "hint", out, limit=160)
    if rec.get("kind") not in CURIOSITY_KINDS:
        out.append(f"'kind' must be one of {CURIOSITY_KINDS}")
    r = rec.get("reveal_radius_m", 150)
    if not isinstance(r, int | float) or not 20 <= r <= 500:
        out.append("'reveal_radius_m' must be 20–500 m")
    return out


def check_street_art(rec: dict) -> list[str]:
    out = check_place(rec)
    _bilingual(rec.get("hint"), "hint", out, limit=160)  # street art is discovered like curiosities
    if not rec.get("artist"):
        out.append("'artist' is required (use 'unknown' when not known)")
    y = rec.get("year")
    if y is not None and not (isinstance(y, int) and 1950 <= y <= 2030):
        out.append("'year' must be a year or null")
    for key in ("ephemeral", "legal_wall"):
        if not isinstance(rec.get(key), bool):
            out.append(f"'{key}' must be true or false")
    link = rec.get("link")
    if link is not None and not str(link).startswith("http"):
        out.append("'link' must be an http(s) url or null")
    return out


def check_places(rec: dict) -> list[str]:
    out = check_place(rec)
    if rec.get("type") not in PLACE_TYPES:
        out.append(f"'type' must be one of {PLACE_TYPES}")
    return out


def check_company(rec: dict) -> list[str]:
    out = check_place(rec)
    if not rec.get("company") or not rec.get("address"):
        out.append("'company' and 'address' are required")
    if rec.get("source_type") not in SOURCE_TYPES:
        out.append(f"'source_type' must be one of {SOURCE_TYPES}")
    ico = rec.get("ico")
    if ico is not None and not re.fullmatch(r"\d{8}", str(ico)):
        out.append("'ico' must be 8 digits")
    return out


def check_office_centre(rec: dict) -> list[str]:
    out = check_place(rec)
    if not rec.get("address"):
        out.append("'address' is required")
    tenants = rec.get("tenants")
    if not isinstance(tenants, list):
        out.append("'tenants' must be a list (may be empty)")
    return out


def check_district_econ(rec: dict) -> list[str]:
    """District economics: no location; every metric is a sourced number with unit and year."""
    out: list[str] = []
    _bilingual(rec.get("name"), "name", out, limit=None)
    _bilingual(rec.get("summary"), "summary", out)
    if not rec.get("district"):
        out.append("'district' is required (e.g. Praha 1)")
    n_src = len(rec.get("sources") or [])
    metrics = rec.get("metrics")
    if not isinstance(metrics, dict) or not metrics:
        out.append("'metrics' must be a non-empty mapping")
        return out
    for k, m in metrics.items():
        if not isinstance(m, dict) or not isinstance(m.get("value"), int | float):
            out.append(f"'metrics.{k}' needs a numeric 'value'")
            continue
        if not m.get("unit") or m.get("year") in (None, ""):
            out.append(f"'metrics.{k}' needs 'unit' and 'year'")
        if not isinstance(m.get("estimate"), bool):
            out.append(f"'metrics.{k}.estimate' must be true or false")
        s = m.get("source")
        if not (isinstance(s, int) and 0 <= s < n_src):
            out.append(f"'metrics.{k}.source' must index 'sources'")
    if rec.get("confidence") not in CONFIDENCE:
        out.append("'confidence' must be high, medium or low")
    return out


def check_radio(rec: dict) -> list[str]:
    """A radio station: a name, a genre in both languages, a https link to its own player, a weight."""
    out: list[str] = []
    if not (isinstance(rec.get("name"), str) and rec["name"].strip()):
        out.append("'name' is required")
    genre = rec.get("genre")
    if not (isinstance(genre, dict) and genre.get("en") and genre.get("cs")):
        out.append("'genre' needs en and cs")
    if not str(rec.get("player", "")).startswith("https://"):
        out.append("'player' must be a https link")
    if not (isinstance(rec.get("weight"), int | float) and rec["weight"] > 0):
        out.append("'weight' must be a positive number")
    return out


CONTENT_CHECKS: dict[str, Callable[[dict], list[str]]] = {
    "districts_econ.yaml": check_district_econ,
    "landmarks.yaml": check_landmark,
    "curiosities.yaml": check_curiosity,
    "street_art.yaml": check_street_art,
    "places.yaml": check_places,
    "companies.yaml": check_company,
    "office_centres.yaml": check_office_centre,
    "constructions.yaml": check_construction,
    "mood_factors.yaml": check_mood_factor,
    "age_groups.yaml": check_age_group,
    "first_names.yaml": check_first_names,
    "radio_stations.yaml": check_radio,
}
