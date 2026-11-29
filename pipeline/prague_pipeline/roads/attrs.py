"""OSM road tags -> simulation attributes. Defaults are estimates and are flagged as such.

Default speeds follow the Czech rule for built-up areas (zákon 361/2000 Sb., §18: 50 km/h in a
municipality, 80 km/h on a motorway in a municipality, 20 km/h in a residential zone). Service
roads default to 30 km/h as an estimate of real driving, not a legal limit.
"""

from __future__ import annotations

import math
import re

import numpy as np
import pandas as pd

CLASS_ID = {
    "motorway": 1,
    "motorway_link": 1,
    "trunk": 2,
    "trunk_link": 2,
    "primary": 3,
    "primary_link": 3,
    "secondary": 4,
    "secondary_link": 4,
    "tertiary": 5,
    "tertiary_link": 5,
    "unclassified": 6,
    "road": 6,
    "residential": 7,
    "living_street": 8,
    "service": 9,
}
DRIVABLE = set(CLASS_ID)
EXCLUDED_SERVICE = {"parking_aisle", "driveway", "drive-through", "emergency_access"}
DENIED_ACCESS = {
    "private",
    "no",
    "permit",
    "psv",
    "bus",
    "emergency",
    "employees",
    "agricultural",
    "forestry",
    "military",
    "delivery",
}
ALLOW = {"yes", "designated", "permissive", "destination"}
DEFAULT_KMH = {"motorway": 80, "motorway_link": 80, "living_street": 20, "service": 30}
URBAN_KMH = 50
ZONE_KMH = {
    "cz:urban": 50,
    "cz:rural": 90,
    "cz:trunk": 110,
    "cz:motorway": 130,
    "cz:living_street": 20,
    "cz:pedestrian_zone": 20,
    "walk": 6,
}
HGV_CODE = {"no": 2, "destination": 1, "delivery": 1, "yes": 0, "designated": 0}  # 0 allowed/unknown
LANE_M = 3.25


def _num(v: object) -> float:
    """First number in a tag value ('6', '3.5 t', '30;50' -> 6, 3.5, 30); NaN if none."""
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return np.nan
    m = re.search(r"\d+(?:[.,]\d+)?", str(v))
    return float(m.group(0).replace(",", ".")) if m else np.nan


def parse_maxspeed(v: object) -> float:
    """km/h from an OSM maxspeed value; NaN when absent or not a limit ('none', 'signals')."""
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return np.nan
    s = str(v).strip().lower()
    if s in ZONE_KMH:
        return float(ZONE_KMH[s])
    vals = [_num(p) for p in s.split(";")]
    vals = [x for x in vals if not math.isnan(x)]
    if not vals:
        return np.nan
    kmh = min(vals)
    return kmh * 1.609344 if "mph" in s else kmh


def oneway_code(oneway: object, highway: str, junction: object) -> int:
    """1 = forward only, -1 = backward only, 0 = both directions."""
    s = str(oneway).strip().lower() if isinstance(oneway, str) else ""
    if s in ("yes", "1", "true"):
        return 1
    if s in ("-1", "reverse"):
        return -1
    if s in ("no", "0", "false", "alternating", "reversible"):
        return 0
    implied = highway in ("motorway", "motorway_link") or str(junction).lower() in ("roundabout", "circular")
    return 1 if implied else 0


def drivable_mask(df: pd.DataFrame) -> np.ndarray:
    """Ways a private car may use (bus-only, private and parking-aisle ways excluded)."""
    hw = df["highway"].astype("string").fillna("")
    ok = hw.isin(list(DRIVABLE)).to_numpy()
    ok = ok & ~df["service"].astype("string").isin(list(EXCLUDED_SERVICE)).fillna(False).to_numpy()
    ok = ok & ~df["area"].astype("string").str.lower().eq("yes").fillna(False).to_numpy()
    access = df["access"].astype("string").str.lower()
    motor = pd.Series(np.full(len(df), "", dtype=object), index=df.index)
    for col in ("vehicle", "motor_vehicle", "motorcar"):  # most specific tag wins
        v = df[col].astype("string").str.lower() if col in df else pd.Series(pd.NA, index=df.index)
        motor = v.where(v.notna(), motor)
    denied = (
        access.isin(list(DENIED_ACCESS)).fillna(False).to_numpy() | motor.isin(["no", "private"]).to_numpy()
    )
    allowed = motor.isin(list(ALLOW)).to_numpy()
    return ok & (~denied | allowed)


