"""Per-building facade parameters from real data plus the researched era ranges (era_params).

Real data sets the composition (floors, eave height, frontage, shops, shared walls, roof shape);
the era supplies the vocabulary and the typical ranges. Where a value is free within an era range
(bay width, ornament), it is placed by district wealth and street prominence, plus a small seeded
offset, never outside the range the research gives.
"""

from __future__ import annotations

import math
import zlib

from ..era import codes as C

SHOP_CATEGORIES = {4, 15, 16, 17, 21}  # 08_pois: pharmacy, food_drink, shop_food, shop, bank
PORTAL_ERAS = {"E03", "E04", "E05", "E06", "E07", "E10"}
PORTAL_MIN_FRONTAGE_M = 12.0
ORNATE_CORNER_ERAS = {"E05", "E06"}
DORMERS = {"none": 0, "few": 1, "many": 2}
WEALTH_POS = {"rich": 0.8, "mixed": 0.5, "plain": 0.2}
GREEN_ROOF_SHARE = 0.2  # estimate

# LOD0 kit bits (record byte 27) and extras (byte 26 high nibble); docs/schemas.md section 2
KIT = {
    "cornice": 1,
    "string_course": 2,
    "window_surround": 4,
    "sill": 8,
    "balcony_iron": 16,
    "loggia": 32,
    "pediment": 64,
    "pilaster": 128,
}
KIT_EXTRA = {"chimney": 1, "canopy": 2}
# seeded shares of eligible buildings that get an optional kit (estimates: not every tenement has them)
BALCONY_SHARE = 0.55
LOGGIA_SHARE = 0.85


def _u(*parts: object) -> float:
    return (zlib.crc32(":".join(map(str, parts)).encode()) % 10000) / 10000.0


def _mid(r: list[float], t: float = 0.5) -> float:
    return r[0] + (r[1] - r[0]) * t


def code_id(values: tuple[str, ...], v: str | None) -> int:
    return values.index(v) + 1 if v in values else 0


def era_record(params: dict[str, dict], era: str, typology: str, variant: str | None) -> dict:
    """The era's parameters, with variant ranges on top and typology dimensions (churches, garages…)
    on top of those: a Baroque church is a hall first, whatever its era variant's storeys."""
    p = dict(params.get(era) or {})
    vp = (p.get("variant_params") or {}).get(variant) if variant else None
    if isinstance(vp, dict):
        p.update(
            {k: v for k, v in vp.items() if k in ("floors", "storey_h", "ground_h", "bay_w", "ornament")}
        )
    if typology and typology in params:
        t = params[typology]
        for k in ("floors", "storey_h", "ground_h", "bay_w", "window", "ground_floor", "ornament", "details"):
            if k in t:
                p[k] = t[k]
    return p


HALL_STOREY_M = 6.0  # typologies whose storeys are at least this tall are single-volume halls
GOTHIC_ERAS = {"E01"}


CASEMENT_SHARE = 0.65  # of the moderate interwar houses: tall casements; the others wide three-part windows


def pitched(roof_shape) -> bool:
    return isinstance(roof_shape, str) and roof_shape not in ("flat", "")


def window_shape(p: dict, era: str, typology: str, roof_shape: str | None = None, bid: int = 0) -> str:
    """Window shape from the parameters; worship buildings of the Gothic era get lancets. Ribbon windows
    go with the flat roofs of functionalism: under a hipped roof stands the moderate house of those years
    (era_params E08, variant moderate), with windows of its own in the wall."""
    shape = (p.get("window") or {}).get("shape", "rect")
    if shape == "ribbon" and era == "E08" and pitched(roof_shape):
        return "rect" if _u("win", bid) < CASEMENT_SHARE else "panel"
    if typology == "T01" and era in GOTHIC_ERAS:
        return "lancet"
    return shape


TOWER_MIN_H = 20.0  # m: a tower rises at least this high ...
TOWER_SLENDER = 2.4  # ... and at least this many times the side of a square of its footprint
TOWER_MAX_M2 = 900.0


