import importlib
import math

import geopandas as gpd
import numpy as np
import pandas as pd
from shapely.geometry import LineString

from prague_pipeline.roads.attrs import (
    drivable_mask,
    oneway_code,
    parse_maxspeed,
    road_attributes,
    turn_mask,
)
from prague_pipeline.roads.graph import coord_keys, merge_degree2, split, strong_component

r06 = importlib.import_module("prague_pipeline.stages.06_roads")
LON, LAT = 14.42, 50.087
D = 0.001  # ~70 m east, ~110 m north

TAGS = ["sidewalk", "foot", "highway", "name", "ref", "service", "oneway", "junction", "lanes",
        "lanes_forward", "lanes_backward", "turn_lanes", "turn_lanes_forward", "turn_lanes_backward",
        "maxspeed", "hgv", "maxweight", "maxweight_hgv", "maxheight", "access", "motor_vehicle", "motorcar",
        "vehicle", "bridge", "tunnel", "layer", "surface", "width", "area"]  # fmt: skip


def _ways(rows):
    """rows: (osm_id, [(dx, dy), ...], {tags}) in grid steps of D degrees."""
    recs = []
    for oid, pts, tags in rows:
        rec = {t: None for t in TAGS}
        rec.update({"highway": "residential", **tags, "osm_id": oid})
        rec["geometry"] = LineString([(LON + x * D, LAT + y * D) for x, y in pts])
        recs.append(rec)
    return gpd.GeoDataFrame(recs, geometry="geometry", crs="EPSG:4326")


def test_tag_parsing():
    assert parse_maxspeed("50") == 50 and parse_maxspeed("CZ:urban") == 50 and parse_maxspeed("30;50") == 30
    assert math.isclose(parse_maxspeed("20 mph"), 32.18688) and math.isnan(parse_maxspeed("signals"))
    assert oneway_code("yes", "residential", None) == 1 and oneway_code("-1", "residential", None) == -1
    assert oneway_code(None, "residential", "roundabout") == 1 and oneway_code(None, "motorway", None) == 1
    assert oneway_code("no", "motorway", None) == 0 and oneway_code(None, "residential", None) == 0


def test_attributes_and_drivable_rules():
    w = _ways([
        ("w1", [(0, 0), (1, 0)], {"lanes": "4", "maxspeed": "30", "hgv": "no", "maxweight": "6 t"}),
        ("w2", [(0, 0), (0, 1)], {"oneway": "yes", "lanes": "2"}),
        ("w3", [(0, 0), (1, 1)], {"highway": "service", "service": "parking_aisle"}),
        ("w4", [(0, 0), (1, 2)], {"access": "private"}),
        ("w5", [(0, 0), (2, 1)], {"access": "no", "motor_vehicle": "destination"}),
        ("w6", [(0, 0), (2, 2)], {"highway": "busway"}),
        ("w7", [(0, 0), (3, 1)], {"highway": "living_street"}),
    ])  # fmt: skip
    assert drivable_mask(w).tolist() == [True, True, False, False, True, False, True]
    a = road_attributes(w)
    assert a.loc[0, ["lanes_fwd", "lanes_bwd", "hgv"]].tolist() == [2, 2, 2]
    assert a.loc[0, "maxweight_t"] == 6 and math.isclose(a.loc[0, "speed_mps"], 30 / 3.6, abs_tol=1e-3)
    assert a.loc[1, ["oneway", "lanes_fwd", "lanes_bwd"]].tolist() == [1, 2, 0]
    assert a.loc[6, "speed_source"] == "default" and math.isclose(
        a.loc[6, "speed_mps"], 20 / 3.6, abs_tol=1e-3
    )
    assert a.loc[6, "width_estimate"] and a.loc[6, "lanes_estimate"]


