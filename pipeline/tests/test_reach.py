"""Benches stand where people can walk (pack/reach.py; user 2026-12-29: benches on an island, no bridge)."""

import json

import numpy as np
import pyogrio
import pytest
import shapely
from shapely.geometry import LineString, Point

from prague_pipeline.areas import DATA_BUILD, WEB_DATA
from prague_pipeline.pack import furniture_load
from prague_pipeline.pack.frame import to_scene
from prague_pipeline.pack.peds_rules import water_from_gpkg
from prague_pipeline.pack.reach import Reach, in_one_net


def _city(bridge: bool) -> Reach:
    pond = Point(100, 60).buffer(40).difference(Point(100, 60).buffer(15))
    ways = [
        LineString([(-1500, 0), (100, 0)]),
        LineString([(100, 0), (1500, 0)]),
        LineString([(92, 60), (108, 60)]),  # a path on the island
    ]
    if bridge:
        ways.append(LineString([(100, 0), (100, 30), (108, 60)]))
    return Reach(np.array(ways, dtype=object), np.array([pond], dtype=object))


def test_an_island_is_in_reach_only_over_a_bridge():
    places = [(100, 62), (100, 8), (160, 40)]  # on the island; on the shore; round the corner
    assert _city(False).ok(places).tolist() == [False, True, True]
    assert _city(True).ok(places).tolist() == [True, True, True]


def test_ways_hang_together_by_the_corners_they_share():
    ways = np.array(
        [
            LineString([(0, 0), (1000, 0), (2000, 0)]),
            LineString([(1000, 0), (1000, 300)]),
            LineString([(1000, 300.05), (900, 300)]),
            LineString([(5000, 0), (5100, 0)]),
        ],
        dtype=object,
    )
    assert in_one_net(ways).tolist() == [True, True, True, False]
    assert shapely.length(ways[0]) == 2000


@pytest.mark.data
def test_no_bench_bin_or_picnic_stands_where_nobody_can_walk():
    """Whole map: worked out again from the ways and the water, not from what the pack step says of itself."""
    paths = [DATA_BUILD / "pilot" / p for p in ("06_roads/roads.gpkg", "07_landuse/landuse.gpkg")]
    f = WEB_DATA / "furniture.json"
    if not f.exists() or not all(p.exists() for p in paths):
        pytest.skip("not built")
    ways = pyogrio.read_dataframe(paths[0], layer="ways", columns=["highway"])
    ways = ways[~ways["highway"].isin(furniture_load.NOT_WALKED)]
    reach = Reach(to_scene(ways.geometry.to_numpy()), shapely.make_valid(water_from_gpkg(paths[1])))
    d = json.loads(f.read_text(encoding="utf-8"))
    for kind in ("benches", "bins", "picnics"):
        xz = np.array([r[:2] for r in d[kind]], dtype=float)
        off = xz[~reach.ok(xz)]
        assert not len(off), f"{kind}: {np.round(off[:10], 1).tolist()}"
