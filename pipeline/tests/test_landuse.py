import importlib
import json

import geopandas as gpd
import pandas as pd
from shapely.geometry import box

from prague_pipeline.fetch import arcgis
from prague_pipeline.landuse import CLASS_ID, CLASSES, IPR_PREFIX, ipr_class, osm_classes

s07 = importlib.import_module("prague_pipeline.stages.07_landuse")


def test_ipr_codes_map_by_longest_prefix():
    assert ipr_class("RPH") == "cemetery" and ipr_class("RPP") == "park" and ipr_class("RSL") == "sports"
    assert ipr_class("BD") == "residential" and ipr_class("VPN") == "pedestrian" and ipr_class("VM") == "road"
    assert ipr_class("LRR") == "park" and ipr_class("LRO") == "forest" and ipr_class("ZHB") == "garden"
    assert ipr_class("OZN") == "health" and ipr_class("OBH") == "civic" and ipr_class("HY") == "water"
    assert ipr_class("IX") == "unknown" and ipr_class(None) == "unknown"
    assert set(IPR_PREFIX.values()) <= set(CLASSES.values()) and CLASS_ID["unknown"] == 0


def test_osm_rules_follow_priority():
    df = pd.DataFrame(
        {
            "landuse": ["grass", "cemetery", None, "residential", None],
            "leisure": ["park", None, "pitch", None, None],
            "natural": [None, None, None, None, "water"],
            "amenity": [None, "grave_yard", None, None, None],
            "highway": [None, None, None, None, None],
        }
    )
    cls, tag = osm_classes(df)
    assert cls.tolist() == ["park", "cemetery", "sports", "residential", "water"]
    assert tag[0] == "leisure=park" and tag[4] == "natural=water"


def test_clip_and_code_names():
    g = gpd.GeoDataFrame(
        {"a": [1, 2, 3]},
        geometry=[box(0, 0, 10, 10), box(8, 0, 20, 10), box(50, 50, 60, 60)],
        crs="EPSG:5514",
    )
    c = s07._clip(g, box(0, 0, 10, 10))
    assert c["a"].tolist() == [1, 2] and c.geometry.area.round(6).tolist() == [100.0, 20.0]
    meta = {
        "fields": [{"name": "kod", "domain": {"codedValues": [{"code": "BD", "name": "BD - bytové domy"}]}}]
    }
    assert s07.code_names(meta) == {"BD": "BD - bytové domy"}


def test_paged_transport_collects_all_pages(tmp_path, monkeypatch):
    calls = []

    def fake(url, params):
        calls.append(params)
        if params.get("returnCountOnly"):
            return {"count": 3}
        start = params["resultOffset"]
        feats = [
            {"type": "Feature", "properties": {"i": i}, "geometry": None}
            for i in range(start, min(start + 2, 3))
        ]
        return {"features": feats}

    monkeypatch.setattr(arcgis, "PAGE", 2)
    monkeypatch.setattr(arcgis, "_get_json", fake)
    url = arcgis.query_url("https://x/FeatureServer/0", (-10.4, -20.6, 104.9, 98.0), ["kod"])
    assert "geometry=-10%2C-20%2C100%2C100" in url  # rounded to 10 m for a stable cache key
    dest = tmp_path / "out.geojson"
    arcgis.paged_transport(url, dest)
    data = json.loads(dest.read_text(encoding="utf-8"))
    assert [f["properties"]["i"] for f in data["features"]] == [0, 1, 2] and len(calls) == 3


def test_trees_keep_their_crowns_out_of_buildings():
    import numpy as np

    from prague_pipeline import trees

    house = box(0, 0, 10, 10)
    df = pd.DataFrame(
        {
            "x": [5.0, 12.0, 10.5, 40.0],  # inside, 2 m from the wall, 0.5 m from it, far away
            "y": [5.0, 5.0, 5.0, 5.0],
            "height_m": [12.0, 12.0, 12.0, 12.0],
            "leaf": ["broadleaved"] * 4,
        }
    )
    out, counts = trees.clear_buildings(df, np.array([house], dtype=object))
    assert counts == {"inside": 1, "shrunk": 1, "squeezed_out": 1}
    assert out["x"].tolist() == [12.0, 40.0]
    # the tree next to the wall now has a crown radius that just reaches it
    assert abs(out["height_m"].iloc[0] * trees.CROWN_R[0] - 2.0) < 1e-6
    assert out["height_m"].iloc[1] == 12.0


def test_parks_without_inventory_trees_get_estimated_ones():
    import numpy as np

    from prague_pipeline import trees

    bare = box(0, 0, 100, 100)  # 1 ha park with no mapped trees
    covered = box(200, 0, 300, 100)  # 1 ha park with 40 mapped trees
    taken = np.array([[205.0 + 10 * (i % 8), 5.0 + 20 * (i // 8)] for i in range(40)])
    df = trees.park_fill(np.array([bare, covered], dtype=object), taken)
    assert len(df) > 10 and (df["x"] < 100).all()  # only the bare park is filled
    assert df["estimate"].all() and set(df["source"]) == {"park_fill"}
    assert df["height_m"].between(8.0, 16.0).all()


def test_a_park_ringed_by_street_trees_still_gets_trees_in_its_middle():
    import numpy as np

    from prague_pipeline import trees

    park = box(0, 0, 150, 150)  # 2.25 ha; 60 street trees along its edges, none inside
    edge = [(x, 1.0) for x in range(0, 150, 10)] + [(x, 149.0) for x in range(0, 150, 10)]
    edge += [(1.0, y) for y in range(0, 150, 10)] + [(149.0, y) for y in range(0, 150, 10)]
    df = trees.park_fill(np.array([park], dtype=object), np.array(edge, dtype=float))
    assert len(df) > 30
    assert ((df["x"] > 20) & (df["x"] < 130) & (df["y"] > 20) & (df["y"] < 130)).any()
