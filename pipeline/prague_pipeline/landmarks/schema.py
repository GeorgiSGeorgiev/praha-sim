"""Landmark model schema: record kinds, part types, their keys and enumerations (docs/landmark-models.md).

`check_record` is what `pp validate-curated` runs on every `data/curated/landmark_models.*.yaml`
record. Known keys are checked strictly (numbers carry a source, a measurement or an estimate flag;
enumerations are closed); other keys are allowed as documentation (`note`, `openings`, OSM ids …)
as long as measured values (`*_m`) still carry their provenance.
"""

from __future__ import annotations

import re

HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")

KINDS = {
    "lattice-tower", "tv-tower", "gate-tower", "town-hall-tower", "dancing-house", "church-towers",
    "dome-building", "roof-landmark", "church", "tower", "theatre", "museum", "palace", "synagogue",
    "station", "pavilion", "monument", "hall", "bridge", "embankment", "works",
}  # fmt: skip
PART_TYPES = (
    "tower",
    "hall",
    "shed",
    "facade",
    "portico",
    "statue",
    "parapet",
    "lattice",
    "tv-tower",
    "dancing-house",
    "fronts",
    "crest",
    "body",
    "dormers",
    "embankment",
    "stairs",
    "works",
)
# kinds whose parts default to a one-off generator instead of `tower`
KIND_PART_TYPE = {"tv-tower": "tv-tower", "dancing-house": "dancing-house"}
PLANS = {"square", "rect", "octagon", "hexagon", "circle"}
TOWER_ROOFS = {
    "pyramid",
    "hipped",
    "spire",
    "helmet",
    "onion",
    "dome",
    "tented",
    "flat",
    "cap",
    "gabled",
    "double-lantern",
    "wedge",
    "flared-wedge",
    "bell-lantern",
    "bulb-lantern",
    "square-dome",
    "orb",
    "square-lantern",
    "tile-cone",
    "lantern-onion",
    "cross",
    "flared",
    "sails",
    "gabled-spire",
    "deck-hip",
    "onion-lantern",
}
HALL_ROOFS = {"gabled", "hipped", "barrel", "mansard", "flat", "skillion", "dome", "pyramid"}
GROUND = {"plain", "rusticated", "arcade", "portal", "shopfront"}
ORDER_KINDS = {"pilaster", "column", "half_column"}
ORDER_STYLES = {"tuscan", "doric", "ionic", "corinthian", "composite", "none"}
GABLES = {"renaissance", "baroque", "stepped-bay", "triangle", "arch", "stepped", "curved", "volute"}
RISALIT_AT = {"centre", "ends", "both"}
PEDIMENTS = {"triangle", "segment"}
STATUE_FORMS = {"equestrian", "standing", "group", "column", "obelisk", "metronome", "composed"}
WINDOWS = {"rect", "arched", "segmental", "lancet", "round", "square"}
FINIALS = {"cross", "ball", "none"}
OPENINGS = {"gate", "church", "plain", "none"}
ROLES = {"skip", "tube", "pods", "antenna", "base", "fred", "ginger", "medusa"}

# per part type: required keys, and enumerated keys with their allowed values
REQUIRED: dict[str, tuple[str, ...]] = {
    "facade": ("from", "to"),
    "statue": ("form",),
    "hall": ("plan_w_m", "plan_d_m"),
    "shed": ("plan_w_m", "plan_d_m", "body_top_m", "roof_top_m"),
    "portico": ("width_m",),
    "parapet": ("from", "to", "statues"),
    "embankment": ("from", "to"),
    "stairs": ("lat", "lon", "azimuth_deg", "width_m", "depth_m", "height_m", "steps"),
    "fronts": ("eave_m", "bay_m", "tiers"),
    "crest": ("above_m",),
    "dormers": ("from", "to", "faces_deg", "form", "count", "w_m", "h_m"),
}
ENUMS: dict[str, dict[str, set[str]]] = {
    "tower": {"plan": PLANS, "roof": TOWER_ROOFS, "openings_style": OPENINGS, "finial": FINIALS},
    "lattice": {"plan": PLANS, "roof": TOWER_ROOFS},
    "hall": {"plan": PLANS, "roof": HALL_ROOFS},
    "shed": {"plan": {"rect"}},
    "facade": {"ground": GROUND, "window": WINDOWS},
    "portico": {"style": ORDER_STYLES},
    "statue": {"form": STATUE_FORMS},
}
# nested mappings: key -> {sub-key: allowed values}
NESTED_ENUMS: dict[str, dict[str, set[str]]] = {
    "order": {"kind": ORDER_KINDS, "style": ORDER_STYLES},
    "gable": {"shape": GABLES},
    "risalit": {"at": RISALIT_AT},
    "pediment": {"shape": PEDIMENTS},
}