def is_tower(row: dict) -> bool:
    """A slender, tall, non-residential building: a bell, gate, water or lookout tower, or a mast."""
    try:
        h = max(float(row.get("ridge_h") or 0.0), float(row.get("eave_h") or 0.0))
        fp = float(row.get("footprint_m2") or 0.0)
    except (TypeError, ValueError):
        return False
    if math.isnan(h) or math.isnan(fp) or fp <= 0 or row.get("residential"):
        return False
    return h >= TOWER_MIN_H and fp < TOWER_MAX_M2 and h >= TOWER_SLENDER * math.sqrt(fp)


PITCH_ALLOW_M = 5.0  # a pitched roof's height above the eave allowed for when the eave is unreliable


def main_body_height(eave: float, ridge, roof_shape) -> float:
    """Height of the building's main body: the ridge less a typical roof for pitched shapes."""
    try:
        r = float(ridge)
    except (TypeError, ValueError):
        return eave
    if math.isnan(r):
        return eave
    return max(eave, r - (PITCH_ALLOW_M if pitched(roof_shape) else 0.0))


def building(row: dict, p: dict, wealth: str, prominent: bool, override: dict | None) -> dict:
    """Facade parameters for one building. `row` keys: building_id, era, typology, floors, eave_h,
    roof_shape, residential, shops, street_m, block."""
    bid = row["building_id"]
    ov = override or {}
    eave = max(float(ov.get("eave_h") or row["eave_h"] or 0.0), 2.0)
    shops = row["shops"] > 0
    if ov.get("storey_h"):  # a building the typology's dimensions do not fit
        p = p | {"storey_h": [float(ov["storey_h"])] * 2, "ground_h": [float(ov["storey_h"])] * 2}
    gh = _mid(p.get("ground_h", [3.5, 4.0]), 0.85 if shops else 0.4)
    st_mid = _mid(p.get("storey_h", [3.0, 3.4]))
    floors = row["floors"] if row["floors"] and not math.isnan(row["floors"]) else None
    if p.get("storey_h", [3.0])[0] >= HALL_STOREY_M:
        floors = None  # halls (churches): the data floor count is not a storey grid of the facade
    body = main_body_height(eave, row.get("ridge_h"), row.get("roof_shape"))
    raised = False
    if (
        floors
        and not ov.get("eave_h")
        and body > eave + 4.0
        and floors * p.get("storey_h", [2.6, 4.5])[1] < 0.6 * body
    ):
        # the floor count and the eave describe a low wing (complex LOD2 roofs): the facade of the
        # main body would get one huge storey, so derive the storeys from the body height instead
        floors, eave, raised = None, body, True
    if ov.get("floors"):
        floors = int(ov["floors"])
    if not floors:
        floors = max(1, round((eave - gh) / st_mid) + 1)
    floors = int(min(floors, 60))
    if floors == 1:
        gh, storey = eave, eave
    else:
        gh = min(gh, eave * 0.5)
        storey = (eave - gh) / (floors - 1)
        lo, hi = p.get("storey_h", [2.6, 4.5])
        storey = min(max(storey, lo * 0.85), hi * 1.25)
    bay_w = float(ov.get("bay_w") or _mid(p.get("bay_w", [2.6, 3.4]), 0.35 + 0.3 * _u("bay", bid)))

    orn_lo, orn_hi = p.get("ornament", [1, 4])
    t = WEALTH_POS.get(wealth, 0.5) + (0.15 if prominent else -0.1) + (_u("orn", bid) - 0.5) * 0.3
    ornament = int(ov.get("ornament", round(orn_lo + (orn_hi - orn_lo) * min(max(t, 0.0), 1.0))))

    gf_options = p.get("ground_floor") or ["plain"]
    if ov.get("ground_floor"):
        ground = ov["ground_floor"]
    elif row["typology"] == "T04":
        ground = "garage"
    elif shops:
        ground = "shopfront"
    elif row["era"] in PORTAL_ERAS and row["residential"] and row["street_m"] >= PORTAL_MIN_FRONTAGE_M:
        ground = "portal"
    elif "lobby" in gf_options and not row["residential"]:
        ground = "lobby"
    else:
        ground = "residential" if row["residential"] and "residential" in gf_options else "plain"

    corners = p.get("corner") or ["none"]
    corner = ov.get("corner") or "none"
    if not ov.get("corner") and row["street_corners"] > 0:
        if row["era"] in ORNATE_CORNER_ERAS and ornament >= 4 and _u("corner", bid) < 0.45:
            corner = "turret" if "turret" in corners and floors >= 5 and _u("tur", bid) < 0.3 else "oriel"
        elif "rounded" in corners and row["roof_shape"] == "flat" and row["era"] in {"E08", "E13", "E14"}:
            corner = "rounded" if row["arc"] else "none"
        elif "chamfer" in corners and row["chamfer"]:
            corner = "chamfer"

    details = list(ov.get("details") or p.get("details") or [])
    roof_shape = row["roof_shape"]
    material = ov.get("roof_material") or (p.get("roof") or {}).get("material", "tile")
    if roof_shape == "flat" and material in ("tile", "slate"):
        material = "bitumen"
    if row["era"] == "E08" and pitched(roof_shape) and material == "bitumen":
        material = "tile"  # (the moderate variant, as with the windows)
        details = [*details, "chimney"]
    if roof_shape == "dome":
        material = "copper"
    if material == "green" and _u("green", bid) >= GREEN_ROOF_SHARE:
        material = "bitumen"  # green roofs exist on new buildings, but most flat roofs are bitumen or gravel
    dormers = (
        DORMERS.get((p.get("roof") or {}).get("dormers", "none"), 0) if roof_shape not in ("flat",) else 0
    )
    attic = 1 if roof_shape == "mansard" else 0
    # towers get a few small openings, not a storey grid; technical towers (masts, the TV tower) none
    tower_window = ("none" if row["typology"] == "T08" else "tower") if is_tower(row) else None
    if tower_window:
        ground = "plain"
    return {
        "floors": floors,
        "floors_raised": raised,
        "ground_h": round(gh, 2),
        "storey_h": round(storey, 2),
        "bay_w": round(bay_w, 2),
        "ground_floor": ground,
        "corner": corner,
        "ornament": max(0, min(7, ornament)),
        "roof_material": material,
        "dormers": dormers,
        "attic": attic,
        "window": ov.get("window")
        or tower_window
        or window_shape(p, row["era"], row["typology"], roof_shape, bid),
        **kits(details, ornament, bool(row["residential"]), bid, roof_shape),
    }


