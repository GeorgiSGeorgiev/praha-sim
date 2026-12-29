"""15_content: curated places (M3 content) for the web, every record coordinate-checked.

Reads data/curated content files (content/load.py), checks each record's position against its OSM
object and Wikidata point (content/coords.py; a failure stops the build), links records to the
buildings they describe and writes `out/content.json.gz`. `pp publish` copies it next to the
14_pack output and lists it in index.json; so does `out/greens.json` (content/greens.py: vines, hedges,
flower strips, garden figures and fountains), `out/animals.json` (content/animals.py) and `out/projects.json`
(content/projects.py) and
`out/zoo.json` (zoo/build.py: Prague Zoo).
"""

from __future__ import annotations

import gzip
import json

import numpy as np
import pandas as pd
import shapely

from .. import osm
from ..areas import AREAS
from ..boundaries import area_polygon
from ..content import animals, greens, homes, overview, projects
from ..content import coords as cc
from ..content.load import load_records, merged
from ..content.osm_shapes import read_shapes
from ..content.pack import content_json, districts_json, radio_json, record
from ..context import Context, StageReport
from ..crs import wgs84_to_5514
from ..era.build import load_curated
from ..io import read_layer, write_json
from ..pack import fairs
from ..pack.frame import to_scene
from ..pack.grading import sample_dem
from ..terrain import load_dem
from ..zoo import build as zoo

STAGE = "15_content"
DEPENDS = [
    "01_boundaries",
    "02_terrain",
    "03_buildings",
    "04_era_classify",
    "06_roads",
    "07_landuse",
    "14_pack",
]
LINK_SHARE = 0.5  # a building belongs to a polygon place when this share of its footprint is inside
LINK_MAX_M2 = 20000.0  # larger non-building polygons (parks, cemeteries) link only the building at the point
VENUE_MAX_M2 = 800000.0  # a venue (stadium, pool, cemetery) links its buildings up to this size
VENUE_KINDS = {"sports", "pool", "cemetery"}
# a marker stands on the roof of the building its point lies in (a mural's point sits on the wall
# line, so within this margin); 8 m also caught taller neighbours and left pins floating (user 2026-12-02)
ROOF_NEAR_M = 1.5


def fetch(ctx: Context):
    return osm.fetch(ctx)


def city_bbox_5514() -> tuple[float, float, float, float]:
    w, s, e, n = AREAS["city"].bbox
    t = wgs84_to_5514()
    xs, ys = t.transform([w, w, e, e], [s, n, s, n])
    return (min(xs), min(ys), max(xs), max(ys))


def run_checks(ctx: Context, bld=None) -> tuple[list[tuple[str, dict]], list[cc.Check], dict]:
    records = load_records()
    bbox = city_bbox_5514()
    shapes = read_shapes(osm.fetch(ctx), cc.osm_refs(records), bbox, ctx.paths.area_root() / "content_cache")
    wd = cc.wikidata_points(cc.wikidata_ids(records), ctx.paths.raw("wikidata"))
    if bld is None:
        bld = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings")
    walls = shapely.STRtree(shapely.boundary(bld.geometry.to_numpy()))
    checks = cc.check_records(records, {k: g for k, (g, _) in shapes.items()}, wd, bbox, walls)
    return records, checks, shapes


def link_buildings(
    points: np.ndarray, refs: list[str | None], shapes: dict, bld, venue: list[bool] | None = None
) -> list[list[int]]:
    """Building ids per record: by OSM id, else the building polygon the record names, else the
    building under the point."""
    geoms = bld.geometry.to_numpy()
    ids = bld["building_id"].to_numpy()
    by_osm: dict[str, list[int]] = {}
    if "osm_id" in bld:
        for o, b in zip(bld["osm_id"], ids, strict=True):
            if isinstance(o, str):
                by_osm.setdefault(o, []).append(int(b))
    tree = shapely.STRtree(geoms)
    out: list[list[int]] = []
    for p, ref in zip(points, refs, strict=True):
        key = cc.osm_key(ref) if ref else None
        if key and key in by_osm:
            out.append(sorted(by_osm[key]))
            continue
        shape, is_building = shapes.get(key, (None, False)) if key else (None, False)
        if shape is not None and shape.geom_type in ("Polygon", "MultiPolygon"):
            limit = VENUE_MAX_M2 if venue and venue[len(out)] else LINK_MAX_M2
            if is_building or shapely.area(shape) <= limit:
                cand = tree.query(shape, predicate="intersects")
                share = shapely.area(shapely.intersection(geoms[cand], shape)) / np.maximum(
                    shapely.area(geoms[cand]), 1e-6
                )
                hit = sorted(int(b) for b in ids[cand[share >= LINK_SHARE]])
                if hit:
                    out.append(hit)
                    continue
        under = tree.query(p, predicate="within")
        out.append(sorted(int(b) for b in ids[under]))
    return out


