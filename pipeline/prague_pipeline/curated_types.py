"""Type-specific checks for curated YAML files (schemas: .claude/skills/curate-facts/SKILL.md).

Each checker takes one record and returns problems as strings (without the record prefix).
"""

from __future__ import annotations

import re
from collections.abc import Callable

from .era import codes as C

HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")
KU = re.compile(r"^\d{6}$")
QID = re.compile(r"^Q\d+$")
SHARE_TOL = 0.02


def _range(rec: dict, key: str, lo: float, hi: float, out: list[str], required: bool = True) -> None:
    v = rec.get(key)
    if v is None:
        if required:
            out.append(f"missing '{key}'")
        return
    if not (isinstance(v, list) and len(v) == 2 and all(isinstance(x, int | float) for x in v)):
        out.append(f"'{key}' must be [min, max]")
        return
    if not (lo <= v[0] <= v[1] <= hi):
        out.append(f"'{key}' {v} outside [{lo}, {hi}] or min > max")


def _one_of(rec: dict, key: str, allowed: tuple[str, ...], out: list[str], required: bool = True) -> None:
    v = rec.get(key)
    if v is None:
        if required:
            out.append(f"missing '{key}'")
    elif v not in allowed:
        out.append(f"'{key}' = {v!r} not in {allowed}")


def _all_in(values: object, allowed: tuple[str, ...], key: str, out: list[str]) -> None:
    if values is None:
        return
    if not isinstance(values, list):
        out.append(f"'{key}' must be a list")
        return
    bad = [v for v in values if v not in allowed]
    if bad:
        out.append(f"'{key}' has unknown values {bad}")


def _colors(values: object, key: str, out: list[str]) -> None:
    if not isinstance(values, list) or not values:
        out.append(f"'{key}' must be a non-empty list of #RRGGBB")
        return
    bad = [v for v in values if not (isinstance(v, str) and HEX.match(v))]
    if bad:
        out.append(f"'{key}' has invalid colours {bad}")


def _code(rec: dict, out: list[str], key: str = "code", typology_ok: bool = True) -> None:
    v = rec.get(key)
    if not (C.is_era(v) or (typology_ok and C.is_typology(v))):
        out.append(
            f"'{key}' = {v!r} is not an era (E01–E15){' or typology (T01–T08)' if typology_ok else ''}"
        )


def check_district_style_priors(rec: dict) -> list[str]:
    out: list[str] = []
    if not (isinstance(rec.get("ku"), str) and KU.match(rec["ku"])):
        out.append("'ku' must be a 6-digit string")
    shares = rec.get("era_shares")
    if not isinstance(shares, dict) or not shares:
        out.append("missing 'era_shares'")
    else:
        bad = [k for k in shares if not C.is_era(k)]
        if bad:
            out.append(f"'era_shares' has unknown eras {bad}")
        vals = [v for v in shares.values() if isinstance(v, int | float)]
        if len(vals) != len(shares) or any(v < 0 or v > 1 for v in vals):
            out.append("'era_shares' values must be numbers in [0, 1]")
        elif abs(sum(vals) - 1) > SHARE_TOL:
            out.append(f"'era_shares' sum to {sum(vals):.3f}, not 1")
    _one_of(rec, "wealth", C.WEALTH, out)
    return out


def check_era_params(rec: dict) -> list[str]:
    out: list[str] = []
    _code(rec, out)
    _range(rec, "years", 900, 2100, out)
    _range(rec, "floors", 0, 80, out)
    _range(rec, "storey_h", 2.0, 20.0, out)  # halls and naves count as one storey
    _range(rec, "ground_h", 2.0, 20.0, out)
    _range(rec, "bay_w", 1.0, 15.0, out)
    _range(rec, "ornament", 0, 7, out)
    win = rec.get("window")
    if not isinstance(win, dict):
        out.append("missing 'window'")
    else:
        _range(win, "w", 0.3, 10.0, out)
        _range(win, "h", 0.3, 12.0, out)
        _one_of(win, "shape", C.WINDOW_SHAPES, out)
    _one_of(rec, "wall_material", C.WALL_MATERIALS, out)
    roof = rec.get("roof")
    if not isinstance(roof, dict):
        out.append("missing 'roof'")
    else:
        _all_in(roof.get("shapes"), C.ROOF_SHAPES, "roof.shapes", out)
        _one_of(roof, "material", C.ROOF_MATERIALS, out)
        _one_of(roof, "dormers", C.DORMERS, out)
    _all_in(rec.get("ground_floor"), C.GROUND_FLOORS, "ground_floor", out)
    _all_in(rec.get("corner"), C.CORNERS, "corner", out)
    _all_in(rec.get("details"), C.DETAILS, "details", out)
    variants = rec.get("variants") or []
    if not isinstance(variants, list) or any(not isinstance(v, dict) or not v.get("key") for v in variants):
        out.append("'variants' must be a list of {key, name}")
    return out


def check_era_palettes(rec: dict) -> list[str]:
    out: list[str] = []
    _code(rec, out)
    _one_of(rec, "part", C.PALETTE_PARTS, out)
    _colors(rec.get("colors"), "colors", out)
    w = rec.get("weights")
    if w is not None and (not isinstance(w, list) or len(w) != len(rec.get("colors") or [])):
        out.append("'weights' must match 'colors' in length")
    ku = rec.get("ku")
    if ku is not None and (
        not isinstance(ku, list) or any(not (isinstance(k, str) and KU.match(k)) for k in ku)
    ):
        out.append("'ku' must be a list of 6-digit strings")
    _one_of(rec, "variation", C.VARIATION, out)
    return out


