"""Cutting mapped roofs under landmark towers, the audit of the result, splits and roof studs."""

import geopandas as gpd
import numpy as np
import shapely

from prague_pipeline.buildings import split
from prague_pipeline.landmarks import crest, cut
from prague_pipeline.landmarks.audit import audit


def face(x0, z0, x1, z1, y):
    y = y if callable(y) else (lambda x, z, y=y: y)
    return shapely.Polygon([(x, z, y(x, z)) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))])


def faces(*rows):
    out = np.empty(len(rows), dtype=object)
    out[:] = [face(*r) for r in rows]
    return out


ROOF = [(0, 0, 40, 9, 10), (0, 15, 40, 20, 10), (0, 9, 10, 15, 10), (16, 9, 40, 15, 10)]
TOWER = (10, 9, 16, 15, 30)  # the building's own tower, 6 x 6 m


def test_the_mapped_tower_goes_and_no_gap_stays():
    own = cut.plan(13, 12, 2, 2, 0, 4)  # the drawn tower is slimmer than the mapped one
    pieces, n = cut.cut(faces(*ROOF, TOWER), [(cut.plan(13, 12, 2, 2, 0, 4, 0.3), 5.0, 35.0, own)])
    assert n >= 1
    assert max(cut.height(q, k) for q, k in pieces) < 10.01  # nothing of the old tower stands
    whole = shapely.union_all([shapely.buffer(q, 0.05) for q, _ in pieces] + [own])
    assert shapely.area(shapely.difference(shapely.box(0, 0, 40, 20), whole)) < 0.3


def test_a_higher_mapped_roof_stays_over_a_small_model():
    pieces, n = cut.cut(faces(*ROOF, TOWER), [(cut.plan(13, 12, 2, 2, 0, 4), 5.0, 20.0, None)])
    assert n == 0
    assert max(cut.height(q, k) for q, k in pieces) > 29.9


def landmark(**tower):
    part = {"type": "tower", "name": "t", "plan": "square", "x": 13, "z": 12, "w": 4, "d": 4, "az": 0,
            "y0": 0.0, "bodyTop": 30, "roofTop": 35, "roof": "flat"} | tower  # fmt: skip
    return {"id": "x", "ground": 0.0, "height": None, "parts": [part]}


def run_audit(lm, before, after):
    doc = {"landmarks": [lm], "clips": {"7": [[13, 12, 3, 0, 2, 2, 0, 4, 40]]}}
    at = lambda f: (f, np.array([0, len(f)]))  # noqa: E731
    return audit(doc, np.array([7]), at(before), at(after))


def test_audit_names_holes_remnants_and_doubled_towers():
    good = faces(*ROOF, (10, 9, 16, 10, 10), (10, 14, 16, 15, 10), (10, 10, 11, 14, 10), (15, 10, 16, 14, 10))
    whole = faces(*ROOF, TOWER)
    assert run_audit(landmark(), whole, good) == {"holes": [], "remnants": [], "doubled": [], "tops": []}
    assert run_audit(landmark(), whole, faces(*ROOF))["holes"]
    assert run_audit(landmark(), whole, whole)["remnants"]
    two = landmark()
    two["parts"].append(two["parts"][0] | {"name": "again", "x": 13.5})
    assert run_audit(two, whole, good)["doubled"]


def test_a_body_of_two_buildings_is_cut_apart():
    f = gpd.GeoDataFrame(
        {"id_bud": ["9", "9", "3"], "kind": ["roof", "wall", "roof"]},
        geometry=[face(0, 0, 10, 4, lambda x, z: x), face(8, 0, 9, 0.1, 3), face(50, 0, 60, 4, 5)],
        crs=5514,
    )
    out = split.cut_faces(f, "9", [("9001", shapely.box(6, -1, 11, 5))])
    roofs = out[out.kind == "roof"]
    area = {i: roofs[roofs.id_bud == i].area.sum() for i in ("9", "9001", "3")}
    assert np.allclose([area["9"], area["9001"], area["3"]], [24, 16, 40])
    z = shapely.get_coordinates(roofs[roofs.id_bud == "9001"].geometry.iloc[0], include_z=True)
    assert np.allclose(z[:, 2], z[:, 0])  # still on the slope of the whole roof
    assert out[out.kind == "wall"].id_bud.tolist() == ["9001"]


def test_studs_cover_a_side_made_of_many_triangles():
    # one side 24 m long, bent at half its height, every strip in two thin triangles
    def y(v):
        return 2.0 * v if v <= 3 else 6 + 0.8 * (v - 3)

    tris = []
    for a, b in ((0, 3), (3, 7)):
        p = [(0, a, y(a)), (24, a, y(a)), (24, b, y(b)), (0, b, y(b))]
        tris += [np.array([p[0], p[1], p[2]], float), np.array([p[0], p[2], p[3]], float)]
    dots = np.array(crest.studs(tris, 0.0, 2.4))
    assert np.allclose(dots[:, 2], [y(v) for v in dots[:, 1]], atol=0.05)
    for row in np.unique(dots[:, 2]):
        x = np.sort(dots[dots[:, 2] == row][:, 0])
        assert np.diff(x).max() < 2.6  # no bare triangle in a row
        assert x[0] < 3.2 and x[-1] > 20.8
    assert len(np.unique(dots[:, 2])) >= 4
