"""Unit tests for the 14_pack encoders (synthetic data only)."""

from __future__ import annotations

import gzip
import importlib.util
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import shapely
from shapely.geometry import LineString, Polygon

from prague_pipeline.pack import binfmt
from prague_pipeline.pack import buildings_pack as bp
from prague_pipeline.pack.classes import building_use_class
from prague_pipeline.pack.frame import (
    QMARGIN,
    dequantize_xz,
    krovak_to_scene,
    quantize_h,
    quantize_xz,
    scene_to_krovak,
)
from prague_pipeline.pack.lines import BridgeHeights, TileLine, tile_lines
from prague_pipeline.pack.raster import fill
from prague_pipeline.pack.rings import ring_table
from prague_pipeline.terrain import Grid

FIXTURES = Path(__file__).parent / "fixtures"


def _flat_dem(elev: float = 200.0) -> Grid:
    e, n = scene_to_krovak(np.array([0.0]), np.array([0.0]))
    w, no = float(np.floor(e[0] / 10) * 10 - 5000), float(np.ceil(n[0] / 10) * 10 + 5000)
    return Grid(np.full((1000, 1000), elev, dtype=np.float32), w, no, 10.0)


# container -------------------------------------------------------------------------------------
def test_container_round_trip_with_delta_and_alignment():
    arrays = [
        binfmt.Arr(np.array([1, 2, 3], np.uint8)),
        binfmt.Arr(np.array([65535, 0, 7, 65530], np.uint16), delta=1),
        binfmt.Arr(np.array([10, 20, 11, 19, 12, 18], np.uint16), delta=2),
        binfmt.Arr(np.array([-5, 7], np.int32)),
        binfmt.Arr(np.array([1.5, -2.25], np.float32)),
        binfmt.Arr(np.empty(0, np.uint32)),
    ]
    blob = binfmt.gzip_bytes(binfmt.encode_container({4: arrays, 1: [np.array([9], np.uint32)]}))
    kind, sections = binfmt.decode_container(blob)
    assert kind == binfmt.KIND_TILE and sorted(sections) == [1, 4]
    for got, want in zip(sections[4], arrays, strict=True):
        assert got.dtype == want.data.dtype
        assert np.array_equal(got, want.data)
    raw = binfmt.encode_container({4: arrays})
    assert raw[:4] == b"PRGS" and len(raw) % 4 == 0


def test_gzip_is_deterministic():
    raw = binfmt.encode_container({0: [np.arange(100, dtype=np.uint16)]})
    assert binfmt.gzip_bytes(raw) == binfmt.gzip_bytes(raw)


def test_delta_signed_round_trip_with_negatives():
    xz = np.array([-100, 50, -90, 40, -2_000_000_000, 2_000_000_000, 5, -5], np.int32)
    blob = binfmt.encode_container(
        {0: [binfmt.Arr(xz, delta=2), binfmt.Arr(xz[:5].astype(np.int16), delta=1)]}
    )
    _, sections = binfmt.decode_container(blob)
    assert sections[0][0].dtype == np.int32 and np.array_equal(sections[0][0], xz)
    assert sections[0][1].dtype == np.int16 and np.array_equal(sections[0][1], xz[:5].astype(np.int16))


def test_delta_rejects_float():
    with pytest.raises(ValueError):
        binfmt.delta_encode(np.array([1, 2], np.float32), 1)


# frame -----------------------------------------------------------------------------------------
def test_frame_round_trip_and_axes():
    x, z = krovak_to_scene(*scene_to_krovak(np.array([123.4, -2000.0]), np.array([-56.7, 1500.0])))
    # the S-JTSK datum shift is not exactly invertible: a round trip is good to a few millimetres
    assert np.allclose(x, [123.4, -2000.0], atol=5e-3) and np.allclose(z, [-56.7, 1500.0], atol=5e-3)


def test_shared_vertices_quantize_identically_across_tiles():
    p = np.array([[999.96875, -0.03125], [1000.0, 12.34]])
    a = dequantize_xz(quantize_xz(p, 0, -1), 0, -1)
    b = dequantize_xz(quantize_xz(p, 1, 0), 1, 0)
    assert np.array_equal(a, b)
    assert np.abs(a - p).max() <= 1 / 64 + 1e-9


