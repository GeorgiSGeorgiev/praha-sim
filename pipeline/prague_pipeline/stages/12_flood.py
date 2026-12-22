"""12_flood: water surface of the Vltava per discharge, flood extent on a 5 m grid with and without
barriers, and the discharge at which every cell first gets wet (docs/schemas.md, "12_flood").

Inputs: IPR flood lines Q5/Q20/Q50/Q100 (2009 maps, no barriers), the observed June 2013 extent and the
flood-protection lines (CC BY 4.0, "data base © IPR Praha"); the DEM (02), the river's water polygon (07)
and its OSM centreline. The grid is axis-aligned in the runtime (scene) frame, not in EPSG:5514, because
the web reads it there. Method and weak points: flood/profile.py, flood/model.py.
"""

from __future__ import annotations

import json

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from .. import osm
from ..boundaries import area_bbox, area_polygon
from ..context import Context, StageReport
from ..fetch.arcgis import paged_transport
from ..fetch.common import ensure
from ..fetch.sources import IPR_FLOOD_LAYERS, ipr_flood
from ..flood import barriers as barriers_model
from ..flood import inputs, model, profile, validate
from ..flood.grid import FloodGrid, propagate_labels, rasterize_lines, rasterize_polygons
from ..io import write_json, write_layer
from ..pack.frame import krovak_to_scene, scene_to_krovak, to_scene
from ..terrain import load_dem

STAGE = "12_flood"
DEPENDS = ["01_boundaries", "02_terrain", "06_roads", "07_landuse"]
FETCH_MARGIN_M = 1500.0
GRID_MARGIN_M = 150.0
KEEP_MARGIN_M = 100.0  # cells reported around the area
BARRIER_MARGIN_M = 200.0
STEPS = [1500.0, 2230.0, 2720.0, 3440.0, 4020.0, 4600.0, 5160.0, 6000.0]  # m3/s
SCENARIOS = (("q5", 1770.0), ("q20", 2720.0), ("q50", 3440.0), ("q100", 4020.0))  # IPR flood lines
CHECKS = (("q5", 1770.0), ("q20", 2720.0), ("q50", 3440.0), ("q100", 4020.0))  # without barriers
OBSERVED_2013 = 3210.0  # m3/s at Chuchle, with the barriers of 2013
DESIGN_Q = 5160.0  # the 2002 peak; barriers are designed for it plus the freeboard
FREEBOARD_M = 0.3
QUANT = 5  # discharges are stored in multiples of this (m3/s)
LABEL_ITER = 360  # label growth, about 1.8 km from the river
NEVER_U16 = 65535
CHANNEL_BED_BELOW_M = 0.5  # channel cells are given a bed this far under the lowest step


def fetch(ctx: Context) -> dict:
    bbox = area_bbox(ctx, FETCH_MARGIN_M)
    got = {
        n: ensure(ctx, "ipr_flood", ipr_flood(n, bbox), transport=paged_transport) for n in IPR_FLOOD_LAYERS
    }
    got["osm"] = osm.fetch(ctx)
    return got


def qu16(q: np.ndarray) -> np.ndarray:
    """Discharges (inf = never) -> u16 in multiples of QUANT m3/s, 65535 = never."""
    fin = np.isfinite(q)
    out = np.full(len(q), NEVER_U16, dtype=np.uint16)
    out[fin] = np.clip(np.rint(q[fin] / QUANT) * QUANT, 0, NEVER_U16 - QUANT).astype(np.uint16)
    return out


def nearest(points: np.ndarray, targets: np.ndarray) -> np.ndarray:
    out = np.empty(len(points), dtype=np.int64)
    for i in range(0, len(points), 20000):
        d = ((points[i : i + 20000, None, :] - targets[None]) ** 2).sum(-1)
        out[i : i + 20000] = d.argmin(1)
    return out


def _scene_zone(path):
    zone = inputs.zone_geometry(path)
    return None if zone is None else to_scene(np.array([zone], dtype=object))[0]


def scene_xy(xy5514: np.ndarray) -> np.ndarray:
    x, z = krovak_to_scene(xy5514[:, 0], xy5514[:, 1])
    return np.column_stack([x, z])


