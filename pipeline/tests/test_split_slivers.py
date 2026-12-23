"""buildings/split.py: no strip of a body stays on the wrong side of a cut (synthetic)."""

import geopandas as gpd
import shapely

from prague_pipeline.buildings import split


def _area(out, bid):
    return shapely.union_all(shapely.force_2d(out.geometry.to_numpy()[(out["id_bud"] == bid).to_numpy()]))


def test_strips_along_a_cut_go_to_the_other_side():
    house = shapely.Polygon([(0, 0, 10), (30, 0, 10), (30, 20, 10), (0, 20, 10)])
    tower = shapely.Polygon([(-10, 0, 40), (0, 0, 40), (0, 10, 40), (-10, 10, 40)])
    faces = gpd.GeoDataFrame(
        {"id_bud": ["7", "7"], "kind": ["roof", "roof"]}, geometry=[house, tower], crs="EPSG:5514"
    )
    # the mapped outline is 0.4 m too small at the tower's far side: that strip was left to the house
    part = shapely.Polygon([(-9.6, -1), (0, -1), (0, 11), (-9.6, 11)])
    out = split.cut_faces(faces, "7", [("7001", part)])
    a, b = _area(out, "7"), _area(out, "7001")
    assert abs(b.area - 100) < 1 and abs(a.area - 600) < 1
    assert a.bounds[0] > -0.1 and b.bounds[2] < 0.1
