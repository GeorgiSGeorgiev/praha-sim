"""content.json: curated places for the web (formats: docs/schemas.md `content.json.gz`)."""

from __future__ import annotations

import datetime as dt
import math

# per type: record fields copied as they are (yaml key -> json key), beyond the common ones
EXTRA = {
    "notable": {"built": "built", "architect": "architect"},
    "landmark": {"built": "built", "architect": "architect", "style": "style", "facts": "facts"},
    "curiosity": {"kind": "kind", "hint": "hint", "reveal_radius_m": "radius"},
    "street_art": {
        "artist": "artist",
        "year": "year",
        "ephemeral": "ephemeral",
        "legal_wall": "legalWall",
        "link": "link",
        "hint": "hint",
        "reveal_radius_m": "radius",
    },
    "place": {
        "type": "kind",
        "subtype": "subtype",
        "address": "address",
        "built": "built",
        "facts": "facts",
        "year": "year",
        "monthly_guests": "monthlyGuests",
        "monthly_nights": "monthlyNights",
    },
    "company": {
        "company": "company",
        "address": "address",
        "office_center": "officeCentre",
        "source_type": "sourceType",
    },
    "office_centre": {"address": "address", "tenants": "tenants", "built": "built"},
}


def _date(v) -> str | None:
    return v.isoformat() if isinstance(v, dt.date) else (str(v) if v else None)


def _height(v) -> dict | None:
    if not isinstance(v, dict) or not isinstance(v.get("value"), int | float):
        return None
    return {"value": v["value"], "estimate": bool(v.get("estimate"))}


def _clean(v):
    """YAML values to JSON: dates as ISO text, nested lists and mappings kept."""
    if isinstance(v, dt.date):
        return v.isoformat()
    if isinstance(v, dict):
        return {k: _clean(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_clean(x) for x in v]
    return v


def record(
    rtype: str, rec: dict, xz: tuple[float, float], y: float, in_area: bool, buildings: list[int]
) -> dict:
    out = {
        "id": rec["id"],
        "type": rtype,
        "name": rec["name"],
        "x": round(xz[0], 1),
        "z": round(xz[1], 1),
        "y": None if y is None or math.isnan(y) else round(y, 1),
        "inArea": in_area,
        "buildings": buildings,
        "district": rec.get("district"),
        "summary": rec.get("summary"),
        "sources": [{"url": s["url"], "title": s.get("title", s["url"])} for s in rec.get("sources", [])],
        "verified": _date(rec.get("verified")),
        "confidence": rec.get("confidence"),
        "estimate": bool(rec.get("estimate")),
        "image": rec.get("image"),
        "osm": (rec.get("location") or {}).get("osm"),
        "wikidata": (rec.get("location") or {}).get("wikidata"),
    }
    for src, dst in EXTRA.get(rtype, {}).items():
        if rec.get(src) is not None:
            out[dst] = _clean(rec[src])
    if rtype == "landmark":
        out["height"] = _height(rec.get("height_m"))
    if rtype in ("curiosity", "street_art"):
        out.setdefault("radius", 150)
    return out


def content_json(records: list[dict], checks: dict, area: str) -> dict:
    by_building: dict[str, list[str]] = {}
    for r in records:
        for b in r["buildings"]:
            by_building.setdefault(str(b), []).append(r["id"])
    verified = sorted(r["verified"] for r in records if r["verified"])
    return {
        "version": 1,
        "area": area,
        "records": records,
        "byBuilding": by_building,
        "meta": {
            "checks": checks,
            "verified": [verified[0], verified[-1]] if verified else None,
            "counts": _counts(records),
        },
    }


def radio_json(records: list[dict]) -> list[dict]:
    """Stations drivers listen to (radio_stations.yaml): name, genre, the station's own player, how often."""
    keys = ("id", "name", "genre", "player", "weight")
    return [{k: r[k] for k in keys} for r in sorted(records, key=lambda r: str(r["id"]))]


def districts_json(records: list[dict]) -> list[dict]:
    """District economics (districts_econ.yaml): each metric with its unit, year, estimate flag and
    its own source, so the UI can show where every number comes from."""
    out = []
    for r in sorted(records, key=lambda r: str(r.get("id"))):
        src = [{"url": s["url"], "title": s.get("title", s["url"])} for s in r.get("sources", [])]
        metrics = {}
        for k, m in (r.get("metrics") or {}).items():
            metrics[k] = {
                "value": m["value"],
                "unit": m.get("unit"),
                "year": _clean(m.get("year")),
                "estimate": bool(m.get("estimate")),
                "note": m.get("note"),
                "source": src[m["source"]]
                if isinstance(m.get("source"), int) and m["source"] < len(src)
                else None,
            }
        out.append(
            {
                "id": r["id"],
                "name": r["name"],
                "district": r.get("district"),
                "summary": r.get("summary"),
                "metrics": metrics,
                "sources": src,
                "verified": _date(r.get("verified")),
                "confidence": r.get("confidence"),
            }
        )
    return out


def _counts(records: list[dict]) -> dict[str, dict[str, int]]:
    out: dict[str, dict[str, int]] = {}
    for r in records:
        key = r["type"] if r["type"] != "place" else f"place:{r.get('kind')}"
        c = out.setdefault(key, {"total": 0, "inArea": 0, "estimate": 0})
        c["total"] += 1
        c["inArea"] += r["inArea"]
        c["estimate"] += r["estimate"]
    return out
