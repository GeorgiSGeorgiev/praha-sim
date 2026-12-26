"""POI categories (ids are part of the schema) and de-duplication for 08_pois.

A POI is an OSM node or a tagged polygon (taken at its representative point). Duplicates merge when
a node lies inside a polygon of the same category, or when same-category features share a name
within MERGE_M (PT_MERGE_M for stops, whose platforms and stop positions are separate features).
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

# (id, category, [(column, values or None = any value)]) in priority order
CATEGORIES = [
    (
        1,
        "pt_stop",
        [
            ("railway", {"tram_stop", "station", "halt", "subway_entrance"}),
            ("highway", {"bus_stop"}),
            ("public_transport", {"platform", "station"}),
        ],
    ),
    (2, "education", [("amenity", {"school", "kindergarten", "college", "university", "childcare"})]),
    (
        3,
        "health",
        [
            ("amenity", {"hospital", "clinic", "doctors", "dentist"}),
            ("healthcare", {"hospital", "clinic", "doctor", "dentist", "centre"}),
        ],
    ),
    (4, "pharmacy", [("amenity", {"pharmacy"}), ("healthcare", {"pharmacy"})]),
    (5, "police", [("amenity", {"police"})]),
    (6, "fire_station", [("amenity", {"fire_station"})]),
    (7, "ambulance", [("emergency", {"ambulance_station"})]),
    (
        8,
        "government",
        [("amenity", {"townhall", "courthouse", "embassy"}), ("office", {"government", "diplomatic"})],
    ),
    (9, "post", [("amenity", {"post_office"})]),
    (10, "social", [("amenity", {"social_facility", "community_centre", "nursing_home"})]),
    (11, "worship", [("amenity", {"place_of_worship"})]),
    (
        12,
        "culture",
        [
            ("amenity", {"theatre", "cinema", "arts_centre", "library", "concert_hall"}),
            ("tourism", {"museum", "gallery"}),
        ],
    ),
    (13, "attraction", [("tourism", {"attraction", "viewpoint", "zoo", "theme_park", "aquarium"})]),
    (14, "lodging", [("tourism", {"hotel", "hostel", "guest_house", "apartment", "motel"})]),
    (
        15,
        "food_drink",
        [("amenity", {"restaurant", "cafe", "bar", "pub", "fast_food", "biergarten", "ice_cream"})],
    ),
    (
        16,
        "shop_food",
        [
            (
                "shop",
                {
                    "supermarket",
                    "convenience",
                    "bakery",
                    "butcher",
                    "greengrocer",
                    "deli",
                    "alcohol",
                    "beverages",
                },
            )
        ],
    ),
    (17, "shop", [("shop", None)]),
    (18, "pool", [("leisure", {"swimming_pool", "water_park"}), ("sport", {"swimming"})]),
    (19, "sports", [("leisure", {"sports_centre", "stadium", "fitness_centre", "sports_hall", "ice_rink"})]),
    (20, "fuel", [("amenity", {"fuel", "charging_station"})]),
    (21, "bank", [("amenity", {"bank", "atm"})]),
    # M3: utilities (power, water, waste) and sports pitches (courts and fields, mostly areas)
    (
        22,
        "utility",
        [
            ("power", {"substation", "plant"}),
            ("man_made", {"water_works", "wastewater_plant", "water_tower", "reservoir_covered"}),
            ("amenity", {"waste_transfer_station"}),  # not street recycling bins: they would snap to houses
        ],
    ),
    (23, "pitch", [("leisure", {"pitch", "track"})]),
    # M9: any other office. Only says what a building is used for: without its name, and not in the search
    (24, "office", [("office", None)]),
]
CATEGORY_ID = {name: cid for cid, name, _ in CATEGORIES}
MERGE_M = 30.0
PT_MERGE_M = 80.0
WHERE = (
    "amenity IS NOT NULL OR shop IS NOT NULL OR tourism IS NOT NULL OR healthcare IS NOT NULL "
    "OR leisure IN ('swimming_pool','water_park','sports_centre','stadium','fitness_centre','sports_hall',"
    "'ice_rink','pitch','track') OR sport = 'swimming' "
    "OR (office IS NOT NULL AND office NOT IN ('no','vacant')) OR power IN ('substation','plant') "
    "OR man_made IN ('water_works','wastewater_plant','water_tower','reservoir_covered') "
    "OR emergency = 'ambulance_station' OR public_transport IN ('platform','station') "
    "OR railway IN ('tram_stop','station','halt','subway_entrance') OR highway = 'bus_stop'"
)


def classify(df: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    """(category, subtype 'key=value') per row; '' when no category applies."""
    cat = np.full(len(df), "", dtype=object)
    sub = np.full(len(df), "", dtype=object)
    for _, name, rules in CATEGORIES:
        for col, values in rules:
            if col not in df:
                continue
            v = df[col].astype("string")
            hit = (v.notna() if values is None else v.isin(list(values))).fillna(False).to_numpy() & (
                cat == ""
            )
            cat[hit] = name
            sub[hit] = col + "=" + v[hit].astype(str)
    return cat, sub


def _find(parent: np.ndarray, i: int) -> int:
    while parent[i] != i:
        parent[i] = parent[parent[i]]
        i = parent[i]
    return i


def dedupe(points: np.ndarray, polys: np.ndarray, category: np.ndarray, name: np.ndarray, key: np.ndarray):
    """Cluster duplicate POIs. `points` are representative points; `polys` the source polygon or None.
    Returns the cluster representative index per row (the row with the smallest key in its cluster,
    preferring polygons)."""
    n = len(points)
    parent = np.arange(n)

    def union(a: int, b: int) -> None:
        ra, rb = _find(parent, a), _find(parent, b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)

    is_poly = np.array([p is not None for p in polys])
    if is_poly.any():  # a node inside a polygon of the same category
        pidx = np.flatnonzero(is_poly)
        tree = shapely.STRtree(np.asarray(polys[pidx], dtype=object))
        pi, pj = tree.query(points, predicate="within")
        for i, j in zip(pi, pidx[pj], strict=True):
            if i != j and category[i] == category[j]:
                union(i, j)
    named = np.flatnonzero(pd.Series(name).notna().to_numpy() & (pd.Series(name).astype(str) != ""))
    tree = shapely.STRtree(points[named])
    radius = np.where(category[named] == "pt_stop", PT_MERGE_M, MERGE_M)
    ai, bj = tree.query(shapely.buffer(points[named], radius), predicate="intersects")
    for a, b in zip(named[ai], named[bj], strict=True):
        if a != b and category[a] == category[b] and name[a] == name[b]:
            union(a, b)
    root = np.array([_find(parent, i) for i in range(n)])
    # representative: polygon first, then the smallest key
    order = np.lexsort((key, ~is_poly))
    rep = {}
    for i in order:
        rep.setdefault(root[i], i)
    return np.array([rep[r] for r in root])
