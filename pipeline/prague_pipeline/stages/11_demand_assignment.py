"""11_demand_assignment: daily car demand (residents, estimated jobs, cordon trips), gravity
distribution, BPR/MSA assignment on the 06 graph and calibration to the TSK 2025 counts.

Writes links.csv (one row per directed link in network.bin order: link 2e = u -> v, 2e + 1 = v -> u),
zones.csv, calibration.json and meta.json. 14_pack turns links.csv into macro_flows.bin.gz. The whole
model is in prague_pipeline/demand/; every constant there is an estimate (docs/schemas.md).
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import shapely
import yaml

from ..areas import DATA_CURATED
from ..boundaries import area_polygon
from ..context import Context, StageReport
from ..demand import calibrate as cal
from ..demand import constants as K
from ..demand import model, network, zones
from ..demand.sections import Matcher
from ..io import read_layer, write_csv, write_json
from ..pack.classes import building_use_class

STAGE = "11_demand_assignment"
DEPENDS = ["01_boundaries", "03_buildings", "06_roads", "08_pois", "09_population"]
COUNTS_FILE = "traffic_counts.yaml"


def _inputs(ctx: Context, net: network.Net) -> zones.Zones:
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
    use = building_use_class(b["use_code"], b["osm_building"], b["residential"])
    fa = zones.floor_area(
        b["floor_area"].to_numpy(dtype=float),
        b["footprint_m2"].to_numpy(dtype=float),
        b["floors"].to_numpy(dtype=float),
    )
    pois = read_layer(ctx.paths.build("08_pois") / "pois.gpkg", "pois", columns=["category"])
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
    )


def _records() -> list[dict]:
    path = DATA_CURATED / COUNTS_FILE
    return yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else []


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    net = network.load(ctx, area_polygon(ctx))
    z = _inputs(ctx, net)
    ctx.log.info(
        "[%s] %s: %d edges, %d links, %d internal zones, %d cordon zones, %.0f residents, %.0f jobs",
        ctx.area.name, STAGE, net.n_edges, int(net.valid.sum()), z.n_int, z.n_ext, z.pop.sum(), z.jobs.sum(),
    )  # fmt: skip
    prep = model.prepare(net, z)

    matched, unmatched = cal.match_records(Matcher(net), _records())
    ctx.log.info("[%s] counts matched: %d, unmatched: %d", ctx.area.name, len(matched), len(unmatched))
    if matched:
        factors, final, history = cal.calibrate(prep, matched)
    else:
        factors, final, history = np.ones(len(K.GROUPS)), model.run(prep, np.ones(len(K.GROUPS))), []
    tot, _ = cal.evaluate(final, matched) if matched else (np.zeros(0), None)
    rows, summary = cal.report_rows(matched, tot)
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

    daily = final.daily
    total = daily.sum(axis=0)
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
            "daily_internal": daily[0].round(1),
            "daily_cordon_major": daily[1].round(1),
            "daily_cordon_minor": daily[2].round(1),
            "daily_through": daily[3].round(1),
            "vc_peak": np.divide(final.peak.sum(axis=0), cap, out=np.zeros(net.n_links), where=cap > 0).round(
                3
            ),
        }
    )
    rep = StageReport()
    rep.outputs["links.csv"] = write_csv(links, out / "links.csv")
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
    rep.outputs["calibration.json"] = write_json(calib, out / "calibration.json")
    vkt = float((total * net.link_len()).sum() / 1000)
    meta = {
        "version": 1,
        "constants": K.meta(),
        "groups": list(K.GROUPS),
        "factors": [round(float(f), 5) for f in factors],
        "run": final.info,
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
        "factors": meta["factors"],
        "links": net.n_links,
        "links_loaded": int((total > 0).sum()),
        "counts_matched": summary["matched"],
        "counts_unmatched": len(unmatched),
        "share_within_25pct": summary["share_within_25pct"],
        "median_ratio": summary["median_ratio"],
        "max_daily_flow": round(float(total.max())),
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
        f"median model/count {sm['median_ratio']}"
    ]
    worst = sorted(s["records"], key=lambda r: abs(np.log(max(r["ratio"], 1e-3))), reverse=True)[:5]
    lines += [
        f"  worst {r['street']} {r['between']}: model {r['model']} vs {r['count']} (x{r['ratio']})"
        for r in worst
    ]
    lines += [f"  unmatched {u['street']} {u['between']}: {u['reason']}" for u in s["unmatched"]]
    return lines
