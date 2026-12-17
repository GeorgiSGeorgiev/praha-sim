"""Schema checks for the M5 logistics files (rules: .claude/skills/curate-facts/SKILL.md, docs/m5-plan.md).

- `truck_rules.yaml`: heavy-vehicle access zones and bans (`rule`, `area`).
- `delivery_profiles.yaml`: when vehicle activities run (`hourly_share`, `days`) and the vehicle mix.
- `enforcement.yaml`: published base rates and the game's derived per-trip probabilities.
- `logistics_sites.yaml` (and parts such as `logistics_sites.police.yaml`): depots, distribution
  centres, police stations, tow pounds, enforcement cameras and notes.
"""

from __future__ import annotations

from collections.abc import Callable

from .schema import CONFIDENCE, _bilingual

DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
SITE_TYPES = (
    "distribution_centre",
    "parcel_hub",
    "waste_depot",
    "street_cleaning_depot",
    "winter_depot",
    "police_station",
    "tow_pound",
    "speed_camera",
    "red_light_camera",
    "note",
)


def _common(rec: dict, out: list[str]) -> None:
    _bilingual(rec.get("summary"), "summary", out)
    if rec.get("confidence") not in CONFIDENCE:
        out.append("'confidence' must be high, medium or low")
    if not isinstance(rec.get("estimate"), bool):
        out.append("'estimate' must be true or false")


def check_truck_rule(rec: dict) -> list[str]:
    out: list[str] = []
    _common(rec, out)
    rule = rec.get("rule")
    if not isinstance(rule, dict):
        return [*out, "'rule' must be a mapping"]
    if not isinstance(rule.get("max_weight_t"), int | float) or rule["max_weight_t"] <= 0:
        out.append("'rule.max_weight_t' must be a positive number (t)")
    if not isinstance(rule.get("since"), int):
        out.append("'rule.since' must be a year")
    if not isinstance(rec.get("area"), dict):
        out.append("'area' must be a mapping (boundary or polygon source)")
    return out


def check_delivery_profile(rec: dict) -> list[str]:
    out: list[str] = []
    _common(rec, out)
    kind = rec.get("type")
    if kind == "vehicle_mix":
        if not isinstance(rec.get("values"), dict):
            out.append("'values' must be a mapping of class -> share")
        return out
    if kind != "delivery_profile":
        return [*out, "'type' must be delivery_profile or vehicle_mix"]
    share = rec.get("hourly_share")
    if share is not None:
        if not (
            isinstance(share, list) and len(share) == 24 and all(isinstance(v, int | float) for v in share)
        ):
            out.append("'hourly_share' must be 24 numbers")
        elif abs(sum(share) - 1.0) > 0.02:
            out.append(f"'hourly_share' must sum to 1 (sums to {sum(share):.3f})")
        if rec.get("estimate") is not True and rec.get("hourly_share_published") is not True:
            out.append("an hourly shape is an estimate unless 'hourly_share_published: true'")
    days = rec.get("days")
    if days is not None and not (isinstance(days, list) and all(d in DAYS for d in days)):
        out.append(f"'days' must be a list of {', '.join(DAYS)}")
    return out


def check_enforcement(rec: dict) -> list[str]:
    out: list[str] = []
    _common(rec, out)
    kind = rec.get("type")
    if kind == "enforcement_model":
        vals = rec.get("values")
        if not isinstance(vals, dict) or not all(
            isinstance(v, int | float) and 0 <= v <= 1 for v in vals.values()
        ):
            out.append("'values' must map names to probabilities in [0, 1]")
        if rec.get("estimate") is not True:
            out.append("derived probabilities are estimates ('estimate: true')")
    elif kind != "enforcement_rate":
        out.append("'type' must be enforcement_rate or enforcement_model")
    return out


def check_logistics_site(rec: dict) -> list[str]:
    out: list[str] = []
    _common(rec, out)
    kind = rec.get("type")
    if kind not in SITE_TYPES:
        return [*out, f"'type' must be one of {', '.join(SITE_TYPES)}"]
    if kind == "note":
        return out
    loc = rec.get("location")
    if not isinstance(loc, dict) or not isinstance(loc.get("lat"), int | float):
        out.append("'location' with lat, lon is required")
    elif not (loc.get("osm") or loc.get("wikidata")) and rec.get("confidence") != "low":
        out.append("'location' needs an 'osm' or 'wikidata' id (or confidence: low)")
    return out


LOGISTICS_CHECKS: dict[str, Callable[[dict], list[str]]] = {
    "truck_rules.yaml": check_truck_rule,
    "delivery_profiles.yaml": check_delivery_profile,
    "enforcement.yaml": check_enforcement,
    "logistics_sites.yaml": check_logistics_site,
}
# Sites outside the city (distribution centres by the motorways) skip the Prague bounding-box check.
OUTSIDE_CITY_OK = ("logistics_sites.yaml",)
