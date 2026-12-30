"""The gardens as published (17_gardens): nothing stands in a house or on a street, no fence crosses one."""

import functools
import gzip
import json

import numpy as np
import pytest
import shapely
from helpers import area_params

from prague_pipeline.context import Context
from prague_pipeline.gardens import fences, sources, surfaces, zoo_ground
from prague_pipeline.gardens import things as th
from prague_pipeline.io import read_layer
from prague_pipeline.pack.frame import to_scene

pytestmark = pytest.mark.data
params = area_params("17_gardens")
FLAT = (th.METER,)  # hangs on a pillar


@functools.lru_cache(maxsize=1)
def _world(area):
    ctx = Context.for_area(area)
    out = ctx.paths.build("17_gardens") / "out"
    runs, areas, things = [], [], []
    for f in sorted(out.glob("*.json.gz")):
        d = json.loads(gzip.decompress(f.read_bytes()))
        at = (d["x"], d["z"])

        def xy(steps, at=at):
            return np.cumsum(np.array(steps, float).reshape(-1, 2), axis=0) / 100 + at

        runs += [(*r[:4], shapely.LineString(xy(r[4:]))) for r in d["runs"]]
        areas += [(*a[:4], shapely.Polygon(xy(a[4][0]))) for a in d["areas"]]
        things += [(t[0], t[1] / 100 + at[0], t[2] / 100 + at[1], t[5]) for t in d["things"]]
    b = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings")
    houses = sources.scene(b.geometry[~(b.geometry.is_empty | b.geometry.isna())])
    w = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "ways")
    w = w[(w.geometry.geom_type == "LineString") & ~w["tunnel"].to_numpy(bool) & w["drivable"].to_numpy(bool)]
    w = w[~w["bridge"].to_numpy(bool)]
    # (half a metre in from the edge: whole centimetres and rounded corners are no fault)
    half = np.maximum(w["width_m"].fillna(4.0).to_numpy(float) / 2 - 0.5, 0.5)
    road = shapely.buffer(to_scene(w.geometry.to_numpy()), half, cap_style="flat", quad_segs=2)
    return runs, areas, things, shapely.buffer(houses, -0.3), road


def _inside(points: np.ndarray, ground: np.ndarray) -> np.ndarray:
    hit = np.zeros(len(points), bool)
    hit[np.unique(shapely.STRtree(ground).query(points, predicate="within")[0])] = True
    return hit


@params
def test_things_stand_clear_of_houses_and_streets(area):
    _, _, things, houses, road = _world(area)
    t = [t for t in things if t[0] not in FLAT]
    kind = np.array([k for k, *_ in t])
    at = shapely.points([(x, z) for _, x, z, _ in t])
    for name, ground in (("house", houses), ("street", road)):
        bad = _inside(at, ground)
        print(name, {th.KINDS[k]: int(n) for k, n in enumerate(np.bincount(kind[bad])) if n})
        assert bad.mean() < 0.0005, f"{bad.sum()} things in a {name}"


@params
def test_fences_cross_no_house_and_no_street(area):
    runs, _, _, houses, road = _world(area)
    # (a gate over a drive is where it should be)
    line = np.array([r[4] for r in runs if not r[0] & 32], dtype=object)
    whole = shapely.length(line).sum()
    for name, ground in (("house", houses), ("street", road)):
        li, gi = shapely.STRtree(ground).query(line, predicate="intersects")
        m = shapely.length(shapely.intersection(line[li], ground[gi]))
        top = np.argsort(-m)[:5]
        where = [shapely.get_coordinates(line[li[k]])[0].round().tolist() for k in top]
        print(name, round(m.sum()), "m of", round(whole), where)
        assert m.sum() < 0.0005 * whole


@params
def test_drives_and_paths_do_not_run_under_houses(area):
    _, areas, _, houses, _ = _world(area)
    own = np.array(
        [a[4] for a in areas if not a[3] and a[0] not in (surfaces.MARK, surfaces.LANE)], dtype=object
    )
    own = own[shapely.is_valid(own)]
    hi, ai = shapely.STRtree(own).query(houses, predicate="intersects")
    over = shapely.area(shapely.intersection(own[ai], houses[hi])).sum()
    print(round(over), "m2 of", round(shapely.area(own).sum()))
    assert over < 0.002 * shapely.area(own).sum()


@params
def test_every_kind_is_known_and_both_real_and_generated_are_marked(area):
    runs, areas, things, _, _ = _world(area)
    assert {a[0] for a in areas} <= set(range(len(surfaces.KINDS)))
    assert {t[0] for t in things} <= set(range(len(th.KINDS)))
    assert {r[0] & 31 for r in runs} <= set(range(len(fences.STYLES)))
    for rows, i in ((runs, 3), (areas, 3), (things, 3)):
        assert {r[i] for r in rows} == {0, 1}


@params
def test_one_can_get_into_every_fenced_property(area):
    rep = json.loads((Context.for_area(area).paths.build("17_gardens") / "report.json").read_text("utf8"))
    counts = rep.get("counts", rep)
    print(counts["shut"], "of", sum(counts["properties"].values()), "have a fence and no way in")
    assert counts["shut"] <= 0.005 * sum(counts["properties"].values())


@params
def test_no_garden_fence_and_no_shrub_in_an_enclosure_of_the_zoo(area):
    rings = zoo_ground.rings(Context.for_area(area).paths.build("15_content") / "out" / "zoo.json")
    if not len(rings):
        pytest.skip("no zoo here")
    runs, _, things, _, _ = _world(area)
    mid = shapely.line_interpolate_point(np.array([r[4] for r in runs], dtype=object), 0.5, normalized=True)
    assert _inside(mid, rings).sum() == 0
    assert _inside(shapely.points([(x, z) for _, x, z, _ in things]), shapely.buffer(rings, -0.02)).sum() == 0
