"""logistics.json (14_pack, simulation globals): the curated M5 logistics facts the worker needs.

From `delivery_profiles.yaml` (hourly shares and the vehicle mix), `logistics_sites.yaml` and its
parts (depots, distribution centres, police stations, tow pounds) and `enforcement.yaml` (the game's
per-trip probabilities); since M6 also `emergency_stations.yaml` (fire stations, ambulance bases,
emergency departments) and the numbers of `emergency_rules.yaml`. Positions go to the scene frame.
Every value keeps its `estimate` flag so the UI can mark it. Format: docs/schemas.md.
"""

from __future__ import annotations

import json

from ..era.build import load_curated
from .frame import wgs84_to_scene

VERSION = 1


def _site(r: dict) -> dict | None:
    loc = r.get("location")
    if not isinstance(loc, dict) or "lat" not in loc or "lon" not in loc:
        return None
    x, z = wgs84_to_scene(float(loc["lon"]), float(loc["lat"]))
    name = r.get("name") or {}
    return {
        "id": r["id"],
        "type": r.get("type"),
        "x": round(x, 1),
        "z": round(z, 1),
        "name": name.get("cs") if isinstance(name, dict) else str(name),
    }


def _season(r: dict) -> list[str] | None:
    """A yearly season as ["MM-DD", "MM-DD"] (may wrap over the new year), or None."""
    se = r.get("season")
    if isinstance(se, dict) and isinstance(se.get("from"), str) and isinstance(se.get("to"), str):
        return [se["from"], se["to"]]
    return None


EMERGENCY_TYPES = ("fire_station", "volunteer_fire", "ambulance_base", "hospital_er")


def _metro(protection: list[dict]) -> list[dict]:
    """Metro stations of flood_protection.yaml: where they are and whether they close before a flood."""
    out = []
    for r in protection:
        if r.get("type") != "metro_gate":
            continue
        s = _site(r)
        if s:
            s["closes"] = bool(r.get("closes_before_flood"))
            out.append(s)
    return out


def _emergency(stations: list[dict], rules: list[dict], protection: list[dict] | None = None) -> dict:
    """Stations the worker dispatches from, the rules' numbers (each keeps its estimate flag) and,
    since M6 Part 5, the metro stations the flood closes (flood_protection.yaml)."""
    placed = []
    for r in stations:
        if r.get("type") not in EMERGENCY_TYPES:
            continue
        s = _site(r)
        if not s:
            continue
        if r.get("station_no") is not None:
            s["no"] = r["station_no"]
        if r.get("trauma_centre"):
            s["trauma"] = True
        placed.append(s)
    return {
        "stations": placed,
        "rules": {
            r["id"]: {"rule": r.get("rule", {}), "estimate": bool(r.get("estimate"))}
            for r in rules
            if r.get("type") == "rule"
        },
        "metro": _metro(protection or []),
    }


def build_json(
    profiles: list[dict],
    sites: list[dict],
    enforcement: list[dict],
    stations: list[dict] | None = None,
    rules: list[dict] | None = None,
    protection: list[dict] | None = None,
) -> tuple[bytes, dict]:
    """Pure: the file's bytes and counts from the curated records."""
    hourly, mix = {}, None
    for r in profiles:
        if r.get("type") == "vehicle_mix":
            mix = {"values": r.get("values", {}), "estimate": bool(r.get("estimate"))}
        elif isinstance(r.get("hourly_share"), list) or _season(r):
            share = r.get("hourly_share")
            hourly[r["id"]] = {
                # null: event-driven (winter maintenance runs with the weather)
                "share": [round(float(v), 4) for v in share] if isinstance(share, list) else None,
                "days": r.get("days", []),
                **({"season": _season(r)} if _season(r) else {}),
                "estimate": bool(r.get("estimate")),
            }
    placed = [s for s in (_site(r) for r in sites) if s and s["type"] != "note"]
    rates = {
        r["id"]: {"value": r.get("value"), "unit": r.get("unit"), "estimate": bool(r.get("estimate"))}
        for r in enforcement
        if "value" in r
    }
    model = next((r for r in enforcement if r.get("type") == "enforcement_model"), None)
    probs = {"values": model.get("values", {}), "estimate": bool(model.get("estimate"))} if model else None
    doc = {
        "version": VERSION,
        "profiles": hourly,
        "mix": mix,
        "sites": placed,
        "rates": rates,
        "probabilities": probs,
        "emergency": _emergency(stations or [], rules or [], protection),
    }
    # (YAML dates become strings)
    data = json.dumps(doc, ensure_ascii=False, separators=(",", ":"), default=str).encode("utf-8")
    types: dict[str, int] = {}
    for s in placed:
        types[s["type"]] = types.get(s["type"], 0) + 1
    em = doc["emergency"]["stations"]
    return data, {
        "profiles": len(hourly),
        "sites": types,
        "rates": len(rates),
        "emergency": len(em),
        "bytes": len(data),
    }


def build() -> tuple[bytes, dict]:
    return build_json(
        load_curated("delivery_profiles"),
        load_curated("logistics_sites"),
        load_curated("enforcement"),
        load_curated("emergency_stations"),
        load_curated("emergency_rules"),
        load_curated("flood_protection"),
    )
