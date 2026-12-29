"""Limits that were written for the pilot of 22.7 km², carried over to the area as it is now: faults that lie
all over the city (a bump, a sharp wall corner) and file sizes may grow with the ground, never by the km²."""

from __future__ import annotations

import json

from prague_pipeline.areas import DATA_BUILD

PILOT_KM2 = 22.7


def scaled(limit: float, area: str = "pilot") -> float:
    path = DATA_BUILD / area / "01_boundaries" / "report.json"
    km2 = json.loads(path.read_text(encoding="utf-8"))["counts"]["area_km2"] if path.exists() else PILOT_KM2
    return limit * max(1.0, km2 / PILOT_KM2)
