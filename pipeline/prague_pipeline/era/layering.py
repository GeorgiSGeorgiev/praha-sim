"""Style variants and the layering fields (infill, roof_mod, renovation) after the era is decided.

Variant keys come from era_params.yaml (`variants`, 1-based); the rules below only pick among the
keys the research defined for that era, from real data (size, floors, roof, party walls, use,
district wealth, dates). Unknown keys map to 0 (no variant).
"""

from __future__ import annotations

import zlib

import numpy as np
import pandas as pd

INFILL_GAP_YEARS = 40
INFILL_MIN_BLOCK = 3
PANEL_INSULATED_SHARE = 0.75  # assumption (estimate): most Prague panel blocks are insulated today
HISTORIC = {"E01", "E02", "E03", "E04", "E05", "E06"}


def seeded(building_id: int, salt: str) -> float:
    return (zlib.crc32(f"{salt}:{building_id}".encode()) % 10000) / 10000.0


def variant_key(era: str, f: pd.Series, wealth: str, year: float, use: str, bid: int) -> str | None:
    """Pick a variant key for one building (f = its feature row)."""
    area, floors, party = f["footprint_m2"], f["floors"], f["party_share"]
    roof = f["roof_shape"]
    name = str(f.get("name") or "").lower()
    if era == "E01":
        return "tower" if area < 150 and f.get("height", 0) > 2.5 * np.sqrt(max(area, 1)) else "visible"
    if era == "E02":
        return "plain"
    if era == "E03":
        return "palace" if area >= 700 or "palác" in name else "burgher"
    if era == "E04":
        return "pedimented" if area >= 600 else "plain"
    if era == "E05":
        if wealth in ("rich", "plain"):
            return wealth
        return "rich" if (floors or 0) >= 5 and area >= 400 else "plain"
    if era == "E06":
        if not np.isnan(year):
            return "floral" if year <= 1906 else "geometric"
        return "floral" if seeded(bid, "e06") < 0.5 else "geometric"
    if era == "E07":
        return "rondocubist" if not np.isnan(year) and year >= 1920 else "cubist"
    if era == "E08":
        if party < 0.05 and area < 400 and (floors or 0) <= 3 and use == "residential":
            return "villa"
        return "functionalist" if roof == "flat" else "moderate"
    if era == "E09":
        return "family_house" if use == "residential" and area < 250 else "village"
    if era == "E10":
        return "sorela" if (floors or 0) >= 5 else "early_postwar"
    if era == "E11":
        return "g-series" if not np.isnan(year) and year <= 1961 else "t-series"
    if era == "E12":
        return "late-op" if not np.isnan(year) and year >= 1985 else "eta-t08b"
    if era == "E13":
        return "glazed-slab"
    if era == "E14":
        if use == "residential":
            return "residential"
        return "retail" if use == "retail" and area > 3000 else "office"
    if era == "E15":
        if use in ("residential", "office"):
            return "converted"
        return "hall" if (floors or 0) <= 2 else "multistorey"
    return None


def variant_ids(keys: list[str | None], eras: list[str], params: dict[str, dict]) -> np.ndarray:
    out = np.zeros(len(keys), dtype=int)
    for i, (k, e) in enumerate(zip(keys, eras, strict=True)):
        names = [v.get("key") for v in (params.get(e) or {}).get("variants") or []]
        out[i] = names.index(k) + 1 if k in names else 0
    return out


def infill(eras: np.ndarray, comp: np.ndarray, mid_year: dict[str, float]) -> np.ndarray:
    """A building whose era is >= 40 years from its wall-joined block's dominant era."""
    df = pd.DataFrame({"era": eras, "comp": comp})
    size = df.groupby("comp")["era"].transform("size")
    dom = df.groupby("comp")["era"].agg(lambda s: s.value_counts().index[0])
    dominant = df["comp"].map(dom)
    gap = np.abs(df["era"].map(mid_year) - dominant.map(mid_year))
    return ((size >= INFILL_MIN_BLOCK) & (df["era"] != dominant) & (gap >= INFILL_GAP_YEARS)).to_numpy()


def roof_mod(
    eras: np.ndarray, roof_shape: np.ndarray, flat_share: np.ndarray, faces: np.ndarray
) -> np.ndarray:
    """Possible rooftop extension (estimate): a historic pitched roof with large flat insets."""
    pitched = np.isin(roof_shape, ["gabled", "hipped", "complex", "mansard"])
    with np.errstate(invalid="ignore"):
        insets = (flat_share >= 0.25) & (flat_share <= 0.9) & (faces >= 3)
    return np.isin(eras, list(HISTORIC)) & pitched & insets


def renovation(eras: np.ndarray, heritage_reserve: np.ndarray, building_id: np.ndarray) -> np.ndarray:
    """'insulated_recoloured' for most panel buildings, 'restored' for historic ones in the reserve."""
    out = np.full(len(eras), "none", dtype=object)
    panel = np.isin(eras, ["E11", "E12"])
    draw = np.array([seeded(int(b), "insulated") for b in building_id])
    out[panel & (draw < PANEL_INSULATED_SHARE)] = "insulated_recoloured"
    out[np.isin(eras, list(HISTORIC)) & heritage_reserve] = "restored"
    return out
