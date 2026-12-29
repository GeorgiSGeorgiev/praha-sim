"""What is known of each building that tells a home from a technical structure (rules.py reads it).

One row per building of 03_buildings. `hide` blanks the use of chosen buildings, to see whether the rules find
it again (audit.py): their neighbours keep theirs.
"""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from ..era.adjacency import shared_walls
from ..era.features import best_floors
from ..pack.classes import OSM_USE, RUIAN_USE, VAGUE_CODE, use_from_places
from . import rules as R

HOME_CODES = {3, 6, 7, 8}  # RÚIAN: mixed with flats, block of flats, family house, cottage
GARAGE_CODES = {18}
TECH_CODES = {k for k, v in RUIAN_USE.items() if v == 4}
HOME_TAGS = {k for k, v in OSM_USE.items() if v == 1} | {"semidetached_house", "bungalow", "cabin"}
SHED_TAGS = {"garage", "garages", "carport", "shed", "hut", "greenhouse"}
TECH_TAGS = {
    "industrial": "hall", "warehouse": "hall", "manufacture": "hall", "hangar": "hall", "silo": "silo",
    "storage_tank": "tank", "digester": "tank", "transformer_tower": "tower", "tech_cab": "structure",
    "service": "structure",
}  # fmt: skip
ROUND_MIN = 0.93  # 4 pi area / perimeter^2; a square has 0.785, an octagon 0.948
ROUND_CORNERS = 9
TWIN_R, TWIN_MIN = 80.0, 2
NEAR_R = 60.0
SMALL_M2, SMALL_H = 60.0, 5.5
VAST_M2 = 2500.0
STOREY_MAX = 6.5
HALL_M2, HALL_H = 500.0, 5.5
FIXED = (
    "round", "lobes", "twins", "slender", "tall_storeys", "one_hall", "vast", "site_plant", "site_works",
    "home_land", "garden",
)  # fmt: skip
PITCHED = ["gabled", "hipped", "mansard", "complex", "pyramidal"]


def _num(b: pd.DataFrame, c: str) -> np.ndarray:
    return pd.to_numeric(b[c], errors="coerce").to_numpy(dtype=float, na_value=np.nan)


def recorded(b: pd.DataFrame, pois: pd.DataFrame, tag_kind: np.ndarray) -> np.ndarray:
    """The class the building's own records give (-1: none)."""
    code = _num(b, "use_code")
    tag = b["osm_building"].astype("string").str.lower().fillna("").to_numpy(dtype=object)
    out = np.full(len(b), -1)
    use = pd.Series(code).map(RUIAN_USE).to_numpy(dtype=float)
    by_tag = pd.Series(tag).map(OSM_USE).to_numpy(dtype=float)
    out[np.isin(by_tag, [2, 3, 5])] = R.OTHER
    out[np.isin(tag, list(TECH_TAGS)) | (tag_kind != "")] = R.TECHNICAL
    out[np.isin(tag, list(SHED_TAGS))] = R.OUTBUILDING
    out[np.isin(use, [2, 3, 5])] = R.OTHER
    # (a school or an office in a former factory: the map's own word for it beats an old industrial record)
    out[np.isin(code, list(TECH_CODES)) & ~np.isin(by_tag, [2, 3, 5])] = R.TECHNICAL
    out[np.isin(code, list(GARAGE_CODES))] = R.OUTBUILDING
    places, _ = use_from_places(np.zeros(len(b), dtype=np.uint8), b["building_id"].to_numpy(), pois)
    out[(out < 0) & (places > 0)] = R.OTHER
    # flats are the strongest record of all: a works flat, a mill turned into lofts, a tenement tagged "yes"
    homes = np.isin(code, list(HOME_CODES)) | np.isin(tag, list(HOME_TAGS)) | (_num(b, "flats") > 0)
    out[homes] = R.HOME
    return out


def _within(tree_geoms: np.ndarray, pts: np.ndarray) -> np.ndarray:
    hit = np.zeros(len(pts), dtype=bool)
    if len(tree_geoms):
        hit[shapely.STRtree(tree_geoms).query(pts, predicate="within")[0]] = True
    return hit


