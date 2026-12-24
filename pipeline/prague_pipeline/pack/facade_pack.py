"""Facade records (tile section 2): 32 bytes per building, in section-1 order (docs/schemas.md).

Part 1 of M2b fills the era fields from 04_era_classify. 05_facade_params (part 2) fills the
geometry, colour and kit fields; until then they are 0, which the renderer treats as "unset".
"""

from __future__ import annotations

import zlib

import numpy as np
import pandas as pd

from ..era import codes as C
from ..era.codes import ERA_ID
from ..facade.params import code_id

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


# --- facade parameters (05_facade_params) -----------------------------------------------------------
GREEN_ID = code_id(C.ROOF_MATERIALS, "green")
BITUMEN_ID = code_id(C.ROOF_MATERIALS, "bitumen")
TERRACED_RISE_M = 6.0
TERRACE_RGB = (179, 171, 160)  # paving between planters (estimate)


def _dm(v: np.ndarray) -> np.ndarray:
    return np.clip(np.round(np.nan_to_num(v.astype(float)) * 10), 0, 255).astype(np.uint8)


def fill_params(rec: np.ndarray, b: pd.DataFrame, fac: pd.DataFrame | None) -> None:
    """Fill offsets 7–27 from facade.csv (in place). Plinth = ground level above the wall foot."""
    if fac is None:
        return
    f = fac.set_index("building_id").reindex(b["building_id"].to_numpy())
    rec[:, OFF["floors"]] = f["floors"].fillna(0).clip(0, 255).astype(int).to_numpy()
    rec[:, OFF["ground_h_dm"]] = _dm(f["ground_h"].to_numpy())
    rec[:, OFF["storey_h_dm"]] = _dm(f["storey_h"].to_numpy())
    rec[:, OFF["bay_w_dm"]] = _dm(f["bay_w"].to_numpy())
    rec[:, OFF["ground_floor"]] = f["ground_floor_id"].fillna(0).astype(int).to_numpy()
    rec[:, OFF["corner"]] = f["corner_id"].fillna(0).astype(int).to_numpy()
    rec[:, OFF["ornament"]] = f["ornament"].fillna(0).astype(int).to_numpy()
    rec[:, OFF["roof_material"]] = f["roof_material_id"].fillna(0).astype(int).to_numpy()
    attic = f["attic"].fillna(0).astype(int).to_numpy()
    rec[:, OFF["attic_dormers"]] = (attic << 4) | f["dormers"].fillna(0).astype(int).to_numpy()
    for name, col in (("wall_rgb", "wall"), ("trim_rgb", "trim"), ("roof_rgb", "roof")):
        h = f[col].fillna("#000000").astype(str)
        for k in range(3):
            rec[:, OFF[name] + k] = h.str[1 + 2 * k : 3 + 2 * k].apply(lambda s: int(s, 16)).to_numpy()
    # a "green" flat roof on a house whose ground rises two storeys across it: a terraced house cut into
    # the hill, its roofs the flats' paved terraces with planters, not lawns (Mošnova, Buďánka: ČÚZK
    # orthophoto, user 2026-12-07); paving colour an estimate
    if "ground_rise" in b:
        rise = b["ground_rise"].to_numpy()
        terraced = (rec[:, OFF["roof_material"]] == GREEN_ID) & (rise >= TERRACED_RISE_M)
        rec[terraced, OFF["roof_material"]] = BITUMEN_ID
        rec[terraced, OFF["roof_rgb"] : OFF["roof_rgb"] + 3] = TERRACE_RGB
    rec[:, OFF["plinth_dm"]] = _dm((b["base_abs"] - b["wall_bottom"]).to_numpy())
    # byte 26: window shape | kit extras << 4 (chimney, canopy); byte 27: LOD0 kit bits (facade/params.KIT)
    extra = f["kit_extra"].fillna(0).astype(int).to_numpy() if "kit_extra" in f else 0
    rec[:, OFF["kit"]] = f["window_id"].fillna(0).astype(int).to_numpy() | (extra << 4)
    if "kit_bits" in f:
        rec[:, OFF["kit"] + 1] = f["kit_bits"].fillna(0).astype(int).to_numpy()


# --- facade edges (tile section 3) --------------------------------------------------------------------
EDGE_BYTES = 4


