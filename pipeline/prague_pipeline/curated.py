"""Validation of hand-curated YAML facts (schema rules from .claude/skills/curate-facts/SKILL.md)."""

from __future__ import annotations

import datetime as dt
from pathlib import Path

import yaml

from .areas import AREAS, DATA_CURATED
from .content.logistics_schema import OUTSIDE_CITY_OK
from .curated_types import CHECKS

REQUIRED = ("id", "name", "sources", "verified")


def validate_records(records: list[dict], source: str, outside_ok: bool = False) -> list[str]:
    """Return a list of human-readable problems (empty = valid). `outside_ok`: locations may lie outside
    the city (logistics sites by the motorways)."""
    problems: list[str] = []
    seen: set[str] = set()
    min_lon, min_lat, max_lon, max_lat = AREAS["city"].bbox
    for i, rec in enumerate(records):
        where = f"{source}[{i}]"
        if not isinstance(rec, dict):
            problems.append(f"{where}: record is not a mapping")
            continue
        rid = rec.get("id", f"#{i}")
        for key in REQUIRED:
            if key not in rec or rec[key] in (None, "", []):
                problems.append(f"{where} ({rid}): missing '{key}'")
        if rid in seen:
            problems.append(f"{where}: duplicate id '{rid}'")
        seen.add(rid)
        for s in rec.get("sources") or []:
            if not isinstance(s, dict) or not str(s.get("url", "")).startswith("http"):
                problems.append(f"{where} ({rid}): source without http(s) url")
        verified = rec.get("verified")
        if verified is not None and not isinstance(verified, dt.date):
            problems.append(f"{where} ({rid}): 'verified' must be an ISO date (YYYY-MM-DD)")
        loc = rec.get("location")
        if (
            not outside_ok
            and isinstance(loc, dict)
            and loc.get("lat") is not None
            and loc.get("lon") is not None
        ):
            if not (min_lat <= float(loc["lat"]) <= max_lat and min_lon <= float(loc["lon"]) <= max_lon):
                problems.append(f"{where} ({rid}): location outside the Prague bounding box")
    return problems


def validate_dir(directory: Path = DATA_CURATED) -> list[str]:
    problems: list[str] = []
    for path in sorted(directory.glob("*.yaml")):
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or []
        if not isinstance(data, list):
            problems.append(f"{path.name}: top level must be a list of records")
            continue
        base = path.name.split(".")[0] + ".yaml"
        problems.extend(validate_records(data, path.name, outside_ok=base in OUTSIDE_CITY_OK))
        # research batches may write parts such as era_params.R1.yaml; they are checked as era_params.yaml
        check = CHECKS.get(path.name.split(".")[0] + ".yaml")
        if check:
            for i, rec in enumerate(data):
                if isinstance(rec, dict):
                    problems.extend(f"{path.name}[{i}] ({rec.get('id', f'#{i}')}): {p}" for p in check(rec))
    return problems
