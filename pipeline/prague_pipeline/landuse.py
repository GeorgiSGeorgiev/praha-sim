"""Land-use classes shared by IPR "Současný stav využití území" and OSM (ids are part of the schema).

IPR codes map by longest prefix (e.g. `RPH` cemetery before `RP` park); OSM tags map by ordered rules.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

CLASSES = {
    0: "unknown",
    1: "residential",
    2: "commercial",
    3: "civic",
    4: "education",
    5: "health",
    6: "industrial",
    7: "utility",
    8: "transport",
    9: "railway",
    10: "road",
    11: "pedestrian",
    12: "path",
    13: "parking",
    14: "water",
    15: "park",
    16: "forest",
    17: "trees",
    18: "grass",
    19: "garden",
    20: "allotments",
    21: "cemetery",
    22: "sports",
    23: "farmland",
    24: "orchard_vineyard",
    25: "wetland",
    26: "brownfield",
    27: "construction",
    28: "airport",
    29: "quarry_landfill",
    # (30 was the canopy of far tiles: now a flag, pack/ground.py CANOPY)
    31: "water_mesh",  # only in the packed ground rasters: under a drawn water piece (pack/ground.py)
    32: "vineyard",  # only in the packed ground rasters: OSM landuse=vineyard over IPR's orchard class
    33: "meadow",  # only there: OSM's meadows and natural grassland on IPR's green ground: grass left to grow
    34: "wood_floor",  # only there: green ground under crowns that close (pack/ground.py)
    35: "garden_paved",  # only there: paved ground inside a plot (pack/dtm_ground.py)
}
CLASS_ID = {v: k for k, v in CLASSES.items()}

IPR_PREFIX = {
    "B": "residential",
    "DA": "airport",
    "DL": "airport",
    "DS": "airport",
    "DK": "road",
    "DP": "parking",
    "DZ": "railway",
    "DH": "transport",
    "DO": "transport",
    "DV": "transport",
    "HY": "water",
    "LRO": "forest",
    "LRR": "park",
    "ND": "grass",
    "NM": "wetland",
    "NN": "trees",
    "NZ": "trees",
    "OS": "education",
    "OV": "education",
    "OZ": "health",
    "O": "civic",
    "PL": "farmland",
    "PRZ": "farmland",
    "PT": "quarry_landfill",
    "PO": "quarry_landfill",
    "P": "industrial",
    "RPH": "cemetery",
    "RP": "park",
    "RAP": "park",
    "RV": "park",
    "RS": "sports",
    "RAS": "sports",
    "RAG": "sports",
    "RAZ": "allotments",
    "SSM": "sports",
    "S": "commercial",
    "T": "utility",
    "VPN": "pedestrian",
    "VPP": "path",
    "VC": "path",
    "VPM": "transport",
    "VM": "road",
    "VN": "road",
    "XS": "construction",
    "X": "brownfield",
    "ZA": "garden",
    "ZHB": "garden",  # gardens, playgrounds, unpaved yards in residential blocks (courtyards)
    "ZHV": "garden",  # the same inside facility and production grounds
    "ZSZ": "garden",
    "ZL": "grass",
    "ZS": "orchard_vineyard",
}


def ipr_class(code: object) -> str:
    s = str(code or "").strip().upper()
    for n in range(len(s), 0, -1):
        if s[:n] in IPR_PREFIX:
            return IPR_PREFIX[s[:n]]
    return "unknown"


# (column, values or None for "any value", class) in priority order
OSM_RULES = [
    ("highway", {"pedestrian"}, "pedestrian"),
    ("place", {"square"}, "pedestrian"),
    ("amenity", {"parking"}, "parking"),
    ("amenity", {"grave_yard"}, "cemetery"),
    ("landuse", {"cemetery"}, "cemetery"),
    ("natural", {"water"}, "water"),
    ("water", None, "water"),
    ("waterway", {"riverbank", "dock"}, "water"),
    ("landuse", {"reservoir", "basin"}, "water"),
    ("natural", {"wetland"}, "wetland"),
    ("leisure", {"pitch", "stadium", "sports_centre", "track", "golf_course", "swimming_pool"}, "sports"),
    ("leisure", {"park", "garden", "playground", "dog_park"}, "park"),
    ("landuse", {"recreation_ground"}, "park"),
    ("landuse", {"forest"}, "forest"),
    ("natural", {"wood"}, "forest"),
    ("natural", {"scrub"}, "trees"),
    ("landuse", {"grass", "meadow", "village_green"}, "grass"),
    ("natural", {"grassland", "heath"}, "grass"),
    ("landuse", {"allotments"}, "allotments"),
    ("landuse", {"farmland", "farmyard"}, "farmland"),
    ("landuse", {"orchard", "vineyard"}, "orchard_vineyard"),
    ("amenity", {"school", "university", "college", "kindergarten"}, "education"),
    ("landuse", {"education"}, "education"),
    ("amenity", {"hospital", "clinic"}, "health"),
    ("landuse", {"religious"}, "civic"),
    ("landuse", {"railway"}, "railway"),
    ("landuse", {"construction"}, "construction"),
    ("landuse", {"brownfield"}, "brownfield"),
    ("landuse", {"industrial"}, "industrial"),
    ("landuse", {"commercial", "retail"}, "commercial"),
    ("landuse", {"residential"}, "residential"),
]
OSM_WHERE = (
    "landuse IS NOT NULL OR leisure IS NOT NULL OR natural IS NOT NULL OR water IS NOT NULL "
    "OR waterway IS NOT NULL OR amenity IN ('parking','grave_yard','school','university','college',"
    "'kindergarten','hospital','clinic') OR highway = 'pedestrian' OR place = 'square'"
)


def osm_classes(df: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    """(class name, matched 'key=value') per OSM polygon; ('', '') when no rule applies."""
    cls = np.full(len(df), "", dtype=object)
    tag = np.full(len(df), "", dtype=object)
    for col, values, name in OSM_RULES:
        if col not in df:
            continue
        v = df[col].astype("string")
        hit = v.notna() if values is None else v.isin(list(values))
        hit = hit.fillna(False).to_numpy() & (cls == "")
        cls[hit] = name
        tag[hit] = col + "=" + v[hit].astype(str)
    return cls, tag