def station_profile(ctx, got, dem, line, chan, barrier_geom, n_st, rep: dict):
    """(scenario profiles (4, stations), ladder (len(STEPS), stations)): water surface in m Bpv."""
    clip = shapely.box(dem.bounds[0] + 20, dem.bounds[1] + 20, dem.bounds[2] - 20, dem.bounds[3] - 20)
    bank = shapely.union_all(chan) if len(chan) else None
    wse = np.full((len(SCENARIOS), n_st), np.nan)
    for i, (name, _) in enumerate(SCENARIOS):
        zone = inputs.zone_geometry(got[name])
        if zone is None:
            ctx.warn(f"12_flood: no {name} flood line in the fetched layer")
            rep[name] = {"points": 0, "stations_with_data": 0}
            continue
        xy, h = profile.boundary_points(shapely.intersection(zone, clip), dem, bank, barrier_geom)
        far = (
            shapely.dwithin(shapely.points(xy), shapely.boundary(clip), 3.0) if len(xy) else np.zeros(0, bool)
        )
        near = shapely.dwithin(shapely.points(xy), line, 1500.0) if len(xy) else np.zeros(0, bool)
        xy, h = xy[~far & near], h[~far & near]
        chain = shapely.line_locate_point(line, shapely.points(xy)) / profile.STATION_M if len(xy) else h
        wse[i], counts = profile.station_medians(chain, h, n_st)
        rep[name] = {"points": len(h), "stations_with_data": int((~np.isnan(wse[i])).sum())}
    if np.isnan(wse).all():
        raise RuntimeError("12_flood: no flood-line edge on dry ground found; the profile has no data")
    anchors = profile.profile(wse)
    for i, (name, _) in enumerate(SCENARIOS):
        rep[name]["wse_range_m"] = [round(float(anchors[i].min()), 2), round(float(anchors[i].max()), 2)]
    return anchors, profile.ladder(STEPS, np.array([q for _, q in SCENARIOS]), anchors)


