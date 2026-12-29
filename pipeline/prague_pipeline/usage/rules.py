"""The rules that say what a building is (user, 2026-12-29). Pure functions over evidence.py's evidence.

"Not recorded" is no evidence for or against a home. The building's own record or tag decides first;
without one it is technical only if signs of two independent families agree and nothing speaks strongly
for a home. What stays open is "uncertain" and keeps the look it has. Turning a home into a tank is the
worse mistake.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

UNCERTAIN, HOME, TECHNICAL, OUTBUILDING, OTHER = 0, 1, 2, 3, 4
CLASSES = {
    UNCERTAIN: "uncertain",
    HOME: "home",
    TECHNICAL: "technical",
    OUTBUILDING: "outbuilding",  # garage, shed or workshop beside a house
    OTHER: "other",  # offices, schools, shops: a recorded use that is neither
}
CLASS_ID = {v: k for k, v in CLASSES.items()}
KINDS = ("", "tank", "silo", "chimney", "hall", "substation", "tower", "structure")
CONFIDENCE = ("low", "medium", "high")

# What the evidence frame may say, by the family it belongs to: two signs of one family are one sign.
TECH_SIGNS = {
    "site_plant": "site",  # inside a mapped plant, depot, substation or waterworks
    "site_works": "site",  # inside an industrial area
    "round": "form",
    "lobes": "form",  # two or more round parts joined into one outline
    "twins": "form",
    "tall_storeys": "size",  # no floors that fit its height
    "one_hall": "size",  # one storey, high and large
    "vast": "size",
    "slender": "size",
    "tag_near": "tag",  # a technical object is mapped on a part of it
}
HOME_STRONG = {"number", "floors_ruian", "part_of_home"}
HOME_SIGNS = {
    "number": 3.0,  # has a house number in the registry
    "floors_ruian": 2.0,
    "part_of_home": 2.0,  # shares a long wall with a known home
    "home_land": 1.0,  # stands on residential land
    "home_neighbours": 1.0,
    "house_shape": 1.0,  # the size, height and roof of a house
    "garden": 0.5,
}
HOME_MIN = 2.5
HOME_VETO = 1.5  # this much evidence for a home forbids "technical" without a tag of its own


def families(row: dict) -> set[str]:
    return {f for s, f in TECH_SIGNS.items() if row.get(s)}


def home_score(e: pd.DataFrame) -> np.ndarray:
    return sum((e[s].to_numpy(dtype=bool) * w for s, w in HOME_SIGNS.items()), np.zeros(len(e)))


def tech_families(e: pd.DataFrame) -> np.ndarray:
    n = np.zeros(len(e), dtype=int)
    for fam in sorted(set(TECH_SIGNS.values())):
        n += np.any([e[s].to_numpy(dtype=bool) for s, f in TECH_SIGNS.items() if f == fam], axis=0)
    return n


def reasons(e: pd.DataFrame) -> list[str]:
    cols = ["record", "tag", *TECH_SIGNS, *HOME_SIGNS, "small", "by_house"]
    m = e[cols].to_numpy(dtype=bool)
    return [";".join(c for c, on in zip(cols, r, strict=True) if on) for r in m]


def decide(e: pd.DataFrame) -> pd.DataFrame:
    """class, kind, confidence (0 low, 1 medium, 2 high), estimated and reasons per building."""
    n = len(e)
    cls = np.full(n, UNCERTAIN)
    conf = np.zeros(n, dtype=int)
    rec = e["recorded"].to_numpy()  # class from the building's own record or tag, -1 without one
    known = rec >= 0
    cls[known], conf[known] = rec[known], 2
    open_ = ~known

    home = home_score(e)
    fams = tech_families(e)
    strong = np.any([e[s].to_numpy(dtype=bool) for s in HOME_STRONG], axis=0)

    tech = open_ & (fams >= 2) & ~strong & (home < HOME_VETO)
    # a row of small equal boxes is a row of garages, whoever's land it stands on; not so in a waterworks
    low = e["small"].to_numpy(bool)
    boxes = open_ & low & e["twins"].to_numpy(bool) & ~e["round"].to_numpy(bool) & ~strong
    boxes &= ~e["site_plant"].to_numpy(bool) & ~e["tag_near"].to_numpy(bool)
    tech &= ~boxes
    cls[tech] = TECHNICAL
    conf[tech] = np.where(fams[tech] >= 3, 2, 1)
    small = open_ & ~tech & low & e["by_house"].to_numpy(bool)
    small &= ~e["number"].to_numpy(bool) & ~e["floors_ruian"].to_numpy(bool)
    small |= boxes
    cls[small] = OUTBUILDING
    # (what shares a wall with a home may as well be its porch or a room: named so, but its look stays)
    conf[small] = np.where(e["part_of_home"].to_numpy(bool)[small], 0, 1)
    house = open_ & ~tech & ~small & (home >= HOME_MIN) & (fams == 0)
    cls[house] = HOME
    conf[house] = np.where(e["number"].to_numpy(bool)[house], 2, 1)
    kind = np.where(cls == TECHNICAL, kinds(e), "")
    return pd.DataFrame(
        {
            "class_id": cls,
            "class": [CLASSES[c] for c in cls],
            "kind": kind,
            "look": looks(e, cls, kind, conf),
            "confidence": [CONFIDENCE[c] for c in conf],
            "estimated": open_ & (cls != UNCERTAIN),
            "home_score": home,
            "tech_families": fams,
            "reasons": reasons(e),
        },
        index=e.index,
    )


def looks(e: pd.DataFrame, cls: np.ndarray, kind: np.ndarray, conf: np.ndarray) -> np.ndarray:
    """The clear cases that get walls of their own instead of the era's: `blank` (a tank, a silo, a mast),
    `hall` (gates, a high strip of windows), `shed` (a door). Everything else keeps the era's windows: an
    office or a laboratory in a plant, a mill of several floors, an annex of a house."""
    out = np.full(len(e), "", dtype=object)
    sig = {c: e[c].to_numpy(dtype=bool) for c in ("one_hall", "tall_storeys", "number", "floors_ruian")}
    known = e["recorded"].to_numpy() >= 0
    tech = (cls == TECHNICAL) & (conf > 0)
    out[tech & np.isin(kind, ["tank", "silo", "chimney"])] = "blank"
    # (a recorded tower may be the Old Town water tower: it has windows)
    out[tech & (kind == "tower") & e["slender"].to_numpy(bool) & ~known] = "blank"
    one = sig["one_hall"] | sig["tall_storeys"]
    out[tech & ~known & np.isin(kind, ["hall", "structure"]) & one] = "hall"
    # with a record: only what the map itself calls a hall or warehouse, with no sign of people at home there
    own = known & e["tag"].to_numpy(bool) & (kind == "hall") & sig["one_hall"]
    out[tech & own & ~sig["number"] & ~e["part_of_home"].to_numpy(bool)] = "hall"
    box = (e["area"].to_numpy() <= 150) & (e["height"].to_numpy() <= 6.0) & ~sig["number"]
    out[tech & np.isin(kind, ["substation", "structure"]) & box] = "shed"
    side = (cls == OUTBUILDING) & (conf > 0) & e["small"].to_numpy(bool) & ~sig["number"]
    # (without a record only a low box: at 5 m it may be a small house)
    low = known | (e["height"].to_numpy() <= SHED_MAX_M)
    out[side & low & ~e["part_of_home"].to_numpy(bool)] = "shed"
    return out


SHED_MAX_M = 4.5
LOOK_OF_KIND = {"tank": "blank", "silo": "blank", "chimney": "blank", "tower": "blank", "hall": "hall"}


def kinds(e: pd.DataFrame) -> np.ndarray:
    """Which sort of technical structure: from its tag, else from its form."""
    out = np.full(len(e), "structure", dtype=object)
    area, h = e["area"].to_numpy(), e["height"].to_numpy()
    out[area >= 250] = "hall"
    rnd = e["round"].to_numpy(bool)
    out[rnd] = np.where(h[rnd] > 1.6 * 2 * np.sqrt(area[rnd] / np.pi), "silo", "tank")
    out[e["lobes"].to_numpy(bool)] = "tank"
    out[e["slender"].to_numpy(bool)] = "tower"
    tag = e["tag_kind"].to_numpy(dtype=object)
    has = np.array([isinstance(t, str) and t != "" for t in tag])
    out[has] = tag[has]
    return out