def kits(details: list[str], ornament: int, residential: bool, bid: int, roof_shape: str) -> dict:
    """Which LOD0 kit pieces a building gets: the era's researched detail list, gated by ornament."""
    d = set(details)
    bits = 0
    if "cornice" in d:
        bits |= KIT["cornice"]
    if "string_course" in d and ornament >= 2:
        bits |= KIT["string_course"]
    if "window_surround" in d and ornament >= 2:
        bits |= KIT["window_surround"] | KIT["sill"]
    if "sill" in d:
        bits |= KIT["sill"]
    if "balcony_iron" in d and ornament >= 3 and residential and _u("balc", bid) < BALCONY_SHARE:
        bits |= KIT["balcony_iron"]
    # (long balconies too go with the flat roof; under a pitched one a few houses have them)
    share = LOGGIA_SHARE if roof_shape == "flat" or "balcony_continuous" not in d else 0.25
    if d & {"loggia", "balcony_continuous"} and residential and _u("logg", bid) < share:
        bits |= KIT["loggia"]
    if d & {"pediment_triangular", "pediment_segmental"} and ornament >= 4:
        bits |= KIT["pediment"]
    if "pilaster" in d and ornament >= 5:
        bits |= KIT["pilaster"]
    extra = 0
    if "chimney" in d and roof_shape != "flat":
        extra |= KIT_EXTRA["chimney"]
    if "canopy" in d:
        extra |= KIT_EXTRA["canopy"]
    return {"kit_bits": bits, "kit_extra": extra}


def ids(fp: dict) -> dict:
    """Record ids for the categorical fields (0 = unset)."""
    return {
        "ground_floor_id": code_id(C.GROUND_FLOORS, fp["ground_floor"]),
        "corner_id": code_id(C.CORNERS, fp["corner"]),
        "roof_material_id": code_id(C.ROOF_MATERIALS, fp["roof_material"]),
        "window_id": code_id(C.WINDOW_SHAPES, fp["window"]),
    }
