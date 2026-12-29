import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from shapely.geometry import Point, Polygon

from prague_pipeline.buildings import ipr3d, merge
from prague_pipeline.buildings.inputs import fold, single
from prague_pipeline.buildings.roofs import ROOF_ID, classify, face_stats

E0, N0, Z0 = -742600.0, -1043000.0, 190.0


def _box_faces(bid, x0, y0, w, d, eave, ridge, roof="gabled"):
    """Faces of a w x d box building: base slab, 4 walls, and a gabled / hipped / flat roof."""
    x1, y1 = x0 + w, y0 + d
    z0, ze, zr = Z0, Z0 + eave, Z0 + ridge
    f = [("base", Polygon([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)]))]
    for (ax, ay), (bx, by) in (
        ((x0, y0), (x1, y0)),
        ((x1, y0), (x1, y1)),
        ((x1, y1), (x0, y1)),
        ((x0, y1), (x0, y0)),
    ):
        f.append(("wall", Polygon([(ax, ay, z0), (bx, by, z0), (bx, by, ze), (ax, ay, ze)])))
    ym, xm = (y0 + y1) / 2, (x0 + x1) / 2
    if roof == "flat":
        f.append(("roof", Polygon([(x0, y0, ze), (x1, y0, ze), (x1, y1, ze), (x0, y1, ze)])))
    elif roof == "gabled":  # ridge along x
        f.append(("roof", Polygon([(x0, y0, ze), (x1, y0, ze), (x1, ym, zr), (x0, ym, zr)])))
        f.append(("roof", Polygon([(x0, ym, zr), (x1, ym, zr), (x1, y1, ze), (x0, y1, ze)])))
    else:  # pyramidal / hipped to a single apex
        apex = (xm, ym, zr)
        for (ax, ay), (bx, by) in (
            ((x0, y0), (x1, y0)),
            ((x1, y0), (x1, y1)),
            ((x1, y1), (x0, y1)),
            ((x0, y1), (x0, y0)),
        ):
            f.append(("roof", Polygon([(ax, ay, ze), (bx, by, ze), apex])))
    return [(bid, k, g) for k, g in f]


def _faces(*buildings):
    rows = [r for b in buildings for r in b]
    return gpd.GeoDataFrame(
        {"id_bud": [r[0] for r in rows], "kind": [r[1] for r in rows]},
        geometry=[r[2] for r in rows],
        crs="EPSG:5514",
    )


def test_face_stats_slope_and_aspect():
    st = face_stats(_faces(_box_faces("1", E0, N0, 10, 10, 6, 11)).geometry.to_numpy())
    roof = st.iloc[-2:]
    assert np.allclose(roof["slope"], np.degrees(np.arctan(5 / 5)), atol=0.01)
    assert sorted(roof["aspect"].round().tolist()) == [0.0, 180.0]  # north- and south-facing planes
    assert st.iloc[0]["slope"] == 0 and np.isclose(st.iloc[0]["area3d"], 100)


def test_assemble_heights_footprint_and_roof_shape():
    faces = _faces(
        _box_faces("1", E0, N0, 20, 10, 9, 14, "gabled"),
        _box_faces("2", E0 + 30, N0, 12, 12, 15, 15, "flat"),
        _box_faces("3", E0 + 60, N0, 10, 10, 6, 10, "pyramid"),
    )
    b, roof = ipr3d.assemble(faces)
    b = b.set_index("id_bud")
    assert np.isclose(b.loc["1", "ridge_z"] - b.loc["1", "base_elev"], 14)
    assert np.isclose(b.loc["1", "eave_z"] - b.loc["1", "base_elev"], 9)
    assert np.isclose(b.loc["1"].geometry.area, 200)
    assert b.loc["1", "roof_shape"] == ROOF_ID["gabled"]
    assert b.loc["2", "roof_shape"] == ROOF_ID["flat"]
    assert b.loc["3", "roof_shape"] == ROOF_ID["pyramidal"]
    assert set(roof["id_bud"]) == {"1", "2", "3"} and len(roof) == 2 + 1 + 4


def test_classify_hipped_shed_and_mansard():
    # hipped: two long planes + two small end planes
    assert (
        classify(np.full(4, 30.0), np.array([0, 90, 180, 270.0]), np.array([40, 10, 40, 10.0]), np.zeros(4))
        == ROOF_ID["hipped"]
    )
    assert classify(np.array([20.0]), np.array([90.0]), np.array([50.0]), np.zeros(1)) == ROOF_ID["shed"]
    mansard = classify(
        np.array([70, 70, 25, 25.0]), np.array([0, 180, 0, 180.0]), np.full(4, 30.0), np.array([3, 3, 8, 8.0])
    )
    assert mansard == ROOF_ID["mansard"]


def _so(rows):
    df = pd.DataFrame(rows)
    df["point"] = [Point(p) for p in df.pop("pt")]
    return gpd.GeoDataFrame(
        df, geometry=[Polygon(r) if r else Polygon() for r in df.pop("ring")], crs="EPSG:5514"
    )


