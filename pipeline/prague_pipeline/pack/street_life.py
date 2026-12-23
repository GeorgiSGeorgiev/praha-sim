"""streetLife.json: buskers, late drinkers and people without a home (data/curated/street_people.yaml).

Places come only from published rules: buskers play where the city or the operator allows it, in the hours
and in turn by river bank; people without a home are spread evenly over the walkways at the city's mean
density, never by district; the late hours follow the bars'. The shares are estimates."""

from __future__ import annotations

import json

from ..era.build import load_curated
from .frame import wgs84_to_scene

VERSION = 1
PARITY = {"left": 1, "right": 0}  # sound performances: odd hours on the left bank and bridges, even right
MAX_GROUPS = 4


def _hour(v: str) -> int:
    return int(str(v).split(":")[0])


def buskers(recs: list[dict]) -> list[list]:
    """[x, z, from hour, to hour, parity (0 even, 1 odd, -1 any), groups] per allowed place."""
    out = []
    for r in recs:
        if r.get("kind") != "busking_place" or not isinstance(r.get("location"), dict):
            continue
        x, z = wgs84_to_scene(r["location"]["lon"], r["location"]["lat"])
        n = r.get("spots") or (r.get("music") or {}).get("max_groups_at_once") or 1
        out.append(
            [
                round(float(x), 1),
                round(float(z), 1),
                _hour(r["hours"]["open"]),
                _hour(r["hours"]["close"]),
                PARITY.get(r.get("bank"), -1),
                min(int(n), MAX_GROUPS),
            ]
        )
    return out


def build(walk_m: float, area_km2: float, recs: list[dict] | None = None) -> tuple[bytes, dict]:
    recs = load_curated("street_people") if recs is None else recs
    v = next((r["values"] for r in recs if r.get("id") == "street-sim-values"), {})
    area = next((r["location"] for r in recs if r.get("id") == "street-night-dlouha"), None)
    areas = []
    if area:
        x, z = wgs84_to_scene(area["lon"], area["lat"])
        areas.append([round(float(x), 1), round(float(z), 1), v.get("drunk_area_radius_m", 0)])
    b = buskers(recs)
    per_m = v.get("homeless_per_km2", 0) * area_km2 / walk_m if walk_m > 0 else 0.0
    doc = {
        "version": VERSION,
        "buskers": b,
        "audience": v.get("busker_audience", 0),
        "drunk": {
            "share": v.get("drunk_share", [0] * 24),
            "weekend": v.get("drunk_weekend_factor", 1),
            "areas": areas,
            "area": v.get("drunk_area_factor", 1),
        },
        "homeless": {"perM": round(per_m, 8), "winterNight": v.get("winter_night_factor", 1)},
    }
    data = json.dumps(doc, separators=(",", ":")).encode()
    return data, {"buskers": len(b), "homeless_expected": round(per_m * walk_m, 1), "bytes": len(data)}