def test_quantize_rejects_geometry_beyond_margin():
    with pytest.raises(ValueError):
        quantize_xz(np.array([[-QMARGIN - 1, 10.0]]), 0, 0)
    with pytest.raises(ValueError):
        quantize_h(np.array([10.0]), 20)


# raster ----------------------------------------------------------------------------------------
def test_fill_uses_pixel_centres_and_even_odd_holes():
    c = np.zeros((10, 10), np.uint8)
    poly = Polygon([(0, 0), (10, 0), (10, 10), (0, 10)], [[(3, 3), (7, 3), (7, 7), (3, 7)]])
    n = fill(c, poly, 5, 0.0, 0.0, 1.0)
    assert n == 100 - 16
    assert c[0, 0] == 5 and c[4, 4] == 0 and c[2, 2] == 5 and c[3, 3] == 0
    c2 = np.zeros((4, 4), np.uint8)
    fill(c2, shapely.box(0, 0, 1.4, 4), 1, 0.0, 0.0, 1.0)  # centres at 0.5 inside, 1.5 outside
    assert c2[:, 0].all() and not c2[:, 1].any()


def test_fill_respects_only_mask():
    c = np.full((4, 4), 255, np.uint8)
    only = np.zeros((4, 4), bool)
    only[0] = True
    fill(c, shapely.box(0, 0, 4, 4), 3, 0.0, 0.0, 1.0, only)
    assert (c[0] == 3).all() and (c[1:] == 255).all()


# rings -----------------------------------------------------------------------------------------
def test_ring_table_dedupes_and_flags_holes():
    poly = Polygon(
        [(10, 10), (10.001, 10), (20, 10), (20, 20), (10, 20)], [[(12, 12), (14, 12), (14, 14), (12, 14)]]
    )
    sliver = Polygon([(30, 30), (30.001, 30), (30.001, 30.001)])
    tab, kept = ring_table(np.array([poly, sliver], dtype=object), 0, 0)
    assert list(kept) == [0]
    assert list(tab.poly_rings) == [2]
    assert list(tab.ring_verts) == [4, 4]  # the 1 mm duplicate collapses at 1/32 m


# lines -----------------------------------------------------------------------------------------
def test_bridge_heights_interpolate_between_land_ends_and_stay_above_ground():
    dem = _flat_dem(180.0)
    bh = BridgeHeights(np.array([0]), {0: (np.array([[0.0, 0.0], [100.0, 0.0]]), np.array([190.0, 194.0]))})
    h = bh.heights(0, np.array([[0.0, 0.0], [50.0, 0.0], [100.0, 0.0]]), dem)
    assert np.allclose(h, [190.0, 192.0, 194.0], atol=1e-6)
    low = BridgeHeights(np.array([0]), {0: (np.array([[0.0, 0.0], [100.0, 0.0]]), np.array([150.0, 150.0]))})
    assert (low.heights(0, np.array([[50.0, 0.0]]), dem) >= 180.5 - 1e-6).all()


def test_lines_split_into_runs_by_segment_midpoint_tile():
    dem = _flat_dem()
    df = pd.DataFrame(
        {
            "geometry": [LineString([(950, 500), (1050, 500)])],
            "kind": [0],
            "cls": [3],
            "bridge": [False],
            "drivable": [True],
            "width_m": [10.0],
        }
    )
    out = tile_lines(df, 0, BridgeHeights(np.array([-1])), dem)
    assert sorted(out) == [(0, 0), (1, 0)]
    a, b = out[(0, 0)][0], out[(1, 0)][0]
    assert isinstance(a, TileLine) and a.h is None
    assert np.allclose(a.xz[-1], b.xz[0])  # runs share the boundary vertex: no gaps
    assert a.xz[:, 0].max() <= 1000 + 10 and b.xz[:, 0].min() >= 1000 - 10