def objects_on(fp: np.ndarray, things: gpd.GeoDataFrame) -> tuple[np.ndarray, np.ndarray]:
    """(kind of the technical object the building is itself, whether one is mapped on a part of it)."""
    own = np.full(len(fp), "", dtype=object)
    near = np.zeros(len(fp), dtype=bool)
    ob = things[things["role"] == "object"]
    g, kind = ob.geometry.to_numpy(), ob["kind"].to_numpy(dtype=object)
    oi, bi = shapely.STRtree(fp).query(g, predicate="intersects")
    area = shapely.area(fp)
    for o, i in zip(oi, bi, strict=True):
        a = shapely.area(g[o])
        both = shapely.area(shapely.intersection(g[o], fp[i])) if a else 0.0
        if a and both > 0.6 * a and both > 0.6 * area[i]:
            own[i] = own[i] or kind[o]
        elif not a and kind[o] == "chimney" and area[i] < 80:
            own[i] = own[i] or kind[o]
        elif not a and kind[o] in ("tank", "silo") and _round(fp[i : i + 1])[0]:
            own[i] = own[i] or kind[o]
        elif kind[o] in ("tank", "silo") and (both > 0.3 * area[i] or not a):
            near[i] = True
    return own, near


def _round(fp: np.ndarray) -> np.ndarray:
    perim = np.maximum(shapely.length(shapely.boundary(fp)), 1e-6)
    compact = 4 * np.pi * shapely.area(fp) / perim**2
    corners = shapely.get_num_coordinates(shapely.simplify(shapely.convex_hull(fp), 0.1)) - 1
    return (compact >= ROUND_MIN) & (corners >= ROUND_CORNERS)


LOBE_NECKS = (2.0, 3.5, 5.0, 6.5, 8.0)  # how much is taken off all round before joined tanks fall apart (m)


def _lobes(fp: np.ndarray, area: np.ndarray) -> np.ndarray:
    """Outlines made of two or more round parts: tanks mapped as one building with what joins them."""
    out = np.zeros(len(fp), dtype=bool)
    cand = np.flatnonzero(area > 150)
    for d in LOBE_NECKS:
        core = shapely.buffer(fp[cand], -d)
        parts, k = shapely.get_parts(core, return_index=True)
        a = shapely.area(parts)
        keep = a > 3
        parts, k, a = parts[keep], k[keep], a[keep]
        rnd = _round(parts)
        whole = shapely.area(shapely.buffer(parts, d))  # the part as it was before
        n = np.bincount(k[rnd], minlength=len(cand))
        share = np.bincount(k[rnd], weights=whole[rnd], minlength=len(cand)) / area[cand]
        out[cand[(n >= 2) & (share >= 0.7)]] = True
    return out


def _pairs(xy: np.ndarray, r: float) -> np.ndarray:
    """(i, j), i < j: the points within `r` of each other."""
    pts = shapely.points(xy)
    i, j = shapely.STRtree(pts).query(pts, predicate="dwithin", distance=r)
    return np.column_stack([i, j])[i < j]


def _twins(xy: np.ndarray, area: np.ndarray, h: np.ndarray, compact: np.ndarray) -> np.ndarray:
    """At least TWIN_MIN others of the same size, height and outline close by."""
    n = np.zeros(len(xy), dtype=int)
    p = _pairs(xy, TWIN_R)
    i, j = p[:, 0], p[:, 1]
    same = np.abs(area[i] - area[j]) < 0.04 * np.maximum(area[i], area[j])
    same &= (np.abs(h[i] - h[j]) < 1.0) & (np.abs(compact[i] - compact[j]) < 0.02) & (area[i] > 20)
    np.add.at(n, i[same], 1)
    np.add.at(n, j[same], 1)
    return n >= TWIN_MIN