def test_turn_lanes():
    assert turn_mask("left|through|through;right", 3) == 1 | 2 << 3 | 6 << 6
    assert turn_mask("left|through", 3) == 0 and turn_mask(None, 1) == 0
    assert turn_mask("none|slight_right", 2) == 4 << 3
    w = _ways([
        ("w1", [(0, 0), (1, 0)], {"lanes": "3", "lanes_forward": "2", "turn_lanes_forward": "left|through"}),
        ("w2", [(0, 0), (0, 1)], {"oneway": "yes", "lanes": "2", "turn_lanes": "through|right"}),
        ("w3", [(0, 0), (1, 1)], {"lanes": "4", "turn_lanes": "left|through|through|right"}),
    ])  # fmt: skip
    a = road_attributes(w)
    assert a["turn_fwd"].tolist() == [1 | 2 << 3, 2 | 4 << 3, 0] and a["turn_bwd"].tolist() == [0, 0, 0]


def test_split_at_shared_vertices_and_forced_nodes():
    w = _ways([("w1", [(0, 0), (1, 0), (2, 0)], {}), ("w2", [(1, -1), (1, 0), (1, 1)], {})])
    seg = split(w.geometry.to_numpy())
    assert len(seg.u) == 4  # both ways split at the shared vertex (1, 0)
    forced = coord_keys(np.array([LON + 0.5 * D]), np.array([LAT]))
    w2 = _ways([("w1", [(0, 0), (0.5, 0), (1, 0)], {})])
    assert len(split(w2.geometry.to_numpy()).u) == 1 and len(split(w2.geometry.to_numpy(), forced).u) == 2


def test_degree2_merge_respects_attributes_and_direction():
    # a-b-c-d straight line made of three ways; b-c differs (bridge), c-d is the same as a-b
    w = _ways([("w1", [(0, 0), (1, 0)], {}), ("w2", [(1, 0), (2, 0)], {"bridge": "yes"}),
               ("w3", [(3, 0), (2, 0)], {}), ("w4", [(3, 0), (4, 0)], {})])  # fmt: skip
    edges, info = r06.build_graph(w, np.array([], dtype=np.int64))
    assert info["segments"] == 4 and len(edges) == 3  # w3 (reversed) + w4 merge at (3, 0); bridge stays apart
    merged = edges[edges["segments"] == 2].iloc[0]
    assert merged["osm_ways"] == "w3;w4" and math.isclose(
        merged.geometry.length, 2 * D * 71_600, rel_tol=0.05
    )
    # one-way head-to-head at (1, 0) must not merge
    w = _ways([("w1", [(0, 0), (1, 0)], {"oneway": "yes"}), ("w2", [(2, 0), (1, 0)], {"oneway": "yes"})])
    edges, _ = r06.build_graph(w, np.array([], dtype=np.int64))
    assert len(edges) == 2


def test_oneway_minus_one_is_reversed():
    w = _ways([("w1", [(0, 0), (1, 0)], {"oneway": "-1"})])
    edges, _ = r06.build_graph(w, np.array([], dtype=np.int64))
    e = edges.iloc[0]
    assert e["oneway"] == 1 and e.geometry.coords[0][0] > e.geometry.coords[-1][0]  # now runs west


def test_strong_component_prunes_one_way_dead_ends():
    u = np.array([1, 2, 3, 3])
    v = np.array([2, 3, 1, 4])
    oneway = np.array([1, 1, 1, 1])  # triangle 1->2->3->1 plus a one-way stub 3->4
    mask, n = strong_component(u, v, oneway)
    assert mask.tolist() == [True, True, True, False] and n == 2
    mask, _ = strong_component(u, v, np.array([1, 1, 1, 0]))  # a two-way stub stays
    assert mask.all()


def test_dual_carriageway_leaving_the_area_stays():
    # two-way street 1-2; carriageway 2->3->4 runs out of the area, 5->6->1 comes in from it
    u, v = np.array([1, 2, 3, 5, 6]), np.array([2, 3, 4, 6, 1])
    oneway = np.array([0, 1, 1, 1, 1])
    assert strong_component(u, v, oneway)[0].tolist() == [True, False, False, False, False]
    assert strong_component(u, v, oneway, outside=np.array([4, 5]))[0].all()
    # a carriageway that ends inside the area is still a dead end
    assert strong_component(u, v, oneway, outside=np.array([4]))[0].tolist() == [True] + [False] * 4