# buildings -------------------------------------------------------------------------------------
def test_building_encode_counts_and_roof_min():
    spec = importlib.util.spec_from_file_location("mtf", FIXTURES / "make_tile_fixture.py")
    mtf = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mtf)
    prep = mtf._prepared()
    arrs = [a.data for a in bp.encode(prep, np.array([0, 1]), 0, 0, -1, 180)]
    ids, flags, *_ = arrs
    rings_per_b, ring_hole, ring_verts, xz = arrs[11], arrs[12], arrs[13], arrs[14]
    faces_per_b, face_rings, face_ring_verts, fxzh = arrs[15], arrs[16], arrs[17], arrs[18]
    assert list(ids) == [1001, 2147483900]
    assert list(rings_per_b) == [2, 1] and list(ring_hole) == [0, 1, 0]
    assert ring_verts.sum() * 2 == len(xz)
    assert list(faces_per_b) == [4, 0] and face_ring_verts.sum() * 3 == len(fxzh) and len(face_rings) == 4
    roof_min = arrs[8]
    assert roof_min[0] == round((195.0 - 180) * 100)  # lowest roof-face vertex
    assert flags[0] & bp.FLAG_ROOF_FACES and not flags[0] & bp.FLAG_CAP
    assert flags[1] & bp.FLAG_CAP and flags[1] & bp.FLAG_HEIGHT_EST


def test_building_lod2_is_a_flat_prism_at_mid_roof():
    spec = importlib.util.spec_from_file_location("mtf", FIXTURES / "make_tile_fixture.py")
    mtf = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mtf)
    prep = mtf._prepared()
    arrs = [a.data for a in bp.encode(prep, np.array([0]), 2, 0, -1, 180)]
    assert arrs[15][0] == 0 and arrs[1][0] & bp.FLAG_CAP
    assert arrs[8][0] == round(((195.0 + 199.0) / 2 - 180) * 100)


def test_use_classes_prefer_ruian_then_osm_then_residential_flag():
    out = building_use_class(
        pd.Series([6, None, None, None, 14]),
        pd.Series([None, "church", None, "nonsense", "house"]),
        pd.Series([False, False, True, False, False]),
    )
    assert list(out) == [1, 3, 1, 0, 2]


# fixture shared with the web decoder -----------------------------------------------------------
def test_tile_fixture_is_current():
    spec = importlib.util.spec_from_file_location("mtf", FIXTURES / "make_tile_fixture.py")
    mtf = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mtf)
    blob = mtf.build()
    # compare the decompressed container: gzip bytes differ between zlib builds (Windows vs Linux)
    committed = gzip.decompress((FIXTURES / "tile_fixture.bin.gz").read_bytes())
    assert committed == gzip.decompress(blob), "run tests/fixtures/make_tile_fixture.py"
    want = json.loads((FIXTURES / "tile_fixture.json").read_text(encoding="utf-8"))
    assert mtf.expected(blob) == want


def test_places_mapped_as_areas_come_first_and_name_the_building():
    from prague_pipeline.pack import meta

    pois = pd.DataFrame(
        {
            "building_id": [7, 7, 7],
            "name": ["Palladium", "KFC", "Palladium"],
            "category_id": [4, 9, 17],
            "subtype": ["amenity=pharmacy", "amenity=fast_food", "shop=mall"],
            "source_geom": ["point", "point", "polygon"],
            "area_m2": [np.nan, np.nan, 13251.3],
        }
    )
    rows = meta.pois_by_building(pois)[7]
    assert rows[0] == ["Palladium", 17, "mall"]
    assert meta.area_poi_names(pois) == {7: "Palladium"}


def test_a_lone_public_place_names_its_building_but_a_lone_cafe_does_not():
    from prague_pipeline.pack import meta

    pois = pd.DataFrame(
        {
            "building_id": [1, 2, 3, 3],
            "name": ["Novoměstská radnice", "Café Louvre", "Městská knihovna", "Kavárna"],
            "category": ["attraction", "food_drink", "culture", "food_drink"],
        }
    )
    # building 3 has two named places: no single one speaks for the whole building
    assert meta.sole_place_names(pois) == {1: "Novoměstská radnice"}


