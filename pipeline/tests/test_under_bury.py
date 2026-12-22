"""Road tunnels go under the streets that cross them, and short ones under a bridge head stay tunnels."""

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from prague_pipeline.pack import course as cs
from prague_pipeline.pack import lines, portals
from prague_pipeline.pack import sim_heights as sh
from prague_pipeline.pack import under as un


def flat(p):
    return np.full(len(np.atleast_2d(p)), 230.0)


def test_a_long_tunnel_goes_down_between_its_mouths():
    x = np.arange(0.0, 201.0, 10.0)
    polys = [np.column_stack([x, 0 * x]), np.array([[-50.0, 0], [0, 0]]), np.array([[200.0, 0], [260, 0]])]
    ys = [sh.to_u16(np.full(len(x), 229.5)), np.full(2, sh.DRAPE), np.full(2, sh.DRAPE)]
    frm, to = np.array([0, 2, 1]), np.array([1, 0, 3])
    assert un.bury(polys, ys, frm, to, np.array([True, False, False]), flat) == 1
    y = un._metres(ys[0])
    assert y[0] == y[1] == 229.5  # the mouth stays
    assert y[10] <= 230 - un.BURY_M + 0.02
    assert np.abs(np.diff(y)).max() <= un.BURY_GRADE * 10 + 0.05


def test_a_road_mapped_below_a_bridge_head_is_a_tunnel_and_a_passage_is_not(monkeypatch):
    # the ground: a bank 2.5 m high from x = 100 to 130, its slopes 4 m long
    def ground(_, x, z):
        return 190 + 2.5 * np.clip(np.minimum(np.asarray(x) - 98, 132 - np.asarray(x)) / 4, 0, 1)

    monkeypatch.setattr(lines, "sample_dem", ground)
    way = shapely.LineString([(101, 0), (129, 0)])
    ways = gpd.GeoDataFrame({"layer": ["1", None]}, geometry=[way, way])
    assert lines.through_hill(ways, object()).tolist() == [True, False]


def test_detours_there_and_back_are_cut():
    # along x, down a side street and back up the next one 20 m on
    out = [(0, 0), (100, 0), (100, 200), (120, 200), (120, 0), (400, 0)]
    ways = cs.Ways(
        [out, [(100, 0), (120, 0)]], ["", ""], ["residential"] * 2, [False] * 2, [False] * 2, [8, 8]
    )
    route = [1, 2, 3, 4, 5]
    cut = cs.without_loops(ways, route)
    assert cut == [1, 6, 5]


def test_a_carriageway_reaches_the_wall_its_portal_shares():
    # two tubes going east side by side; the north carriageway's mouth is mapped 10 m before the other's
    geoms = [
        shapely.LineString([(-60, 0), (0, 0)]),
        shapely.LineString([(-60, 8), (-10, 8)]),
        shapely.LineString([(0, 0), (300, 0)]),
        shapely.LineString([(-10, 8), (300, 8)]),
    ]
    df = pd.DataFrame(
        {
            "geometry": geoms,
            "kind": [0, 0, 2, 2],
            "width_m": 7.0,
            "portal_start": False,
            "portal_end": [True, True, False, False],
        }
    )
    assert portals.reach_walls(df) == 1
    assert df["geometry"].iat[1].coords[-1] == (0.0, 8.0)
    assert df["geometry"].iat[0].length == 60