def fixed(b: gpd.GeoDataFrame, things: gpd.GeoDataFrame, land: gpd.GeoDataFrame) -> dict:
    """The evidence that does not depend on anybody's recorded use: form, size, site, walls."""
    fp = b.geometry.to_numpy()
    area = shapely.area(fp)
    perim = np.maximum(shapely.length(shapely.boundary(fp)), 1e-6)
    compact = 4 * np.pi * area / perim**2
    rep = shapely.point_on_surface(fp)
    ridge, eave = _num(b, "ridge_h"), _num(b, "eave_h")
    own, near = objects_on(fp, things)
    floors = best_floors(b)
    pairs = shared_walls(fp)
    site = things[things["role"] == "site"]
    code = land["ipr_code"].astype("string").str.upper().fillna("")
    ground = land.geometry.to_numpy()

    def on(prefixes: tuple[str, ...]) -> np.ndarray:
        return _within(ground[code.str.startswith(prefixes).to_numpy()], rep)

    xy = np.column_stack([shapely.get_x(rep), shapely.get_y(rep)])
    rnd = _round(fp)
    # (the eave of a stepped roof is that of its lowest part: 6.6 m on tanks of 17 m)
    pitched = b["roof_shape_name"].isin(PITCHED).to_numpy()
    body = np.maximum(eave, ridge - np.where(pitched, 5.0, 0.0))
    return {
        "fp": fp, "xy": xy, "area": area, "perim": perim, "height": ridge, "eave": eave, "pairs": pairs,
        "own": own,
        "tag_near": near, "near": _pairs(xy, NEAR_R), "round": rnd & (area > 12), 
        "twins": _twins(xy, area, ridge, compact),
        "lobes": _lobes(fp, area),
        "slender": (ridge > 15) & (ridge > 4 * np.sqrt(area)),
        "tall_storeys": (body > 8) & (body / np.where(floors >= 1, floors, np.nan) > STOREY_MAX),
        "one_hall": (area >= HALL_M2) & (floors == 1) & (body >= HALL_H),
        "vast": (area > VAST_M2) & (ridge < 20),
        "site_plant": _within(site[site["kind"] == "plant"].geometry.to_numpy(), rep) | on(("T",)),
        "site_works": _within(site[site["kind"] == "works"].geometry.to_numpy(), rep) | on(("P", "DZ", "DV")),
        "home_land": on(("B",)),
        "garden": on(("ZA", "ZH", "ZS")),
    }  # fmt: skip


def frame(b: gpd.GeoDataFrame, fx: dict, pois: pd.DataFrame, hide=None, blind: bool = False) -> pd.DataFrame:
    """The evidence of every building. `hide`: mask of buildings whose recorded use is blanked; `blind`: with
    all else the registry says of them (number, floors), as most buildings without a use have no record."""
    n = len(b)
    hide = np.zeros(n, dtype=bool) if hide is None else hide
    rec_all = recorded(b, pois, fx["own"])
    rec = np.where(hide, -1, rec_all)
    reg = ~(hide & blind)
    area, ridge = fx["area"], fx["height"]
    homes = rec == R.HOME

    # neighbours whose use is known: the share of homes among them, and a long wall shared with one
    pairs = fx["pairs"]
    i, j = pairs["i"].to_numpy(dtype=int), pairs["j"].to_numpy(dtype=int)
    long = pairs["shared_m"].to_numpy() >= np.minimum(4.0, 0.2 * fx["perim"][i])
    part = np.zeros(n, dtype=bool)
    part[i[long & homes[j]]] = True
    p = fx["near"]
    known, at_home = np.zeros(n), np.zeros(n)
    for a, c in ((p[:, 0], p[:, 1]), (p[:, 1], p[:, 0])):
        np.add.at(known, a, rec[c] >= 0)
        np.add.at(at_home, a, homes[c])
    share = at_home / np.maximum(known, 1)

    shape = b["roof_shape_name"].astype("string").fillna("").to_numpy(dtype=object)
    pitched = np.isin(shape, PITCHED)
    tag = b["osm_building"].astype("string").str.lower().fillna("")
    tag_kind = np.where(fx["own"] != "", fx["own"], tag.map(TECH_TAGS).fillna("").to_numpy(dtype=object))
    code = _num(b, "use_code")
    e = pd.DataFrame(
        {
            "building_id": b["building_id"].to_numpy(),
            "recorded": rec,
            "area": area,
            "height": ridge,
            "record": (rec >= 0) & ~np.isnan(code) & (code != VAGUE_CODE),
            "tag": (rec == R.TECHNICAL) & (tag_kind != ""),
            "tag_kind": np.where(hide, "", tag_kind),
            "number": reg & np.isin(_num(b, "so_type_code"), [1, 2]),
            "floors_ruian": reg & (_num(b, "floors_ruian") >= 1),
            "part_of_home": part,
            "home_neighbours": (known >= 3) & (share >= 0.6),
            "house_shape": (area >= 45) & (area <= 450) & (ridge >= 4) & (ridge <= 16) & pitched,
            "small": (area <= SMALL_M2) & (ridge <= SMALL_H),
            "by_house": (at_home >= 1) & (fx["home_land"] | fx["garden"] | (share >= 0.5)),
        }
    )
    for c in FIXED:
        e[c] = fx[c]
    e["tag_near"] = fx["tag_near"] & ~hide
    return e