def check_wikidata_styles(rec: dict) -> list[str]:
    out: list[str] = []
    if not (isinstance(rec.get("wikidata"), str) and QID.match(rec["wikidata"])):
        out.append("'wikidata' must be a Q-id")
    _code(rec, out, typology_ok=False)
    return out


def check_notable_buildings(rec: dict) -> list[str]:
    out: list[str] = []
    _code(rec, out, key="era", typology_ok=False)
    if rec.get("typology") is not None and not C.is_typology(rec["typology"]):
        out.append(f"'typology' = {rec['typology']!r} is not T01–T08")
    loc = rec.get("location")
    if not isinstance(loc, dict) or not (loc.get("osm") or loc.get("wikidata")):
        out.append("'location' needs an 'osm' or 'wikidata' id to match the building")
    ov = rec.get("override") or {}
    if not isinstance(ov, dict):
        out.append("'override' must be a mapping")
        return out
    bad = [k for k in ov if k not in C.OVERRIDE_KEYS]
    if bad:
        out.append(f"'override' has unknown keys {bad}")
    for key in ("wall", "trim", "roof"):
        if key in ov and not (isinstance(ov[key], str) and HEX.match(ov[key])):
            out.append(f"'override.{key}' must be #RRGGBB")
    if "era" in ov and not C.is_era(ov["era"]):
        out.append("'override.era' is not E01–E15")
    if "window" in ov and ov["window"] not in C.WINDOW_SHAPES:
        out.append("'override.window' is not a known window shape")
    _all_in(ov.get("details"), C.DETAILS, "override.details", out)
    return out


def check_era_labels(rec: dict) -> list[str]:
    out: list[str] = []
    _code(rec, out, typology_ok=False)
    _one_of(rec, "label", C.LABEL_KINDS, out)
    loc = rec.get("location")
    if not isinstance(loc, dict) or not (loc.get("osm") or (loc.get("lat") and loc.get("lon"))):
        out.append("'location' needs an 'osm' id or lat/lon")
    return out


LANDMARK_KINDS = {
    "lattice-tower", "tv-tower", "gate-tower", "town-hall-tower", "dancing-house", "church-towers",
    "dome-building", "roof-landmark",
}  # fmt: skip
LANDMARK_PLANS = {"square", "rect", "octagon", "circle"}
LANDMARK_ROOFS = {"pyramid", "hipped", "spire", "helmet", "onion", "dome", "tented", "flat", "cap"}


def _number(v) -> bool:
    """A plain number, or {value: n} carrying a source index, estimate: true or measured: osm."""
    if isinstance(v, dict):
        ok = isinstance(v.get("value"), int | float) and not isinstance(v.get("value"), bool)
        return ok and ("source" in v or v.get("estimate") is True or "measured" in v)
    return isinstance(v, int | float) and not isinstance(v, bool)


def _measure(v) -> bool:
    """A sized value: a number as in _number, or lists and mappings of them (notes allowed)."""
    if isinstance(v, list):
        return all(_measure(x) for x in v)
    if isinstance(v, dict) and "value" not in v:
        inner = [x for k, x in v.items() if not isinstance(x, str) and k != "height_m" or isinstance(x, dict)]
        return all(_measure(x) for x in inner) and bool(inner)
    return _number(v)


def check_landmark_models(rec: dict) -> list[str]:
    out: list[str] = []
    _one_of(rec, "kind", tuple(sorted(LANDMARK_KINDS)), out)
    loc = rec.get("location")
    if not isinstance(loc, dict) or loc.get("lat") is None or loc.get("lon") is None:
        out.append("'location' needs lat/lon")
    if "height_m" in rec and not _number(rec["height_m"]):
        out.append("'height_m' must be a number with a source, estimate or measurement")
    parts = rec.get("parts")
    if not isinstance(parts, list) or not parts:
        out.append("'parts' must be a non-empty list")
        return out
    for j, p in enumerate(parts):
        if not isinstance(p, dict):
            out.append(f"parts[{j}] is not a mapping")
            continue
        if p.get("plan") is not None and p["plan"] not in LANDMARK_PLANS:
            out.append(f"parts[{j}].plan {p['plan']!r} is not one of {sorted(LANDMARK_PLANS)}")
        if p.get("roof") is not None and p["roof"] not in LANDMARK_ROOFS:
            out.append(f"parts[{j}].roof {p['roof']!r} is not one of {sorted(LANDMARK_ROOFS)}")
        for k, v in p.items():
            if k.endswith("_m") and not _measure(v):
                out.append(f"parts[{j}].{k} must be a number with a source, estimate or measurement")
    for k, v in (rec.get("colours") or {}).items():
        if k != "estimate" and not (isinstance(v, str) and HEX.match(v)):
            out.append(f"'colours.{k}' must be #RRGGBB")
    return out


CHECKS: dict[str, Callable[[dict], list[str]]] = {
    "district_style_priors.yaml": check_district_style_priors,
    "era_params.yaml": check_era_params,
    "era_palettes.yaml": check_era_palettes,
    "wikidata_styles.yaml": check_wikidata_styles,
    "notable_buildings.yaml": check_notable_buildings,
    "era_labels.yaml": check_era_labels,
    "landmark_models.yaml": check_landmark_models,
}
