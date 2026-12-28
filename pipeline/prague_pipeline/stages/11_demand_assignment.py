"""11_demand_assignment: daily car demand (residents, estimated jobs, cordon trips), gravity
distribution, BPR/MSA assignment on the 06 graph and a trip table fitted to the TSK 2025 counts.

Lorries over 3.5 t are a class of their own (demand/heavy.py): from the curated distribution centres,
assigned on the final congested times and scaled to the TSK slow-vehicle counts (links.csv daily_heavy).

Writes links.csv (one row per directed link in network.bin order: link 2e = u -> v, 2e + 1 = v -> u),
zones.csv, calibration.json and meta.json. 14_pack turns links.csv into macro_flows.bin.gz. The whole
model is in prague_pipeline/demand/; every constant there is an estimate (docs/schemas.md).
"""

from __future__ import annotations

import json
import os

import numpy as np
import pandas as pd
import shapely
import yaml

from ..areas import DATA_CURATED, _transformer
from ..boundaries import area_polygon
from ..boundaries import layer as boundary_layer
from ..context import Context, StageReport
from ..demand import calibrate as cal
from ..demand import constants as K
from ..demand import heavy, model, network, projects, zones
from ..demand.sections import Matcher
from ..demand.tsk import CountNetwork, rows_of
from ..era.build import load_curated
from ..io import read_layer, write_csv, write_json
from ..pack import truck_zones as tz
from ..pack.classes import use_classes

STAGE = "11_demand_assignment"
DEPENDS = ["01_boundaries", "03_buildings", "06_roads", "08_pois", "09_population"]
COUNTS_FILE = "traffic_counts.yaml"  # the 36 sections of M5, kept as a comparison over time
NETWORK_RECORDS = "tsk_sections_2025"  # every TSK section in and around the area: entries, fit and check


def _inputs(ctx: Context, net: network.Net, counts: CountNetwork | None = None) -> zones.Zones:
    b = read_layer(
        ctx.paths.build("03_buildings") / "buildings.gpkg",
        "buildings",
        columns=[
            "building_id",
            "use_code",
            "osm_building",
            "residential",
            "floor_area",
            "footprint_m2",
            "floors",
        ],
    )
    pop = pd.read_csv(
        ctx.paths.build("09_population") / "population.csv", usecols=["building_id", "population"]
    )
    b = b.merge(pop, on="building_id", how="left")
    c = shapely.centroid(b.geometry.to_numpy())
    pois = read_layer(ctx.paths.build("08_pois") / "pois.gpkg", "pois", columns=["building_id", "category"])
    use, _ = use_classes(b, pois)
    fa = zones.floor_area(
        b["floor_area"].to_numpy(dtype=float),
        b["footprint_m2"].to_numpy(dtype=float),
        b["floors"].to_numpy(dtype=float),
    )
    vis = pois["category"].map(K.VISITORS_PER_PLACE).fillna(0.0).to_numpy(dtype=float)
    keep = vis > 0
    pg = pois.geometry.to_numpy()[keep]
    return zones.build(
        net,
        np.column_stack([shapely.get_x(c), shapely.get_y(c)]),
        b["population"].fillna(0).to_numpy(),
        use,
        fa,
        np.column_stack([shapely.get_x(pg), shapely.get_y(pg)]),
        vis[keep],
        counts,
    )


def _heavy_inputs(ctx: Context, net: network.Net) -> tuple[np.ndarray, np.ndarray]:
    """Distribution centres (EPSG:5514 xy) and, per 2E link, whether a through lorry is barred there."""
    sites = [
        r
        for r in load_curated("logistics_sites")
        if r.get("type") in K.HEAVY_SITE_TYPES and r.get("location")
    ]
    tr = _transformer("EPSG:4326", "EPSG:5514")
    xy = np.array([tr.transform(r["location"]["lon"], r["location"]["lat"]) for r in sites]).reshape(-1, 2)
    edges = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "edges", columns=["name"])
    ku = boundary_layer(ctx, "ku")
    acc, _ = tz.access_flags(
        load_curated("truck_rules"),
        ku["nazev"].to_numpy(dtype=object),
        ku.geometry.to_numpy(),
        edges["name"].to_numpy(dtype=object),
        edges.geometry.to_numpy(),
    )
    barred = (acc & (tz.ACC_TRUCK6 | tz.ACC_NO_TRANSIT12)) > 0
    return xy, np.repeat(barred, 2).astype(float)


