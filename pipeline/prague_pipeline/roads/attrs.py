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


NO_FOOT = {"no", "use_sidepath"}
NO_SIDEWALK = {"no", "none", "separate"}  # "separate": mapped as its own way, not beside the carriageway
HAS_SIDEWALK = {"yes", "both", "left", "right"}
SIGNALS_CROSSING = {"traffic_signals"}
MARKED_CROSSING = {"zebra", "marked", "uncontrolled"}


def _col(df: pd.DataFrame, name: str) -> pd.Series:
    """A lower-cased string column; all-missing when the tag column is not in the frame."""
    if name in df:
        return df[name].astype("string").str.lower().str.strip()
    return pd.Series(pd.NA, index=df.index, dtype="string")


def _side_state(v: pd.Series) -> np.ndarray:
    """Per row 1 = a sidewalk, 0 = none, -1 = not said."""
    return np.where(
        v.isin(list(HAS_SIDEWALK)).fillna(False), 1, np.where(v.isin(list(NO_SIDEWALK)).fillna(False), 0, -1)
    )


def foot_no(df: pd.DataFrame) -> np.ndarray:
    """True where people may not walk the road: foot=no / use_sidepath, or a motorroad."""
    return (
        _col(df, "foot").isin(list(NO_FOOT)).fillna(False) | _col(df, "motorroad").eq("yes").fillna(False)
    ).to_numpy()


def sidewalk_side(df: pd.DataFrame) -> np.ndarray:
    """Sidewalks of a way relative to its digitised direction: -1 unknown, 0 none, 1 right only, 2 left only,
    3 both. Sides are only called one-sided when the other is tagged as none."""
    plain, both = _col(df, "sidewalk"), _col(df, "sidewalk_both")
    left, right = _side_state(_col(df, "sidewalk_left")), _side_state(_col(df, "sidewalk_right"))
    # `sidewalk=left/right/both` give a state per side too
    pl, pb = plain.fillna("").to_numpy(), both.fillna("").to_numpy()
    for v, (lv, rv) in {"both": (1, 1), "left": (1, 0), "right": (0, 1)}.items():
        m = (pl == v) | (pb == v) | ((pb == "yes") & (v == "both"))
        left, right = np.where(m & (left < 0), lv, left), np.where(m & (right < 0), rv, right)
    none = np.isin(pl, list(NO_SIDEWALK)) | np.isin(pb, list(NO_SIDEWALK))
    left, right = np.where(none & (left < 0), 0, left), np.where(none & (right < 0), 0, right)
    out = np.full(len(df), -1, dtype=int)
    out[(left == 0) & (right == 0)] = 0
    out[(left == 1) & (right == 1)] = 3
    out[(right == 1) & (left == 0)] = 1
    out[(left == 1) & (right == 0)] = 2
    return out


def flip_side(side: np.ndarray) -> np.ndarray:
    """The sidewalk code seen from the other direction: right only <-> left only."""
    return np.where(side == 1, 2, np.where(side == 2, 1, side))


def crossing_kind(df: pd.DataFrame) -> np.ndarray:
    """0 not a crossing, 1 signalled, 2 marked (zebra, marked, uncontrolled), 3 unmarked or untagged. Only
    footway / path / cycleway ways tagged footway|path|cycleway=crossing count."""
    hw = _col(df, "highway")
    is_x = hw.isin(["footway", "path", "cycleway"]).fillna(False).to_numpy() & np.any(
        [_col(df, k).eq("crossing").fillna(False).to_numpy() for k in ("footway", "path", "cycleway")], axis=0
    )
    c, ref = _col(df, "crossing"), _col(df, "crossing_ref")
    sig = c.isin(list(SIGNALS_CROSSING)).fillna(False).to_numpy()
    marked = (c.isin(list(MARKED_CROSSING)) | ref.eq("zebra")).fillna(False).to_numpy()
    return np.where(is_x, np.where(sig, 1, np.where(marked, 2, 3)), 0).astype(int)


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


TURN_BITS = {"left": 1, "slight_left": 1, "sharp_left": 1, "through": 2, "right": 4, "slight_right": 4}
TURN_BITS |= {"sharp_right": 4, "reverse": 1}
TURN_LANES_MAX = 5  # 3 bits a lane in a u16


def turn_mask(v: object, lanes: int) -> int:
    """`turn:lanes` ("left|through;right") as 3 bits per lane (1 left, 2 straight, 4 right) from the
    innermost lane out; a lane without an arrow gets 0. 0 when there is no tag, or it does not have
    `lanes` lanes (bus lanes and the like: which arrow is whose is unknown)."""
    if not isinstance(v, str):
        return 0
    parts = v.split("|")
    if len(parts) != lanes or lanes > TURN_LANES_MAX:
        return 0
    mask = 0
    for k, part in enumerate(parts):
        for t in part.split(";"):
            mask |= TURN_BITS.get(t.strip(), 0) << (3 * k)
    return mask


def turn_masks(df: pd.DataFrame, out: pd.DataFrame) -> tuple[list[int], list[int]]:
    """Turn-lane masks per way along and against it (`out`: its oneway and lanes)."""
    one = out["oneway"].to_numpy()
    plain, fwd, bwd = _col(df, "turn_lanes"), _col(df, "turn_lanes_forward"), _col(df, "turn_lanes_backward")
    f, b = [], []
    for k in range(len(df)):
        alone = plain.iloc[k] if one[k] else None  # undirected only on a one-way
        tf = fwd.iloc[k] if isinstance(fwd.iloc[k], str) else alone
        f.append(turn_mask(tf, int(out["lanes_fwd"].iloc[k])))
        b.append(turn_mask(bwd.iloc[k], int(out["lanes_bwd"].iloc[k])))
    return f, b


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
    out["roundabout"] = (
        df["junction"].astype("string").str.lower().isin(["roundabout", "circular"]).fillna(False)
    )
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
    out["turn_fwd"], out["turn_bwd"] = turn_masks(df, out)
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
    out["tunnel"], out["passage"] = tunnel_tags(df["tunnel"])
    out["layer"] = df["layer"].map(_num).fillna(0).astype(int)
    out["surface"] = df["surface"].astype("string")
    out["name"] = df["name"].astype("string")
    out["ref"] = df["ref"].astype("string")
    out["foot_no"] = foot_no(df)
    out["sidewalk_side"] = sidewalk_side(df)
    out["crossing_kind"] = crossing_kind(df)
    return out


def tunnel_tags(tag: pd.Series) -> tuple[pd.Series, pd.Series]:
    """(tunnel, passage) of an OSM `tunnel` tag. A passage through a building is at street level, not under
    the ground: read as a tunnel, the street under the Old Town Bridge Tower ended there, so Charles Bridge
    got a parapet across its end and people vanished in the gate (user 2026-12-23)."""
    s = tag.astype("string")
    passage = s.eq("building_passage").fillna(False).astype(bool)
    return tag.notna() & ~s.isin(["no"]).fillna(False).astype(bool) & ~passage, passage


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
    "passage",
    "layer",
    "surface",
    "name",
    "ref",
    "foot_no",
    "sidewalk_side",
]


def merge_key(attrs: pd.DataFrame) -> pd.Series:
    """Ways with equal keys may be merged through degree-2 nodes."""
    return pd.util.hash_pandas_object(attrs[MERGE_KEYS].astype(str), index=False)