def part_type(rec: dict, p: dict, index: int) -> str:
    """The generator a part uses: its `type`, else the kind's one-off generator, else `tower`."""
    t = p.get("type")
    if isinstance(t, str):
        return t
    if rec.get("kind") == "lattice-tower" and index == 0:
        return "lattice"
    return KIND_PART_TYPE.get(rec.get("kind") or "", "tower")


def is_number(v) -> bool:
    """A plain number, or {value: n} carrying a source index, estimate: true or measured: osm."""
    if isinstance(v, dict):
        ok = isinstance(v.get("value"), int | float) and not isinstance(v.get("value"), bool)
        return ok and ("source" in v or v.get("estimate") is True or "measured" in v)
    return isinstance(v, int | float) and not isinstance(v, bool)


def is_measure(v) -> bool:
    """A sized value: a number as in is_number, or lists and mappings of them (notes allowed)."""
    if isinstance(v, list):
        return all(is_measure(x) for x in v)
    if isinstance(v, dict) and "value" not in v:
        inner = [x for k, x in v.items() if not isinstance(x, str) and k != "height_m" or isinstance(x, dict)]
        return all(is_measure(x) for x in inner) and bool(inner)
    return is_number(v)


def _point(v) -> bool:
    return (
        isinstance(v, dict)
        and isinstance(v.get("lat"), int | float)
        and isinstance(v.get("lon"), int | float)
    )


TIER_KINDS = {
    "none", "rect", "arch", "segment", "lancet", "round", "louvre", "loggia", "blind", "clock", "clock-dark",
    "pediment", "rose", "portal", "niche", "clock-glass", "studs", "corbel", "ribbon", "round-portal",
}  # fmt: skip
DORMERS = {"gable", "triangle", "eyebrow", "skylight", "chimney"}
FIGURES = {
    "standing", "group", "winged", "equestrian", "urn", "obelisk", "ball", "cross", "lamp", "arms",
}  # fmt: skip
FIGURE_OF = {"trim", "bronze", "gilt", "roof", "wall"}
TIER_ORDERS = {"none", "pilaster", "column", "paired", "buttress"}
TIER_KEYS = {
    "from", "to", "bays", "w", "h", "sill", "shaft", "cornice", "proud", "statues", "kind", "wall", "frame",
    "glass", "order", "hood", "rust", "balustrade", "span", "panes",
    "every", "pin", "flyers",
}  # fmt: skip


def check_tiers(rows: object, j: int, est: object) -> list[str]:
    """`tiers`: a composed wall. Its numbers are read off how the building looks, so the part must say
    `tiers_estimate: true`."""
    if not isinstance(rows, list) or not all(isinstance(t, dict) for t in rows):
        return [f"parts[{j}].tiers must be a list of mappings"]
    out = [] if est is True else [f"parts[{j}].tiers needs 'tiers_estimate: true'"]
    for i, t in enumerate(rows):
        at = f"parts[{j}].tiers[{i}]"
        out += [f"{at}: unknown key {k!r}" for k in sorted(set(t) - TIER_KEYS)]
        if not all(isinstance(t.get(k), int | float) for k in ("from", "to")) or t["from"] >= t["to"]:
            out.append(f"{at}: 'from' must be below 'to'")
        if t.get("kind", "rect") not in TIER_KINDS:
            out.append(f"{at}: kind {t['kind']!r} is not one of {sorted(TIER_KINDS)}")
        if t.get("order", "none") not in TIER_ORDERS:
            out.append(f"{at}: order {t['order']!r} is not one of {sorted(TIER_ORDERS)}")
        out += [
            f"{at}.{k} must be #RRGGBB"
            for k in ("wall", "frame", "glass")
            if k in t and not HEX.match(str(t[k]))
        ]
    return out