def roof_tops(points: np.ndarray, bld) -> np.ndarray:
    """Highest eave (absolute m) of the buildings within ROOF_NEAR_M of each point, NaN where none."""
    # the eave (main roof line), not the ridge: a museum's ridge is its dome top, a pin there floated
    top = (bld["base_elev"] + bld["eave_h"]).to_numpy(dtype=float)
    tree = shapely.STRtree(bld.geometry.to_numpy())
    pi, bi = tree.query(points, predicate="dwithin", distance=ROOF_NEAR_M)
    out = np.full(len(points), np.nan)
    for p, b in zip(pi, bi, strict=True):
        if not np.isnan(top[b]) and not top[b] <= out[p]:
            out[p] = top[b]
    return out


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE) / "out"
    out.mkdir(parents=True, exist_ok=True)
    rep = StageReport()
    bld = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings")
    records, checks, shapes = run_checks(ctx, bld)
    failed = [c for c in checks if not c.ok]
    rep.counts["coordinate_checks"] = cc.summary(checks)
    if failed:
        lines = [f"{c.file}:{c.id}: {'; '.join(c.problems)}" for c in failed]
        raise RuntimeError("coordinate check failed:\n  " + "\n  ".join(lines))

    # nothing confirmed these positions (low confidence, no ids, not on a building): not shipped
    unchecked = {(c.file, c.id) for c in checks if c.unchecked}
    rep.counts["not_shipped_unchecked"] = sorted(f"{f}:{i}" for f, i in unchecked)
    content = merged([(f, r) for f, r in records if (f, str(r.get("id"))) not in unchecked])
    pts = np.array([cc.record_point(r) for _, r in content], dtype=object)
    area = area_polygon(ctx)
    in_area = shapely.contains(area, pts) if len(pts) else np.zeros(0, bool)
    scene = to_scene(pts) if len(pts) else pts
    sx, sz = shapely.get_x(scene), shapely.get_y(scene)
    dem = load_dem(ctx, "dem2")
    y = sample_dem(dem, sx, sz) if len(pts) else np.zeros(0)

    roofs = roof_tops(pts, bld) if len(pts) else np.zeros(0)
    # a stadium's stands, a pool hall, a cemetery's chapels: their buildings show the venue's record
    venue = [t == "place" and r.get("type") in VENUE_KINDS for t, r in content]
    links = link_buildings(pts, [r["location"].get("osm") for _, r in content], shapes, bld, venue)
    era = pd.read_csv(ctx.paths.build("04_era_classify") / "era.csv", usecols=["building_id", "notable_id"])
    notable: dict[str, list[int]] = {}
    for b, n in zip(era["building_id"], era["notable_id"], strict=True):
        if isinstance(n, str):
            notable.setdefault(n, []).append(int(b))
    recs = []
    for i, (rtype, r) in enumerate(content):
        bl = sorted(set(links[i]) | set(notable.get(r["id"], []))) if in_area[i] else []
        rec = record(rtype, r, (float(sx[i]), float(sz[i])), float(y[i]), bool(in_area[i]), bl)
        rec["roof"] = None if np.isnan(roofs[i]) else round(float(roofs[i]), 1)
        recs.append(rec)
    data = content_json(recs, rep.counts["coordinate_checks"], ctx.area.name)
    data["districts"] = districts_json(load_curated("districts_econ"))
    data["radio"] = radio_json(load_curated("radio_stations"))
    rep.counts["radio_stations"] = len(data["radio"])
    rep.counts["district_econ_records"] = len(data["districts"])
    blob = gzip.compress(json.dumps(data, ensure_ascii=False, sort_keys=True).encode(), mtime=0)
    (out / "content.json.gz").write_bytes(blob)
    rep.outputs["content.json.gz"] = str(len(blob))
    doc, rep.counts["greens"] = greens.build(ctx, dem, to_scene(bld.geometry.to_numpy()))
    rep.outputs["greens.json"] = write_json(doc, out / "greens.json")
    ground = fairs.load(ctx)
    doc, rep.counts["animals"] = animals.build(ctx, ground)
    rep.outputs["animals.json"] = write_json(doc, out / "animals.json")
    doc, rep.counts["projects"] = projects.build(ctx, ground)
    rep.outputs["projects.json"] = write_json(doc, out / "projects.json")
    doc, rep.counts["overview"] = overview.build(ctx)
    town, rep.counts["homes"] = homes.build(ctx)
    rep.outputs["homes.json"] = write_json(town, out / "homes.json")
    rep.outputs["overview.json"] = write_json(doc, out / "overview.json")
    doc, rep.counts["zoo"] = zoo.build(ctx, ground, bld)
    if rep.counts["zoo"]["problems"]:
        raise RuntimeError("zoo check failed:\n  " + "\n  ".join(rep.counts["zoo"]["problems"]))
    rep.outputs["zoo.json"] = write_json(doc, out / "zoo.json")
    rep.counts |= {
        "records": len(recs),
        "in_area": int(in_area.sum()),
        "linked_to_buildings": sum(1 for r in recs if r["buildings"]),
        "by_type": data["meta"]["counts"],
        "bytes_gz": len(blob),
    }
    return rep


def stats(ctx: Context) -> list[str]:
    p = ctx.paths.build(STAGE) / "out" / "content.json.gz"
    if not p.exists():
        return []
    meta = json.loads(gzip.decompress(p.read_bytes()))["meta"]
    return [f"CHECK {f}: {s['ok']}/{s['total']} ok" for f, s in meta["checks"].items()]