def _with_extra(barriers: gpd.GeoDataFrame, extra: list) -> gpd.GeoDataFrame:
    """`barriers` with the lines `extra` (scene frame) appended as mobile ones."""

    def back(xy: np.ndarray) -> np.ndarray:
        return np.column_stack(scene_to_krovak(xy[:, 0], xy[:, 1]))

    add = gpd.GeoDataFrame(
        {"typ": [2] * len(extra)},
        geometry=shapely.transform(np.array(extra, dtype=object), back),
        crs=barriers.crs,
    )
    return gpd.GeoDataFrame(pd.concat([barriers, add], ignore_index=True), crs=barriers.crs)


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    got = fetch(ctx)
    area = area_polygon(ctx)
    dem = load_dem(ctx, "dem2")
    rep = StageReport()
    info: dict = {"steps_m3s": STEPS}
    line, cinfo = inputs.centreline(ctx, got["osm"], dem.bounds)
    info["centreline"] = cinfo
    if line is None or line.length < 3 * profile.STATION_M:
        ctx.warn("12_flood: no Vltava centreline inside the terrain; writing an empty flood model")
        write_json({"empty": True, "steps_m3s": STEPS}, out / "flood.json")
        write_json(info, out / "flood_report.json")
        rep.counts = {"empty": True}
        return rep

    chan = inputs.channel_polygons(ctx, line)
    barriers = inputs.read_ipr(got["ppo"])
    zone_clip = area.buffer(BARRIER_MARGIN_M)
    barriers = barriers[shapely.intersects(barriers.geometry.to_numpy(), zone_clip)].reset_index(drop=True)
    barrier_geom = shapely.union_all(barriers.geometry.to_numpy()) if len(barriers) else None
    st_s, st_xy = profile.stations(line)
    n_st = len(st_s)
    info["stations"] = n_st
    scen: dict = {}
    anchors, wse = station_profile(ctx, got, dem, line, chan, barrier_geom, n_st, scen)
    info["scenarios"] = scen
    info["wse_every_10th_station"] = {
        f"{int(s)}": [round(float(w), 2) for w in wse[:, i]]
        for i, s in zip(range(0, n_st, 10), st_s[::10], strict=False)
    }
    ctx.log.info(
        "[%s] %s: %d stations, %d barrier lines, %d channel polygons",
        ctx.area.name,
        STAGE,
        n_st,
        len(barriers),
        len(chan),
    )

    # the grid, in the scene frame ----------------------------------------------------------------
    area_scene = to_scene(np.array([area], dtype=object))[0]
    grid = FloodGrid.covering(area_scene.bounds, GRID_MARGIN_M)
    gx, gz = grid.centres()
    ge, gn = scene_to_krovak(gx, gz)
    ground = dem.sample(ge, gn).astype(np.float32)
    channel = rasterize_polygons(grid, to_scene(chan)) if len(chan) else np.zeros(grid.size, bool)
    st_scene = scene_xy(st_xy)
    seeds = np.flatnonzero(channel)
    label = np.full(grid.size, -1, dtype=np.int32)
    label[seeds] = nearest(np.column_stack([gx[seeds], gz[seeds]]), st_scene)
    label = propagate_labels(grid, label, LABEL_ITER).astype(np.int32)
    ctx.log.info(
        "[%s] %s: grid %d x %d, %d channel cells", ctx.area.name, STAGE, grid.nx, grid.nz, len(seeds)
    )

    # barriers ------------------------------------------------------------------------------------
    b_scene = to_scene(barriers.geometry.to_numpy()) if len(barriers) else np.empty(0, dtype=object)
    i_design = STEPS.index(DESIGN_Q)
    river = barriers_model.main_river(grid, channel)
    mapped = len(barriers)
    # the pieces that close the mapped lines are barriers like them (mobile, an estimate): water that stops
    # at a line nobody sees would look like a fault
    extra: list = []
    if mapped:
        depth = np.where(label >= 0, wse[i_design][np.maximum(label, 0)] - ground, -1.0)
        depth = np.nan_to_num(depth, nan=-1.0)
        extra = [
            *barriers_model.joints(b_scene),
            *barriers_model.ties(grid, depth, river, b_scene),
        ]
    if extra:
        b_scene = np.concatenate([b_scene, np.array(extra, dtype=object)])
        barriers = _with_extra(barriers, extra)
    walls = rasterize_lines(grid, b_scene)
    walls = barriers_model.close_gaps(grid, walls, river)
    along = grid.index_of(st_scene[:, 0], st_scene[:, 1])
    river = barriers_model.main_river(grid, channel, walls, along[along >= 0])
    crest = np.where(walls, wse[i_design][np.maximum(label, 0)] + FREEBOARD_M, -np.inf)
    mobile = (barriers["typ"].to_numpy() == 2) if len(barriers) else np.zeros(0, bool)

    q = np.array(STEPS)
    free = model.run_variant(grid, ground.astype(float), channel, label, wse, q)
    # what they keep dry: the ground the water could reach only across them, at the design flood
    shut = barriers_model.behind(grid, free[0.0] <= DESIGN_Q, river, walls)
    shut_q = barriers_model.crest_q(q, wse, label, i_design, FREEBOARD_M)
    held = model.run_variant(grid, ground.astype(float), channel, label, wse, q, walls, crest, shut, shut_q)
    cross = {"free": {t: qu16(v) for t, v in free.items()}, "bar": {t: qu16(v) for t, v in held.items()}}

    # validation ----------------------------------------------------------------------------------
    inside = rasterize_polygons(grid, [area_scene])
    zones = {n: (qq, _scene_zone(got[n])) for n, qq in CHECKS}
    zones["e2013"] = (OBSERVED_2013, _scene_zone(got["e2013"]))
    at_q = {n: profile.wse_at(qq, np.array([s for _, s in SCENARIOS]), anchors) for n, qq in CHECKS}
    checks, diag = validate.run(grid, zones, cross, inside, channel, label, ground, at_q)
    info["iou"] = checks
    info["diagnostics"] = diag
    area_km2 = {
        k: [
            round(float(((cross[k][0.0].astype(float) <= s) & inside).sum() * grid.cell**2 / 1e6), 3)
            for s in STEPS
        ]
        for k in ("free", "bar")
    }
    info["wet_km2_in_area_by_step"] = area_km2
    info["note_2002_extent"] = "no open polygon of the August 2002 extent exists; not validated"
    info["estimates"] = {
        "above_q100": "stage rise from the Chuchle gauge curve (ČHMÚ SPA levels, 2002 peak), estimate",
        "below_q5": "stage fall from the same gauge curve, estimate",
        "barrier_crest": f"WSE at {DESIGN_Q:.0f} m3/s + {FREEBOARD_M} m (navrh_q of the layer not used)",
    }

    # outputs -------------------------------------------------------------------------------------
    bl = gpd.GeoDataFrame(
        {
            "typ": barriers["typ"].to_numpy() if len(barriers) else [],
            "druh": barriers["druh"].to_numpy() if len(barriers) else [],
            "navrh_q": barriers["navrh_q"].to_numpy() if len(barriers) else [],
            "mobile": mobile,
        },
        geometry=barriers.geometry.to_numpy() if len(barriers) else [],
        crs="EPSG:5514",
    )
    if len(bl):
        tops = []
        for g in b_scene:
            p = shapely.get_coordinates(shapely.segmentize(g, 5.0))
            idx = grid.index_of(p[:, 0], p[:, 1])
            lab = label[idx[idx >= 0]]
            lab = lab[lab >= 0]
            tops.append(float(wse[i_design][lab].mean() + FREEBOARD_M) if len(lab) else np.nan)
        bl["top_m"] = tops
        bl["length_m"] = bl.geometry.length.round(1)
    rep.outputs["barriers.gpkg"] = write_layer(bl, out / "barriers.gpkg", "barriers")
    bed = (wse[0] - CHANNEL_BED_BELOW_M)[np.maximum(label, 0)]
    arrays = {
        "ground": np.where(channel, np.minimum(ground, bed), ground).astype(np.float32),
        "ground_raw": ground,
        "label": np.where(label >= 0, label, 65535).astype(np.uint16),
        "channel": channel,
        "inside": inside | (shapely.contains_xy(area_scene.buffer(KEEP_MARGIN_M), gx, gz)),
    }
    for key in ("free", "bar"):
        for t, v in cross[key].items():
            arrays[f"{key}_{int(round(t * 100))}"] = v
    np.savez_compressed(out / "cells.npz", **arrays)
    meta = {
        "empty": False,
        "grid": {"x0": grid.x0, "z0": grid.z0, "nx": grid.nx, "nz": grid.nz, "cell": grid.cell},
        "steps_m3s": STEPS,
        "stations_scene_m": np.round(st_scene, 2).tolist(),
        "chainage_m": st_s.tolist(),
        "wse_m": np.round(wse, 3).tolist(),
        "design": {"q": DESIGN_Q, "freeboard_m": FREEBOARD_M},
        "quant_m3s": QUANT,
    }
    rep.outputs["flood.json"] = write_json(meta, out / "flood.json")
    rep.outputs["flood_report.json"] = write_json(info, out / "flood_report.json")
    n_cells = int(arrays["inside"][np.isfinite(free[0.0])].sum())
    rep.counts = {
        "stations": n_st,
        "centreline_m": cinfo.get("length_m"),
        "grid": [grid.nx, grid.nz],
        "channel_cells": int(channel.sum()),
        "wet_cells_6000_without_barriers": n_cells,
        "wet_km2_in_area_by_step": area_km2,
        "barrier_lines": len(barriers),
        "barrier_lines_added": len(barriers) - mapped,
        "barrier_cells": int(walls.sum()),
        "cells_behind_barriers": int(shut.sum()),
        "iou": {k: (v["with_channel"]["iou"], v["land_only"]["iou"]) for k, v in checks.items()},
    }
    return rep


def stats(ctx: Context) -> list[str]:
    p = ctx.paths.build(STAGE) / "flood_report.json"
    if not p.exists():
        return []
    r = json.loads(p.read_text(encoding="utf-8"))
    lines = [f"CENTRELINE {r.get('centreline')}", f"STATIONS {r.get('stations')}"]
    for k, v in r.get("scenarios", {}).items():
        lines.append(f"PROFILE {k}: {v}")
    if "wse_every_10th_station" in r:
        lines.append(f"WSE per step at every 10th station: {r['wse_every_10th_station']}")
    for k, v in r.get("diagnostics", {}).items():
        lines.append(f"DIAG {k}: {v}")
    for k, v in r.get("iou", {}).items():
        m, ll = v["with_channel"], v["land_only"]
        bar = "with barriers" if v["barriers"] else "no barriers"
        lines.append(
            f"IOU {k:<24} {v['discharge']:.0f} m3/s {bar:<13} IoU {m['iou']} (land only {ll['iou']}), "
            f"recall {m['recall']}, precision {m['precision']}"
        )
    return lines