def road_attributes(df: pd.DataFrame) -> pd.DataFrame:
    """Per-way simulation attributes (one row per input way, same index)."""
    out = pd.DataFrame(index=df.index)
    hw = df["highway"].astype(str)
    out["highway"] = hw
    out["class_id"] = hw.map(CLASS_ID).fillna(0).astype(int)
    out["link"] = hw.str.endswith("_link")
    out["oneway"] = [oneway_code(o, h, j) for o, h, j in zip(df["oneway"], hw, df["junction"], strict=True)]
    kmh = df["maxspeed"].map(parse_maxspeed)
    default = hw.map(DEFAULT_KMH).fillna(URBAN_KMH)
    out["speed_source"] = np.where(kmh.notna(), "tag", "default")
    out["speed_mps"] = (kmh.fillna(default) / 3.6).round(3)
    lanes = df["lanes"].map(_num)
    fwd, bwd = df["lanes_forward"].map(_num), df["lanes_backward"].map(_num)
    default_dir = np.where(hw.isin(["motorway", "trunk"]), 2, 1)
    one = out["oneway"].to_numpy() != 0
    lf = np.where(
        fwd.notna(), fwd, np.where(lanes.notna(), np.where(one, lanes, np.ceil(lanes / 2)), default_dir)
    )
    lb = np.where(
        bwd.notna(), bwd, np.where(lanes.notna(), np.where(one, 0, np.floor(lanes / 2)), default_dir)
    )
    lb = np.where(one, 0, np.maximum(lb, 1))
    out["lanes_fwd"] = np.maximum(lf, 1).astype(int)
    out["lanes_bwd"] = lb.astype(int)
    out["lanes_estimate"] = (lanes.isna() & fwd.isna()).to_numpy()
    width = df["width"].map(_num)
    est_w = (out["lanes_fwd"] + out["lanes_bwd"]) * LANE_M + 1.0
    out["width_estimate"] = width.isna().to_numpy()
    out["width_m"] = width.fillna(est_w).round(2)
    out["hgv"] = df["hgv"].astype("string").str.lower().map(HGV_CODE).fillna(0).astype(int)
    mw = np.fmin(
        df["maxweight"].map(_num), df["maxweight_hgv"].map(_num) if "maxweight_hgv" in df else np.nan
    )
    out["maxweight_t"] = mw
    out["maxheight_m"] = df["maxheight"].map(_num)
    out["bridge"] = df["bridge"].notna() & ~df["bridge"].astype("string").isin(["no"]).fillna(False)
    out["tunnel"] = df["tunnel"].notna() & ~df["tunnel"].astype("string").isin(["no"]).fillna(False)
    out["layer"] = df["layer"].map(_num).fillna(0).astype(int)
    out["surface"] = df["surface"].astype("string")
    out["name"] = df["name"].astype("string")
    out["ref"] = df["ref"].astype("string")
    return out


MERGE_KEYS = [
    "highway",
    "oneway",
    "speed_mps",
    "lanes_fwd",
    "lanes_bwd",
    "width_m",
    "hgv",
    "maxweight_t",
    "maxheight_m",
    "bridge",
    "tunnel",
    "layer",
    "surface",
    "name",
    "ref",
]


def merge_key(attrs: pd.DataFrame) -> pd.Series:
    """Ways with equal keys may be merged through degree-2 nodes."""
    return pd.util.hash_pandas_object(attrs[MERGE_KEYS].astype(str), index=False)