def test_match_and_aggregate_so():
    bld = gpd.GeoDataFrame(
        {"id_bud": ["1", "2"]},
        geometry=[
            Polygon([(0, 0), (10, 0), (10, 10), (0, 10)]),
            Polygon([(20, 0), (30, 0), (30, 10), (20, 10)]),
        ],
        crs="EPSG:5514",
    )
    base = {
        "momckod": 500054.0,
        "dokonceni": "1905-01-01",
        "druhkonstrukcekod": 1,
        "zpusobvyuzitikod": 6,
        "zpusobvytapenikod": 1,
        "vybavenivytahemkod": 1,
        "typstavebnihoobjektukod": 1,
        "podlahovaplocha": 100.0,
        "zastavenaplocha": 50.0,
        "pocetpodlazi": 4,
    }
    so = _so(
        [
            {**base, "kod": 11, "pocetbytu": 6, "ring": [(0, 0), (6, 0), (6, 10), (0, 10)], "pt": (3, 5)},
            {**base, "kod": 12, "pocetbytu": 4, "ring": [(6, 0), (10, 0), (10, 10), (6, 10)], "pt": (8, 5)},
            {
                **base,
                "kod": 13,
                "pocetbytu": 2,
                "ring": [(50, 0), (60, 0), (60, 10), (50, 10)],
                "pt": (55, 5),
            },
            {**base, "kod": 14, "pocetbytu": 1, "ring": None, "pt": (31, 5)},  # no polygon, 1 m away from #2
        ]
    )
    so["has_polygon"] = ~so.geometry.is_empty
    m = merge.match_so(so, bld)
    assert m["b"].tolist() == [0, 0, -1, 1]
    agg = merge.aggregate_so(so, m, 2)
    assert agg.loc[0, "flats"] == 10 and agg.loc[0, "so_kods"] == "11;12" and agg.loc[0, "primary_so"] == 11
    assert agg.loc[0, "completion_year"] == 1905 and agg.loc[0, "momc_ruian"] == "500054"
    assert agg.loc[1, "flats"] == 1


def test_stable_ids_are_deterministic_and_unique():
    ids = merge.stable_ids(pd.Series(["72944", None, "5", None]), pd.Series(["", "111", "", "222"]))
    assert ids[0] == 72944 and ids[2] == 5
    assert ids[1] >= merge.HIGH_BIT and ids[3] >= merge.HIGH_BIT and ids[1] != ids[3]
    again = merge.stable_ids(pd.Series(["72944", None, "5", None]), pd.Series(["", "111", "", "222"]))
    assert (ids == again).all()


def test_osm_match_prefers_ruian_reference():
    bld = gpd.GeoDataFrame(
        geometry=[
            Polygon([(0, 0), (10, 0), (10, 10), (0, 10)]),
            Polygon([(20, 0), (30, 0), (30, 10), (20, 10)]),
        ],
        crs="EPSG:5514",
    )
    osm = gpd.GeoDataFrame(
        {"ref_ruian_building": ["11", None]},
        geometry=[
            Polygon([(20, 0), (30, 0), (30, 10), (20, 10)]),  # wrong place, ref wins
            Polygon([(21, 1), (29, 1), (29, 9), (21, 9)]),
        ],
        crs="EPSG:5514",
    )
    best = merge.osm_match(bld, osm, {11: 0})
    assert best.tolist() == [0, 1]


def test_fold_strips_diacritics():
    assert fold("Základová deska") == "zakladova deska" and fold(None) == "" and fold(float("nan")) == ""


def test_a_face_of_two_pieces_becomes_two_faces():
    a, b = shapely.box(0, 0, 1, 1), shapely.box(2, 0, 3, 1)
    f = gpd.GeoDataFrame({"id_bud": ["1", "2"]}, geometry=[shapely.MultiPolygon([a, b]), a], crs="EPSG:5514")
    got = single(f)
    assert list(got["id_bud"]) == ["1", "1", "2"]
    assert set(got.geom_type) == {"Polygon"}


def test_main_eave_ignores_a_porch_but_keeps_a_mansard():
    def roof(*faces):
        return pd.DataFrame(faces, columns=["id_bud", "zmin", "area3d", "slope"])

    # a palace of 30 m with a one-storey porch; a gabled house; a mansard: steep skirts, flat top
    r = roof(
        ("palace", 204.0, 60.0, 0.0),
        ("palace", 226.0, 700.0, 40.0),
        ("palace", 226.0, 700.0, 40.0),
        ("house", 206.0, 80.0, 35.0),
        ("house", 206.0, 80.0, 35.0),
        ("wing", 205.0, 300.0, 0.0),
        ("wing", 215.0, 500.0, 0.0),
    )
    e = ipr3d.main_eave(r)
    assert e.to_dict() == {"palace": 226.0, "house": 206.0, "wing": 205.0}