def _records() -> list[dict]:
    path = DATA_CURATED / COUNTS_FILE
    return yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else []


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    net = network.load(ctx, area_polygon(ctx))
    tsk_net = CountNetwork(net, [r for rec in load_curated(NETWORK_RECORDS) for r in rows_of(rec)])
    counts = cal.network_counts(tsk_net)
    net.edge_counted = tsk_net.counted_edges(tsk_net.match()[0])
    z = _inputs(ctx, net, tsk_net)
    ctx.log.info(
        "[%s] %s: %d edges, %d links, %d internal zones, %d cordon zones, %.0f residents, %.0f jobs",
        ctx.area.name, STAGE, net.n_edges, int(net.valid.sum()), z.n_int, z.n_ext, z.pop.sum(), z.jobs.sum(),
    )  # fmt: skip
    prep = model.prepare(net, z)

    matched, unmatched = counts.matched, counts.unmatched
    ctx.log.info("[%s] sections matched: %d, unmatched: %d", ctx.area.name, len(matched), len(unmatched))
    trips, final, history = cal.calibrate(prep, counts)
    tot = cal.evaluate(final, matched)
    rows, summary = cal.report_rows(matched, tot, counts.held)
    m5, m5_bad = cal.match_records(Matcher(net), _records())
    m5_rows, m5_summary = cal.report_rows(m5, cal.evaluate(final, m5))
    ctx.log.info("[%s] sections: %s; the M5 sections: %s", ctx.area.name, summary, m5_summary)
    for r in rows:
        ctx.log.info(
            "  %-24s %-34s model %6d count %6d ratio %.2f",
            r["street"],
            " / ".join(r["between"]),
            r["model"],
            r["count"],
            r["ratio"],
        )
        r["note"] = r.pop("match")
    if summary["share_within_25pct"] is not None and summary["share_within_25pct"] < K.TARGET_SHARE:
        ctx.warn(
            f"calibration: {summary['share_within_25pct']:.0%} of the sections are within 25 % (target 70 %)"
        )

    sites_xy, barred = _heavy_inputs(ctx, net)
    hv = heavy.run(prep, final, matched, sites_xy, barred)
    ctx.log.info("[%s] heavy vehicles: %s", ctx.area.name, hv.info)
    recs = [r for r in load_curated("constructions") if not r.get("left_out")]
    to_xy = _transformer("EPSG:4326", "EPSG:5514").transform
    changes, table = projects.run(prep, trips, final, hv, recs, to_xy, sites_xy, barred)
    if missing := changes.info.get(projects.RING, {}).get("left_out"):
        ctx.warn(f"projects: the ring changes no traffic here, not in the road graph: {', '.join(missing)}")
    if os.environ.get("PP_CHECK_FLOWS"):
        changes.info["sum_against_full"] = projects.check(prep, trips, changes, table)
    ctx.log.info("[%s] projects: %s", ctx.area.name, changes.info)
    daily = final.daily
    total = daily.sum(axis=0)
    by_kind = dict(zip(K.GROUPS, daily, strict=True))
    cap = net.capacity()
    valid = net.valid
    links = pd.DataFrame(
        {
            "link": np.arange(net.n_links),
            "edge_id": np.repeat(net.edge_id, 2),
            "dir": np.tile([0, 1], net.n_edges),
            "from": net.link_from(),
            "to": net.link_to(),
            "cls": net.link_cls(),
            "lanes": net.lanes,
            "length_m": net.link_len().round(1),
            "speed_kmh": net.speed_kmh.astype(int),
            "ff_kmh": net.effective_kmh().round(2),
            "cap": cap.round(0).astype(int),
            "valid": valid.astype(int),
            "daily_flow": total.round(1),
            **{f"daily_{kind}": v.round(1) for kind, v in by_kind.items()},
            "daily_heavy": hv.daily.round(1),
            "vc_peak": np.divide(final.peak.sum(axis=0), cap, out=np.zeros(net.n_links), where=cap > 0).round(
                3
            ),
        }
    )
    rep = StageReport()
    rep.outputs["links.csv"] = write_csv(links, out / "links.csv")
    p, link = np.nonzero(np.maximum(np.abs(changes.cars), np.abs(changes.heavy) * 5) >= projects.MIN_CHANGE)
    flows = pd.DataFrame(
        {
            "project": np.array(changes.ids, dtype=object)[p],
            "link": link,
            "vehicles": changes.cars[p, link].round().astype(int),
            "lorries": changes.heavy[p, link].round().astype(int),
        }
    )
    rep.outputs["project_flows.csv"] = write_csv(flows, out / "project_flows.csv")
    zdf = pd.DataFrame(
        {
            "zone": np.arange(z.n),
            "kind": ["internal"] * z.n_int + ["cordon"] * z.n_ext,
            "x": np.concatenate([z.xy[:, 0], net.node_xy[z.ext_node, 0]]).round(1),
            "y": np.concatenate([z.xy[:, 1], net.node_xy[z.ext_node, 1]]).round(1),
            "residents": np.concatenate([z.pop, np.zeros(z.n_ext)]).round(1),
            "jobs": np.concatenate([z.jobs, np.zeros(z.n_ext)]).round(1),
            "attraction": np.concatenate([z.attr, np.zeros(z.n_ext)]).round(1),
            "cordon_daily_in": np.concatenate([np.zeros(z.n_int), z.ext_base]).round(0),
        }
    )
    rep.outputs["zones.csv"] = write_csv(zdf, out / "zones.csv")
    calib = {"summary": summary, "records": rows, "unmatched": unmatched, "rounds": history}
    calib["m5"] = {"summary": m5_summary, "records": m5_rows, "unmatched": m5_bad}
    calib["heavy"] = {"summary": hv.info, "records": hv.rows}
    rep.outputs["calibration.json"] = write_json(calib, out / "calibration.json")
    vkt = float((total * net.link_len()).sum() / 1000)
    meta = {
        "version": 1,
        "constants": K.meta(),
        "groups": list(K.GROUPS),
        "gates": {"total": z.n_ext, "counted": int(z.ext_counted.sum())},
        "run": final.info,
        "heavy": hv.info,
        "daily_vehicle_km": round(vkt),
        "edge_order": "06 edges layer order (= network.bin); link 2e = u->v, 2e+1 = v->u",
    }
    rep.outputs["meta.json"] = write_json(meta, out / "meta.json")
    rep.counts = {
        "internal_zones": z.n_int,
        "cordon_zones": z.n_ext,
        "residents": int(z.pop.sum()),
        "jobs_estimated": int(z.jobs.sum()),
        "trips_per_day": final.info["trips_per_day"],
        "through_trips_per_day": final.info["through_trips_per_day"],
        "daily_vehicle_km": round(vkt),
        "msa_gap": final.info["msa_gap"],
        "unreachable_veh_h": final.info["unreachable_veh_h"],
        "cordon_zones_counted": int(z.ext_counted.sum()),
        "cordon_volume_counted": round(float(z.ext_base[z.ext_counted].sum() / z.ext_base.sum()), 3)
        if z.n_ext
        else 0.0,
        "links": net.n_links,
        "links_loaded": int((total > 0).sum()),
        "counts_matched": summary["matched"],
        "counts_unmatched": len(unmatched),
        "share_within_25pct": summary["share_within_25pct"],
        "share_fitted": summary.get("share_fitted"),
        "share_held_out": summary.get("share_held_out"),
        "m5_sections_within_25pct": m5_summary["share_within_25pct"],
        "median_ratio": summary["median_ratio"],
        "max_daily_flow": round(float(total.max())),
        "heavy_trips_per_day": hv.info["trips_per_day"],
        "heavy_share_within_25pct": hv.info["share_within_25pct"],
        "projects": changes.info,
    }
    return rep