def check_figures(p: dict, j: int, t: str) -> list[str]:
    """`figures`: sculpture on a facade, read off how it looks, so the part says `figures_estimate: true`."""
    rows = p.get("figures")
    if rows is None:
        return []
    if t != "facade" or not isinstance(rows, list) or "tiers" not in p:
        return [f"parts[{j}].figures is a list and belongs to a facade with tiers"]
    out = [] if p.get("figures_estimate") is True else [f"parts[{j}].figures needs 'figures_estimate: true'"]
    for i, q in enumerate(rows):
        at = f"parts[{j}].figures[{i}]"
        if q.get("form", "standing") not in FIGURES or q.get("of", "trim") not in FIGURE_OF:
            out.append(f"{at}: form or of is not a known one")
        nums = {k: v for k, v in q.items() if k not in ("form", "of")}
        if not {"at", "y", "h"} <= set(nums) <= {"at", "y", "h", "out"}:
            out.append(f"{at} needs at, y and h (and may have out)")
        elif not all(isinstance(v, int | float) for v in nums.values()):
            out.append(f"{at}: at, y, h and out are numbers")
    return out


BOW_KEYS = ("width_m", "depth_m", "top_m")
CROWN_KEYS = ("width_m", "height_m")
PIECES = {
    "steps", "drum", "block", "pedestal", "balustrade", "column", "grille", "figure", "seated", "lying",
    "mound", "horse", "slab", "halo",
}  # fmt: skip
PIECE_NUM = {"u", "v", "y", "w", "d", "h", "turn", "n", "tread", "train", "lean"}


def check_pieces(rows: object, j: int, est: object) -> list[str]:
    """`pieces`: a composed memorial, read off how it looks, so the part must say `pieces_estimate: true`."""
    if not isinstance(rows, list) or not all(isinstance(q, dict) for q in rows):
        return [f"parts[{j}].pieces must be a list of mappings"]
    out = [] if est is True else [f"parts[{j}].pieces needs 'pieces_estimate: true'"]
    for i, q in enumerate(rows):
        at = f"parts[{j}].pieces[{i}]"
        if q.get("kind") not in PIECES:
            out.append(f"{at}: kind {q.get('kind')!r} is not one of {sorted(PIECES)}")
        if q.get("of", "stone") not in ("stone", "bronze", "trim"):
            out.append(f"{at}: of {q['of']!r} is not stone, bronze or trim")
        for k, v in q.items():
            if k in ("kind", "of") or (k == "round" and v is True):
                continue
            if k not in PIECE_NUM or not isinstance(v, int | float):
                out.append(f"{at}: bad key or value {k!r}: {v!r}")
    return out