def test_merge_degree2_closed_loop():
    w = _ways(
        [
            ("w1", [(0, 0), (1, 0), (1, 1), (0, 1), (0, 0)], {}),
        ]
    )
    seg = split(w.geometry.to_numpy())
    chains = merge_degree2(
        seg, np.zeros(len(seg.u)), np.zeros(len(seg.u), bool), np.array([], dtype=np.int64)
    )
    assert len(chains) == 1 and pd.Series(chains[0][0]).is_unique


def test_sidewalk_foot_and_crossing_tags():
    from prague_pipeline.roads.attrs import crossing_kind, flip_side, foot_no, sidewalk_side

    n = 8
    df = pd.DataFrame(
        {
            "sidewalk": ["both", "left", "right", "no", None, "separate", None, None],
            "sidewalk_left": [None] * 6 + ["yes", "yes"],
            "sidewalk_right": [None] * 6 + ["no", None],
        }
    )
    assert len(df) == n
    assert sidewalk_side(df).tolist() == [3, 2, 1, 0, -1, 0, 2, -1]  # left only when the right says none
    assert sidewalk_side(pd.DataFrame({"sidewalk_both": ["no", "yes"]})).tolist() == [0, 3]
    assert sidewalk_side(
        pd.DataFrame({"sidewalk_left": ["no"], "sidewalk_right": ["separate"]})
    ).tolist() == [0]
    assert flip_side(np.array([-1, 0, 1, 2, 3])).tolist() == [-1, 0, 2, 1, 3]
    f = pd.DataFrame({"foot": ["no", "use_sidepath", "yes", None], "motorroad": [None, None, None, "yes"]})
    assert foot_no(f).tolist() == [True, True, False, True]
    x = pd.DataFrame(
        {
            "highway": [
                "footway",
                "footway",
                "footway",
                "footway",
                "cycleway",
                "path",
                "footway",
                "residential",
            ],
            "footway": ["crossing"] * 4 + [None, None, "sidewalk", "crossing"],
            "cycleway": [None] * 4 + ["crossing", None, None, None],
            "path": [None] * 5 + ["crossing", None, None],
            "crossing": [
                "traffic_signals",
                "zebra",
                "unmarked",
                None,
                "marked",
                "uncontrolled",
                "zebra",
                "zebra",
            ],
            "crossing_ref": [None] * 8,
        }
    )
    assert crossing_kind(x).tolist() == [1, 2, 3, 3, 2, 2, 0, 0]
    assert crossing_kind(
        pd.DataFrame({"highway": ["footway"], "footway": ["crossing"], "crossing_ref": ["zebra"]})
    ).tolist() == [2]


def test_sidewalk_side_follows_digitised_direction_through_reversal_and_merge():
    d = {"sidewalk": "right"}
    w = _ways([("w1", [(0, 0), (1, 0)], {"oneway": "-1", **d})])
    e = r06.build_graph(w, np.array([], dtype=np.int64))[0].iloc[0]
    assert (
        e.geometry.coords[0][0] > e.geometry.coords[-1][0] and e["sidewalk_side"] == 2
    )  # runs west: right -> left
    # two two-way ways digitised against each other, both "right": the merged edge cannot say, so unknown
    w = _ways([("w1", [(0, 0), (1, 0)], d), ("w2", [(2, 0), (1, 0)], d)])
    edges, info = r06.build_graph(w, np.array([], dtype=np.int64))
    assert len(edges) == 1 and edges.iloc[0]["sidewalk_side"] == -1 and info["sidewalk_side_conflicts"] == 1
    # same direction: merged and kept (no column set for the other tags: missing columns are fine)
    w = _ways([("w1", [(0, 0), (1, 0)], d), ("w2", [(1, 0), (2, 0)], d)])
    edges, _ = r06.build_graph(w, np.array([], dtype=np.int64))
    assert len(edges) == 1 and edges.iloc[0]["sidewalk_side"] == 1
    # a way's own tag differing stops the merge
    w = _ways([("w1", [(0, 0), (1, 0)], d), ("w2", [(1, 0), (2, 0)], {"sidewalk": "both"})])
    assert len(r06.build_graph(w, np.array([], dtype=np.int64))[0]) == 2