def stats(ctx: Context) -> list[str]:
    p = ctx.paths.build(STAGE) / "calibration.json"
    if not p.exists():
        return []
    s = json.loads(p.read_text(encoding="utf-8"))
    sm = s["summary"]
    lines = [
        f"CALIBRATION  {sm['matched']} sections matched, {len(s['unmatched'])} unmatched; "
        f"within ±25 %: {sm['within_25pct']} ({sm['share_within_25pct']}), target {sm['target']}; "
        f"fitted {sm.get('share_fitted')}, held out {sm.get('share_held_out')} of {sm.get('held_out')}; "
        f"median model/count {sm['median_ratio']}"
    ]
    worst = sorted(s["records"], key=lambda r: abs(np.log(max(r["ratio"], 1e-3))), reverse=True)[:5]
    lines += [
        f"  worst {r['street']} {r['between']}: model {r['model']} vs {r['count']} (x{r['ratio']})"
        for r in worst
    ]
    if "heavy" in s:
        h = s["heavy"]["summary"]
        lines.append(
            f"  heavy vehicles: {h['trips_per_day']} trips/day from {h['sites']} distribution centres, "
            f"factor {h['factor']}; slow-vehicle counts within ±25 %: {h['within_25pct']}/{h['matched']}"
        )
    lines += [f"  unmatched {u['street']} {u['between']}: {u['reason']}" for u in s["unmatched"]]
    return lines
