"""Building use classes for rendering and lenses (ids are part of the tile schema).

Primary source: RÚIAN `ZpusobVyuziti` (CE_ZPUSOB_VYUZITI_OBJEKTU) of the building's primary SO;
fallbacks: the OSM `building` tag, the residential flag from 03_buildings, then the places inside (08).
Code 19 ("jiná stavba", another building) says nothing: such a building is asked for like one without a code.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

USE_CLASSES = {
    0: "unknown",  # nothing is recorded, neither its use nor flats nor a place inside
    1: "residential",
    2: "commercial",  # shops, offices, lodging
    3: "civic",  # public amenities, assembly, education, health, culture, worship
    4: "industrial",  # production, storage, technical infrastructure, agriculture
    5: "transport",  # transport buildings, garages
    6: "mixed",
    7: "other",  # no longer given (M9): it says nothing
}

RUIAN_USE = {
    1: 4, 2: 4, 3: 1, 4: 4, 5: 3, 6: 1, 7: 1, 8: 1, 9: 3, 10: 2, 11: 2, 12: 4, 13: 4, 14: 2,
    15: 3, 16: 4, 17: 5, 18: 5, 20: 6, 21: 4, 22: 4, 23: 4, 24: 4, 25: 4, 26: 4, 27: 4,
    28: 4, 29: 4, 30: 4,
}  # fmt: skip

OSM_USE = {
    **dict.fromkeys(["apartments", "house", "residential", "detached", "terrace", "dormitory"], 1),
    **dict.fromkeys(["commercial", "retail", "office", "hotel", "supermarket", "kiosk"], 2),
    **dict.fromkeys(
        [
            "church", "cathedral", "chapel", "synagogue", "mosque", "religious", "civic", "public",
            "government", "school", "university", "college", "kindergarten", "hospital", "museum",
            "theatre", "sports_hall", "stadium", "townhall", "library",
        ],
        3,
    ),
    **dict.fromkeys(["industrial", "warehouse", "manufacture", "service", "transformer_tower"], 4),
    **dict.fromkeys(["garage", "garages", "train_station", "transportation", "parking", "hangar"], 5),
}  # fmt: skip


def building_use_class(
    use_code: pd.Series, osm_building: pd.Series | None, residential: pd.Series
) -> np.ndarray:
    code = pd.to_numeric(use_code, errors="coerce")
    out = code.map(RUIAN_USE).to_numpy(dtype=float)
    if osm_building is not None:
        tag = osm_building.astype("string").str.lower().map(OSM_USE).to_numpy(dtype=float, na_value=np.nan)
        out = np.where(np.isnan(out), tag, out)
    res = residential.fillna(False).to_numpy(dtype=bool)
    out = np.where(np.isnan(out) & res, 1, out)
    return np.nan_to_num(out, nan=0).astype(np.uint8)


# Use class a place gives a building whose own records say nothing (RÚIAN use missing, OSM
# building=yes): the sights, churches and offices mapped inside it (round 8, user item 6: the New
# Town Hall showed "unknown use" with its tower and exhibitions inside).
PLACE_USE = {
    **dict.fromkeys(
        ["education", "health", "police", "fire_station", "ambulance", "government", "culture",
         "worship", "attraction", "social", "sports", "pool", "post"],
        3,
    ),
    **dict.fromkeys(["pharmacy", "bank", "food_drink", "lodging", "shop", "shop_food", "fuel", "office"], 2),
}  # fmt: skip
VAGUE_CODE = 19
SIGHT_CATEGORIES = ("attraction", "culture", "worship")


def use_from_places(
    use_class: np.ndarray, building_id: np.ndarray, pois: pd.DataFrame
) -> tuple[np.ndarray, np.ndarray]:
    """Fill unknown (0) use classes from the places inside each building.

    `pois` needs building_id and category (names as in pois.CATEGORIES). The class most places
    vote for wins, except that a sight, a church or a museum inside makes the building civic. Returns
    the new classes and a mask of the buildings that took a sight's use (for the stage log).
    """
    out = np.asarray(use_class, dtype=np.uint8).copy()
    sub = pois[pois["building_id"].notna() & pois["category"].isin(list(PLACE_USE))]
    if not len(sub):
        return out, np.zeros(len(out), dtype=bool)
    votes = (
        pd.DataFrame({"b": sub["building_id"].astype("int64"), "c": sub["category"].map(PLACE_USE)})
        .groupby(["b", "c"])
        .size()
        .unstack(fill_value=0)
    )
    best = votes.idxmax(axis=1)
    sights = set(sub.loc[sub["category"].isin(SIGHT_CATEGORIES), "building_id"].astype("int64"))
    best[best.index.isin(list(sights))] = 3  # a sight inside settles it: the shops serve its visitors
    ids = pd.Series(np.asarray(building_id, dtype=np.int64))
    new = ids.map(best).to_numpy()
    fill = (out == 0) & ~pd.isna(new)
    out[fill] = new[fill].astype(np.uint8)
    return out, fill & ids.isin(sights).to_numpy()


def with_homes(
    use_class: np.ndarray, use_code: pd.Series, homes: np.ndarray, pois: pd.DataFrame, ids
) -> np.ndarray:
    """A building the registry calls "another building", with flats and something else in it, is mixed (6)."""
    out = np.asarray(use_class, dtype=np.uint8).copy()
    vague = (pd.to_numeric(use_code, errors="coerce") == VAGUE_CODE).to_numpy()
    work = pois.loc[pois["building_id"].notna() & pois["category"].isin(list(PLACE_USE)), "building_id"]
    busy = np.isin(np.asarray(ids, dtype=np.int64), work.astype("int64").to_numpy())
    homes = np.asarray(homes, dtype=bool)
    out[vague & homes & (busy | np.isin(out, [2, 3, 4, 5]))] = 6
    return out


def use_classes(b: pd.DataFrame, pois: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    """The use class of every building from all that is known, and which took a sight's use. `b`: building_id,
    use_code, osm_building, residential."""
    use = building_use_class(b["use_code"], b.get("osm_building"), b["residential"])
    use, sights = use_from_places(use, b["building_id"].to_numpy(), pois)
    homes = b["residential"].fillna(False).to_numpy(dtype=bool)
    return with_homes(use, b["use_code"], homes, pois, b["building_id"].to_numpy()), sights
