"""Facade records (tile section 2): 32 bytes per building, in section-1 order (docs/schemas.md).

Part 1 of M2b fills the era fields from 04_era_classify. 05_facade_params (part 2) fills the
geometry, colour and kit fields; until then they are 0, which the renderer treats as "unset".
"""

from __future__ import annotations

import zlib

import numpy as np
import pandas as pd

from ..era.codes import ERA_ID

RECORD_BYTES = 32
OFF = {
    "era": 0,
    "variant": 1,
    "typology": 2,
    "confidence": 3,
    "structure_era": 4,
    "flags": 5,
    "renovation": 6,
    "floors": 7,
    "ground_h_dm": 8,
    "storey_h_dm": 9,
    "bay_w_dm": 10,
    "ground_floor": 11,
    "corner": 12,
    "ornament": 13,
    "roof_material": 14,
    "attic_dormers": 15,
    "wall_rgb": 16,
    "trim_rgb": 19,
    "roof_rgb": 22,
    "plinth_dm": 25,
    "kit": 26,  # u16
    "seed": 28,  # u32
}
FLAG_ROOF_MOD, FLAG_INFILL, FLAG_NOTABLE, FLAG_HERITAGE, FLAG_NO_DIRECT = 1, 2, 4, 8, 16
RENOVATION = {"none": 0, "restored": 1, "insulated_recoloured": 2}
DIRECT = ("override", "curated", "wd_style", "wd_date", "osm_date", "ruian_exact", "ruian_period")


def records(b: pd.DataFrame, era: pd.DataFrame | None) -> np.ndarray:
    """(len(b), 32) uint8 records for the packed buildings `b` (needs building_id, flags)."""
    n = len(b)
    rec = np.zeros((n, RECORD_BYTES), dtype=np.uint8)
    ids = b["building_id"].to_numpy(dtype=np.int64)
    seed = np.array([zlib.crc32(f"facade:{int(i)}".encode()) for i in ids], dtype=np.uint32)
    rec[:, OFF["seed"] : OFF["seed"] + 4] = seed.view(np.uint8).reshape(n, 4)
    if era is None:
        return rec
    e = era.set_index("building_id").reindex(ids)
    rec[:, OFF["era"]] = e["era_id"].fillna(0).astype(int).to_numpy()
    rec[:, OFF["variant"]] = e["variant_id"].fillna(0).astype(int).to_numpy()
    rec[:, OFF["typology"]] = e["typology_id"].fillna(0).astype(int).to_numpy()
    rec[:, OFF["confidence"]] = e["confidence"].fillna(0).clip(0, 100).astype(int).to_numpy()
    rec[:, OFF["structure_era"]] = [ERA_ID.get(s, 0) if isinstance(s, str) else 0 for s in e["structure_era"]]
    direct = e["evidence"].fillna("").str.contains("|".join(DIRECT)).to_numpy()
    flags = (
        np.where(e["roof_mod"].fillna(False).astype(bool), FLAG_ROOF_MOD, 0)
        | np.where(e["infill"].fillna(False).astype(bool), FLAG_INFILL, 0)
        | np.where(e["notable_id"].notna(), FLAG_NOTABLE, 0)
        | np.where((b["flags"].to_numpy() & 8) > 0, FLAG_HERITAGE, 0)
        | np.where(direct, 0, FLAG_NO_DIRECT)
    )
    rec[:, OFF["flags"]] = flags
    rec[:, OFF["renovation"]] = e["renovation"].map(RENOVATION).fillna(0).astype(int).to_numpy()
    return rec
