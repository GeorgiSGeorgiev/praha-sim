"""-m data invariants for 06_roads, 07_landuse and 08_pois (skipped when not built)."""

import importlib
import json
import shutil

import numpy as np
import pyogrio
import pytest
import shapely
from helpers import area_params

from prague_pipeline.areas import AREAS, DATA_BUILD, DATA_RAW
from prague_pipeline.boundaries import area_polygon
from prague_pipeline.context import Context, Paths
from prague_pipeline.pack.sim_network import boundary_mask
from prague_pipeline.roads.graph import strong_component
from prague_pipeline.runner import run_stage

pytestmark = pytest.mark.data


def _layer(area, stage, gpkg, layer, **kw):
    return pyogrio.read_dataframe(DATA_BUILD / area / stage / gpkg, layer=layer, **kw)


@area_params("06_roads")
def test_road_graph_is_one_strongly_connected_component(area):
    e = _layer(area, "06_roads", "roads.gpkg", "edges", read_geometry=False)
    n = _layer(area, "06_roads", "roads.gpkg", "nodes")
    # the roads outside join the nodes at the cut (boundary nodes: cars come and go there)
    cut = boundary_mask(n.geometry.to_numpy(), area_polygon(Context(AREAS[area], Paths(area))))
    mask, comps = strong_component(
        e["u"].to_numpy(), e["v"].to_numpy(), e["oneway"].to_numpy(), n["node_id"].to_numpy()[cut]
    )
    assert mask.all()
    # every main road that leaves the area does so on both carriageways: traffic can come and go there
    ends = set(n["node_id"].to_numpy()[cut])
    main = e[e["class_id"] <= 3]
    out = main["v"].isin(ends) | ((main["oneway"] == 0) & main["u"].isin(ends))
    into = main["u"].isin(ends) | ((main["oneway"] == 0) & main["v"].isin(ends))
    assert out.sum() >= 5 and into.sum() >= 5
    assert e["edge_id"].is_unique and n["node_id"].is_unique
    assert set(e["u"]) | set(e["v"]) == set(n["node_id"])
    assert (e["length_m"] > 0).all() and (e["speed_mps"] > 0).all() and (e["lanes_fwd"] >= 1).all()
    assert e["oneway"].isin([0, 1]).all()


def _rebuild_identical(area, stage, deps, tmp_path):
    mod = importlib.import_module(f"prague_pipeline.stages.{stage}")
    for dep in deps:
        shutil.copytree(DATA_BUILD / area / dep, tmp_path / area / dep)
    run_stage(Context.for_area(area, raw_root=DATA_RAW, build_root=tmp_path), stage, mod)
    old = json.loads((DATA_BUILD / area / stage / "report.json").read_text(encoding="utf-8"))["outputs"]
    new = json.loads((tmp_path / area / stage / "report.json").read_text(encoding="utf-8"))["outputs"]
    assert new == old


@area_params("06_roads")
def test_roads_rebuild_is_identical(area, tmp_path):
    _rebuild_identical(area, "06_roads", ["01_boundaries", "03_buildings"], tmp_path)


def _valid_geoms(geoms):
    g = np.asarray(geoms)
    return shapely.is_valid(g).all() and not shapely.is_empty(g).any()


@area_params("07_landuse")
def test_landuse_covers_area_with_valid_classes(area):
    from prague_pipeline.landuse import CLASSES

    lu = _layer(area, "07_landuse", "landuse.gpkg", "landuse")
    rep = json.loads((DATA_BUILD / area / "07_landuse" / "report.json").read_text(encoding="utf-8"))["counts"]
    assert rep["ipr_ground_coverage_of_area"] >= 0.95
    assert lu["class_id"].isin(list(CLASSES)).all() and _valid_geoms(lu.geometry.to_numpy())
    assert (lu["kind"] == "unknown").mean() < 0.01
    o = _layer(area, "07_landuse", "landuse.gpkg", "osm_landuse")
    assert o["class_id"].isin(list(CLASSES)).all() and _valid_geoms(o.geometry.to_numpy())


@area_params("08_pois")
def test_pois_unique_inside_area_with_valid_categories(area):
    from prague_pipeline.pois import CATEGORY_ID

    p = _layer(area, "08_pois", "pois.gpkg", "pois")
    a = _layer(area, "01_boundaries", "boundaries.gpkg", "area").geometry.iloc[0]
    assert p["poi_id"].is_unique and p["osm_id"].is_unique
    assert p["category_id"].isin(list(CATEGORY_ID.values())).all()
    assert shapely.within(p.geometry.to_numpy(), a).all()


@area_params("07_landuse")
def test_landuse_rebuild_is_identical(area, tmp_path):
    _rebuild_identical(area, "07_landuse", ["01_boundaries", "03_buildings", "06_roads"], tmp_path)


@area_params("08_pois")
def test_pois_rebuild_is_identical(area, tmp_path):
    _rebuild_identical(area, "08_pois", ["01_boundaries", "03_buildings"], tmp_path)