class EdgeLookup:
    """Original footprint edges (05 edges.csv, scene frame) grouped by building id."""

    def __init__(self, edges: pd.DataFrame, fac: pd.DataFrame):
        e = edges.sort_values(["building_id", "ring", "edge"]).reset_index(drop=True)
        self.ids = e["building_id"].to_numpy(dtype=np.int64)
        self.mid = np.column_stack([(e["sx0"] + e["sx1"]) / 2, (e["sz0"] + e["sz1"]) / 2])
        self.p0 = e[["sx0", "sz0"]].to_numpy()
        self.p1 = e[["sx1", "sz1"]].to_numpy()
        self.role = e["role"].to_numpy(dtype=np.uint8)
        self.corner = e["corner"].to_numpy(dtype=np.uint8)
        f = fac.set_index("building_id")
        self.bay_w = f["bay_w"]
        self.gf = f["ground_floor_id"]
        self.portal = f["ground_floor"] == "portal"

    def of(self, bid: int) -> slice:
        lo, hi = np.searchsorted(self.ids, [bid, bid + 1])
        return slice(int(lo), int(hi))


def _seg_dist(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> np.ndarray:
    ab = b - a
    t = np.clip(((p - a) * ab).sum(axis=1) / np.maximum((ab * ab).sum(axis=1), 1e-9), 0, 1)
    return np.hypot(*(a + ab * t[:, None] - p).T)


def edge_section(
    extra: dict, ids: np.ndarray, look: EdgeLookup, ox: float, oz: float, doors=None, final: bool = False
) -> np.ndarray:
    """EDGE_BYTES per packed footprint vertex (the edge from it to the next vertex of its ring):
    [role | corner << 3, bays, ground-floor id (street edges only), entrance bay + 1 (0 = none)].
    `doors` (house_doors.HouseDoors) knows the mapped entrances; `final` settles them (LOD 0)."""
    tab = extra["fp_tab"]
    xz = tab.xz.astype(float) / 32.0 + np.array([ox, oz])
    out = np.zeros((len(xz), EDGE_BYTES), dtype=np.uint8)
    ring_verts = tab.ring_verts.astype(int)
    ring_start = np.r_[0, np.cumsum(ring_verts)]
    ring = 0
    for bi, nr in enumerate(extra["rings_per_b"].astype(int)):
        bid = int(ids[bi])
        sl = look.of(bid)
        bay_w = float(look.bay_w.get(bid, 3.0) or 3.0)
        best_len, best_v = 0.0, -1
        walls: list = []
        for _ in range(nr):
            s, n = ring_start[ring], ring_verts[ring]
            a = xz[s : s + n]
            b = np.roll(a, -1, axis=0)
            if sl.stop > sl.start:
                for k in range(n):
                    m = (a[k] + b[k]) / 2
                    d = _seg_dist(np.repeat(m[None], sl.stop - sl.start, 0), look.p0[sl], look.p1[sl])
                    j = sl.start + int(np.argmin(d))
                    role = int(look.role[j])
                    length = float(np.hypot(*(b[k] - a[k])))
                    bays = max(1, round(length / bay_w)) if role in (1, 2, 3) and length >= 0.6 * bay_w else 0
                    out[s + k, 0] = role | (int(look.corner[j]) << 3)
                    out[s + k, 1] = min(bays, 255)
                    walls.append((s + k, a[k], b[k], min(bays, 255), role == 1))
                    if role == 1:
                        out[s + k, 2] = int(look.gf.get(bid, 0) or 0)
                        if length > best_len and bays:
                            best_len, best_v = length, s + k
            ring += 1
        mapped = doors.give(walls, final) if doors is not None else None
        if mapped is not None:
            out[mapped[0], 3] = mapped[1] + 1
        elif best_v >= 0:
            # every building has a street door on its longest street front: the centre bay for a
            # carriage portal, a seeded bay otherwise (estimate: no entrance is mapped on it)
            nb = int(out[best_v, 1])
            if bool(look.portal.get(bid, False)):
                out[best_v, 3] = nb // 2 + 1
            else:
                out[best_v, 3] = min(nb - 1, (zlib.crc32(f"door:{bid}".encode()) % nb)) + 1
            if doors is not None and final:
                w = next(q for q in walls if q[0] == best_v)
                doors.seeded(int(out[best_v, 3]) - 1, w[1], w[2], nb)
    return out.reshape(-1)