def test_bridges_stay_at_every_lod():
    dem = _flat_dem()
    df = pd.DataFrame(
        {
            "geometry": [LineString([(100, 500), (200, 500)])],
            "kind": [0],
            "cls": [12],  # a footway: dropped from LOD 1 and 2 unless it is a bridge
            "bridge": [True],
            "drivable": [False],
            "width_m": [10.0],
        }
    )
    bh = BridgeHeights(
        np.array([0]), {0: (np.array([[100.0, 500.0], [200.0, 500.0]]), np.array([190.0, 190.0]))}
    )
    for lod in (0, 1, 2):
        assert tile_lines(df, lod, bh, dem), lod


def test_far_ground_rasters_carry_tree_canopy():
    from prague_pipeline.pack import ground

    trees = np.array(
        [[500.0, 500.0, 20.0, 0.0, 8.0], [100.0, 900.0, 4.0, 12.0, 1.2]]
    )  # 8 m crown; small conifer
    mask = ground.canopy_mask(trees, 0, 0)
    res = 1000.0 / ground.CANOPY_RES
    assert mask[int(500 / res), int(500 / res)] and not mask[int(500 / res), int(510 / res)]
    canvas = np.full((64, 64), 15, dtype=np.uint8)  # park
    canvas[0, :] = ground.WATER
    big = np.array([[500.0, 500.0, 40.0, 0.0, 48.0]])  # a 24 m crown covers whole 15.6 m pixels
    assert ground.paint_canopy(canvas, ground.canopy_mask(big, 0, 0)) > 0
    # what lies under the crown stays known (user 2026-12-24)
    assert canvas[32, 32] == ground.CANOPY | 15 and (canvas[0] == ground.WATER).all()


def test_another_building_gets_its_use_from_what_is_known():
    from prague_pipeline.pack.classes import use_classes

    b = pd.DataFrame(
        {
            "building_id": [1, 2, 3, 4, 5, 6],
            "use_code": [19, 19, 19, 19, 19, 6],
            "osm_building": ["yes", "office", "yes", "yes", "church", "yes"],
            "residential": [True, True, True, False, False, True],
        }
    )
    pois = pd.DataFrame({"building_id": [3, 4, 6], "category": ["shop", "office", "shop"]})
    use, _ = use_classes(b, pois)
    # flats; an office house with a flat; flats over a shop; an office; a church; a block of flats stays one
    assert use.tolist() == [1, 6, 6, 2, 3, 1]


def test_use_from_places_fills_only_unknown_and_prefers_sights():
    from prague_pipeline.pack.classes import use_from_places

    pois = pd.DataFrame(
        {
            "building_id": [1, 1, 1, 2, 3, None],
            "category": ["attraction", "food_drink", "shop", "bank", "pt_stop", "worship"],
        }
    )
    use, sights = use_from_places(np.array([0, 0, 0, 1], np.uint8), np.array([1, 2, 3, 4]), pois)
    assert use.tolist() == [3, 2, 0, 1]  # 1: shops outvote the sight but a sight settles it as civic
    assert sights.tolist() == [True, False, False, False]


def test_ground_under_closed_crowns_is_no_lawn_but_a_wood_floor():
    from prague_pipeline.pack import ground

    g = np.arange(300, 500, 8.0)
    x, z = np.meshgrid(g, g)
    n = x.size
    wood = np.column_stack([x.ravel(), z.ravel(), np.full(n, 18.0), np.zeros(n), np.full(n, 10.0)])
    lone = np.array([[700.0, 700.0, 18.0, 0.0, 10.0]])
    park = ground.Layer(np.array([shapely.box(0, 0, 1000, 1000)], dtype=object), np.array([15]))
    left = ground.Layer(np.array([shapely.box(600, 0, 1000, 200)], dtype=object), np.array([ground.MEADOW]))
    none = ground.Layer(np.empty(0, dtype=object), np.empty(0))
    r = ground.tile_raster(0, 0, 0, park, none, np.vstack([wood, lone]), meadows=left)
    under = r & 127
    assert under[400, 400] == ground.WOOD_FLOOR and under[717, 717] == 15 and under[256, 256] == 15
    assert r[717, 717] & ground.CANOPY and under[100, 800] == ground.MEADOW