def check_part(rec: dict, p: dict, j: int) -> list[str]:
    out: list[str] = []
    t = part_type(rec, p, j)
    if t not in PART_TYPES:
        return [f"parts[{j}].type {t!r} is not one of {list(PART_TYPES)}"]
    if t == "works":
        from .works import check

        return check(p, j)
    if p.get("role") is not None and p["role"] not in ROLES:
        out.append(f"parts[{j}].role {p['role']!r} is not one of {sorted(ROLES)}")
    for k in REQUIRED.get(t, ()):
        if k not in p:
            out.append(f"parts[{j}] ({t}) needs '{k}'")
    for k, allowed in ENUMS.get(t, {}).items():
        if p.get(k) is not None and p[k] not in allowed:
            out.append(f"parts[{j}].{k} {p[k]!r} is not one of {sorted(allowed)}")
    for k, subs in NESTED_ENUMS.items():
        v = p.get(k)
        if v is None:
            continue
        if not isinstance(v, dict):
            out.append(f"parts[{j}].{k} must be a mapping")
            continue
        for sk, allowed in subs.items():
            if v.get(sk) is not None and v[sk] not in allowed:
                out.append(f"parts[{j}].{k}.{sk} {v[sk]!r} is not one of {sorted(allowed)}")
    for k in ("from", "to"):
        if k in p and not _point(p[k]):
            out.append(f"parts[{j}].{k} must be {{lat, lon}}")
    if "pieces" in p:
        out += check_pieces(p["pieces"], j, p.get("pieces_estimate"))
    if "tiers" in p:
        out += check_tiers(p["tiers"], j, p.get("tiers_estimate"))
    for i, a in enumerate(p.get("areas") or []):
        if t != "body" or not _point(a) or not is_measure(a.get("radius_m")) or not a.get("colours"):
            out.append(f"parts[{j}].areas[{i}] belongs to a body and needs lat, lon, radius_m and colours")
    if "bow" in p:
        b = p["bow"]
        if t != "facade" or not isinstance(b, dict) or not all(is_number(b.get(k)) for k in BOW_KEYS):
            out.append(f"parts[{j}].bow belongs to a facade and needs {', '.join(BOW_KEYS)}")
        else:
            out += check_tiers(b.get("tiers") or [], j, b.get("tiers_estimate"))
    if "crown" in p and (t != "facade" or not all(is_number(p["crown"].get(k)) for k in CROWN_KEYS)):
        out.append(f"parts[{j}].crown belongs to a facade and needs {', '.join(CROWN_KEYS)}")
    for key, n in (("balconies", 3), ("knobs", 2), ("pinnacles", 5)):
        rows = p.get(key) or []
        if rows and p.get(f"{key}_estimate") is not True:
            out.append(f"parts[{j}].{key} needs '{key}_estimate: true'")
        if not all(len(r) >= n and all(isinstance(v, int | float) for v in r) for r in rows):
            out.append(f"parts[{j}].{key} must be rows of {n} or more numbers")
    out += check_figures(p, j, t)
    if t == "dormers" and p.get("form") not in DORMERS:
        out.append(f"parts[{j}].form {p.get('form')!r} is not one of {sorted(DORMERS)}")
    if "outline" in p and (t != "body" or len(p["outline"]) < 3 or not all(_point(a) for a in p["outline"])):
        out.append(f"parts[{j}].outline belongs to a body and needs three or more of {{lat, lon}}")
    if "also" in p and (t != "body" or not all(_point(a) for a in p["also"])):
        out.append(f"parts[{j}].also belongs to a body and needs a list of lat, lon")
    if "auto_upper" in p and (t != "body" or p["auto_upper"] not in ("rect", "arch", "lancet")):
        out.append(f"parts[{j}].auto_upper belongs to a body: rect, arch or lancet")
    up = p.get("upper")
    if up is not None:
        if (
            t != "body"
            or not isinstance(up, dict)
            or not all(is_number(up.get(k)) for k in ("from_m", "bay_m"))
        ):
            out.append(f"parts[{j}].upper belongs to a body and needs from_m, bay_m and tiers")
        else:
            out += check_tiers(up.get("tiers"), j, up.get("tiers_estimate"))
    if t == "parapet":
        st = p.get("statues")
        if not isinstance(st, list) or not all(
            _point(q) and q.get("side") in ("north", "south", "left", "right") for q in st
        ):
            out.append(f"parts[{j}].statues must be a list of {{lat, lon, side}}")
    for k, v in p.items():
        if (k.endswith("_m") or k.endswith("_deg") or k in ("storeys", "bays", "columns")) and not is_measure(
            v
        ):
            out.append(f"parts[{j}].{k} must be a number with a source, estimate or measurement")
    for k, v in (p.get("colours") or {}).items():
        if k != "estimate" and not (isinstance(v, str) and HEX.match(v)):
            out.append(f"parts[{j}].colours.{k} must be #RRGGBB")
    return out


def check_record(rec: dict) -> list[str]:
    out: list[str] = []
    if rec.get("kind") not in KINDS:
        out.append(f"'kind' {rec.get('kind')!r} is not one of {sorted(KINDS)}")
    loc = rec.get("location")
    if not isinstance(loc, dict) or loc.get("lat") is None or loc.get("lon") is None:
        out.append("'location' needs lat/lon")
    if "height_m" in rec and not is_number(rec["height_m"]):
        out.append("'height_m' must be a number with a source, estimate or measurement")
    if rec.get("window") is not None and rec["window"] not in WINDOWS:
        out.append(f"'window' {rec['window']!r} is not one of {sorted(WINDOWS)}")
    parts = rec.get("parts")
    if not isinstance(parts, list) or not parts:
        out.append("'parts' must be a non-empty list")
        return out
    for j, p in enumerate(parts):
        if not isinstance(p, dict):
            out.append(f"parts[{j}] is not a mapping")
            continue
        out.extend(check_part(rec, p, j))
    for k, v in (rec.get("colours") or {}).items():
        if k != "estimate" and not (isinstance(v, str) and HEX.match(v)):
            out.append(f"'colours.{k}' must be #RRGGBB")
    return out
