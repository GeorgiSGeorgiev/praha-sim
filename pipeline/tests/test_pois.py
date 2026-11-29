import importlib

import geopandas as gpd
import numpy as np
import pandas as pd
from shapely.geometry import Point, box

from prague_pipeline.ids import stable_ids
from prague_pipeline.pois import CATEGORIES, classify, dedupe

s08 = importlib.import_module("prague_pipeline.stages.08_pois")


def test_category_priority_and_subtype():
    df = pd.DataFrame(
        {
            "amenity": ["school", "pharmacy", None, "restaurant", None, None],
            "shop": [None, None, "supermarket", None, "clothes", None],
            "highway": [None, None, None, None, None, "bus_stop"],
            "healthcare": [None, "pharmacy", None, None, None, None],
        }
    )
    cat, sub = classify(df)
    assert cat.tolist() == ["education", "pharmacy", "shop_food", "food_drink", "shop", "pt_stop"]
    assert sub[0] == "amenity=school" and sub[4] == "shop=clothes"
    ids = [c for c, _, _ in CATEGORIES]
    assert len(set(ids)) == len(ids) and min(ids) == 1


def test_dedupe_rules():
    pts = np.array(
        [Point(5, 5), Point(50, 0), Point(70, 0), Point(200, 0), Point(250, 0), Point(5, 6), Point(5, 6)]
    )
    polys = np.array([box(0, 0, 10, 10), None, None, None, None, None, None], dtype=object)
    cat = np.array(["education", "food_drink", "food_drink", "pt_stop", "pt_stop", "education", "shop"])
    name = np.array(["ZŠ", "Café", "Café", "Muzeum", "Muzeum", None, None], dtype=object)
    key = np.array(["w1", "n2", "n3", "n4", "n5", "n6", "n7"])
    rep = dedupe(pts, polys, cat, name, key)
    assert rep[5] == 0  # school node inside the school polygon joins it (polygon is the representative)
    assert rep[6] == 6  # a shop inside the school polygon is a different POI
    assert rep[1] == rep[2] == 1  # same name, 20 m apart
    assert rep[3] == rep[4] == 3  # stop platforms 50 m apart (stop radius is larger)
    far = dedupe(
        np.array([Point(0, 0), Point(100, 0)]),
        np.array([None, None]),
        np.array(["shop", "shop"]),
        np.array(["A", "A"], dtype=object),
        np.array(["n1", "n2"]),
    )
    assert far.tolist() == [0, 1]


def test_merge_keeps_names_and_lists_merged_ids():
    c = gpd.GeoDataFrame(
        {
            "osm_id": ["w1", "n6"],
            "category": ["education", "education"],
            "subtype": ["amenity=school", "amenity=school"],
            "name": [None, "ZŠ Vodičkova"],
            "wikidata": [None, "Q1"],
            "operator": [None, None],
            "access": [None, None],
            "source_geom": ["polygon", "point"],
            "area_m2": [100.0, np.nan],
            "poly": [box(0, 0, 10, 10), None],
        },
        geometry=[Point(5, 5), Point(5, 6)],
        crs="EPSG:5514",
    )
    out = s08.merge_duplicates(c)
    assert (
        len(out) == 1 and out.iloc[0]["name"] == "ZŠ Vodičkova" and out.iloc[0]["merged_osm_ids"] == "n6;w1"
    )
    assert out.iloc[0]["wikidata"] == "Q1" and out.iloc[0]["source_geom"] == "polygon"


def test_stable_ids_unique_and_repeatable():
    keys = [f"n{i}" for i in range(2000)]
    a, b = stable_ids(keys), stable_ids(list(reversed(keys)))[::-1]
    assert len(set(a.tolist())) == 2000 and (a == b).all() and (a > 0).all() and (a < 2**31).all()
