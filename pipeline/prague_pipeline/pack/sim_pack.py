"""Simulation globals written by 14_pack: network.bin.gz, transit.bin.gz, transitNames.json,
macro_flows.bin.gz, peds.bin.gz, logistics.json, fire.bin.gz, flood.bin.gz, city_events.json,
cycling.json, streetLife.json, garages.json, fairs.json, solids.json, kerbs.json, boats.json,
rail_signals.json, stops.json, furniture.json.

Heights come from the same deck and tunnel models the renderer draws (`pack/lines.py`), see
pack/sim_heights.py. Formats: docs/schemas.md ("Simulation globals").
"""

from __future__ import annotations

import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd
import shapely

from .. import osm
from ..boundaries import area_bbox, area_polygon
from ..context import Context, StageReport
from ..io import REPORT, read_json, read_layer
from ..terrain import Grid
from . import (
    boats,
    cycling,
    fairs,
    furniture,
    furniture_load,
    kerbs,
    path_slabs,
    peds_rules,
    rail_signals,
    sim_events,
    sim_fire,
    sim_flood,
    sim_flows,
    sim_logistics,
    sim_network,
    sim_peds,
    sim_transit,
    solids,
    staircases,
    statues,
    stops_load,
    street_life,
)
from . import lines as ln
from . import sim_heights as sh
from .aside import Aside
from .frame import krovak_to_scene
from .peds_deck import Drawn

BUDGET_BYTES = 3 * 1024 * 1024  # network + transit, gzip, for the pilot
PILOT_KM2 = 22.7


def garden_walls(lines: pd.DataFrame) -> np.ndarray:
    """The garden and city walls as drawn (areas of their thickness)."""
    w = lines[lines["kind"] == ln.KIND_WALL]
    return shapely.buffer(w["geometry"].to_numpy(), w["width_m"].to_numpy() / 2, cap_style="flat")


def write(
    ctx: Context,
    out: Path,
    lines: pd.DataFrame,
    bh: ln.BridgeHeights,
    th: ln.TunnelHeights,
    dem: Grid,
    rep: StageReport,
    foot=None,
    portals=None,
    walls: list | None = None,
    profiles=None,
    ground=None,
    barriers=((), ()),
    trees=None,
    ramps_of_paths=(),
    monuments=(),
    steps=None,
    tiles=None,
    openings=None,
) -> dict[str, str]:
    """Write the three files into `out`, add counts and hashes to `rep`; returns the index globals."""
    # what needs nothing of the rest runs beside it (pack/aside.py)
    river_job = Aside(ctx, lambda: boats.build(*boats.load(ctx)))
    rails_job = Aside(ctx, rail_signals.build, ctx)
    fire_job = Aside(ctx, sim_fire.build, ctx, area_polygon(ctx))
    hm = sh.HeightModel(lines, bh, th, dem)
    hm.profiles = profiles
    up = [] if steps is None else steps.stairs
    hm.walks = path_slabs.Walks([*ramps_of_paths, *(steps.walk if up else [])])
    bbox = area_bbox(ctx, 100.0)
    pts = osm.read(osm.fetch(ctx), "points", bbox, "amenity = 'parking_entrance'")
    e, n = shapely.get_x(pts.geometry.to_numpy()), shapely.get_y(pts.geometry.to_numpy())
    entrances = np.column_stack(krovak_to_scene(e, n)) if len(pts) else np.empty((0, 2))
    net, ncount, edge_geoms, edge_bridge, edge_tunnel, ramps = sim_network.build(
        ctx, hm, area_polygon(ctx), walls, foot, entrances, portals, ground, openings, garden_walls(lines)
    )
    ncount["parking_entrances"] = len(entrances)
    gate = sh.road_bridge_gate(edge_geoms, edge_bridge, edge_tunnel)
    transit_job = Aside(ctx, sim_transit.build, ctx, hm, gate)
    macro, mcount = sim_flows.build(ctx)
    pflows, pfcount = sim_flows.project_flows(ctx)
    water = peds_rules.load_water(ctx)
    halts, hcount, stairs, yard = stops_load.build(
        ctx,
        out,
        foot if foot is not None else np.empty(0, dtype=object),
        walls or [],
        trees if trees is not None else np.empty((0, 2)),
        water,
        ramps,
        ground if ground is not None else lambda x, z: hm.ground(np.column_stack([x, z])),
    )
    stand, scount, rows = furniture_load.build(
        ctx,
        yard.both.also(list(steps.room), "stairs") if up else yard.both,
        foot if foot is not None else np.empty(0, dtype=object),
        water,
        yard.ground,
        barriers[1],
    )
    things = yard.solid + furniture.solid(rows) + statues.things(list(monuments))
    things += steps.sides if up else []
    if trees is not None:
        things += [(q, 0.2, True) for q in solids.trunks(trees)]
    # where people sit: benches, wide stairs, the grass of the parks (web: sim/peds/seats.ts)
    seats = [r[:2] for r in (*rows["benches"], *rows["picnics"])]
    seats = np.array(seats + [q for q in map(staircases.sit, up) if q]).reshape(-1, 2)
    looked_at = [
        line.mean(axis=0) for line, _, _, deck in statues.things(list(monuments)) if deck is not None
    ]
    peds, pcount = sim_peds.build(
        ctx,
        hm,
        area_polygon(ctx),
        foot,
        portals,
        walls,
        stairs=stairs,
        seats=seats,
        widths=steps.widths if up else None,
        sights=np.array(looked_at).reshape(-1, 2),
        drawn=Drawn(tiles, lambda q: ground(q[:, 0], q[:, 1])) if tiles and ground is not None else None,
    )
    logistics, lcount = sim_logistics.build()
    fire, fcount = fire_job.result()
    flood, flcount = sim_flood.build(ctx, net, peds)
    cycle, ycount = cycling.build(ctx, net, peds, foot)
    walk_m = float(shapely.length(cycling.polylines(peds)).sum())
    life, slcount = street_life.build(walk_m, area_polygon(ctx).area / 1e6)
    area_scene = shapely.make_valid(fairs._scene([area_polygon(ctx)]))[0]
    solid, socount = solids.build(lines, *barriers, dem, peds, area_scene, water, things)
    roads = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "edges")
    fwd, bwd = (roads[c].fillna(1).to_numpy(dtype=int) for c in ("lanes_fwd", "lanes_bwd"))
    bwd = np.where(roads["oneway"].to_numpy(dtype=int) == 1, 0, bwd)
    strip = kerbs.bands(edge_geoms, fwd, bwd, np.asarray(edge_tunnel, dtype=bool))
    seg = solids.segments(json.loads(solid))
    kerb, kcount = kerbs.build(
        strip,
        foot if foot is not None else np.empty(0, dtype=object),
        seg[seg[:, 6] == 1][:, :4],
        # (a lamp or a bench at the kerb takes a parking space as a trunk does)
        np.vstack([trees if trees is not None else np.empty((0, 2)), furniture.at_kerb(rows)]),
    )
    plaza = fairs.load(ctx, solid, stand)
    fair, facount = fairs.build(plaza)
    river, bocount = river_job.result()
    plaza.berths = boats.berths(river)
    rails, rscount = rails_job.result()
    edge_names = roads["name"].fillna("").astype(str).tolist()
    if len(edge_names) != len(edge_geoms):
        ctx.warn(f"city events: {len(edge_names)} named edges against {len(edge_geoms)} edges; none matched")
        edge_names = [""] * len(edge_geoms)
    held = json.loads(fair)["fairs"]
    events, ecount = sim_events.build(ctx, hm, edge_names, edge_geoms, edge_bridge, edge_tunnel, plaza, held)
    tr, names, tcount = transit_job.result()
    files = {
        "network.bin.gz": net,
        "transit.bin.gz": tr,
        "transitNames.json": names,
        "macro_flows.bin.gz": macro,
        "project_flows.json": pflows,
        "peds.bin.gz": peds,
        "logistics.json": logistics,
        "fire.bin.gz": fire,
        "flood.bin.gz": flood,
        "city_events.json": events,
        "cycling.json": cycle,
        "streetLife.json": life,
        "fairs.json": fair,
        "solids.json": solid,
        "kerbs.json": kerb,
        "boats.json": river,
        "rail_signals.json": rails,
        "stops.json": halts,
        "furniture.json": stand,
        "staircases.json": staircases.encode(up),
        "garages.json": json.dumps({"version": 1, "ramps": ramps}, separators=(",", ":")).encode(),
    }
    for name, data in files.items():
        (out / name).write_bytes(data)
        rep.outputs[name] = hashlib.sha256(data).hexdigest()[:16]
    rep.counts["sim_network"] = ncount
    rep.counts["sim_transit"] = tcount
    rep.counts["sim_macro"] = mcount
    rep.counts["project_flows"] = pfcount
    rep.counts["sim_peds"] = pcount
    rep.counts["sim_cycling"] = ycount
    rep.counts["sim_street_life"] = slcount
    rep.counts["fairs"] = facount
    rep.counts["solids"] = socount
    rep.counts["kerbs"] = kcount
    rep.counts["stops"] = hcount
    rep.counts["furniture"] = scount
    rep.counts["boats"] = bocount
    rep.counts["rail_signals"] = rscount
    rep.counts["sim_logistics"] = lcount
    rep.counts["sim_fire"] = fcount
    rep.counts["sim_flood"] = flcount
    rep.counts["sim_events"] = ecount
    # (the budgets are the pilot's; the files grow with the ground and are read by district, pack/squares.py)
    grown = max(1.0, read_json(ctx.paths.build("01_boundaries") / REPORT)["counts"]["area_km2"] / PILOT_KM2)
    if len(flood) > grown * sim_flood.BUDGET_BYTES:
        ctx.warn(f"flood.bin.gz is {len(flood) / 1e6:.2f} MB, over its budget")
    if len(fire) > grown * sim_fire.BUDGET_BYTES:
        budget = grown * sim_fire.BUDGET_BYTES // 1024
        ctx.warn(f"fire.bin.gz is {len(fire) / 1e3:.0f} kB, over the {budget} kB budget")
    if len(macro) > grown * sim_flows.BUDGET_BYTES:
        ctx.warn(f"macro_flows is {len(macro) / 1e6:.2f} MB gz, over its budget")
    total = len(net) + len(tr)
    rep.counts["sim_bytes_network_transit"] = total
    rep.counts["sim_bytes_transit_names_gz"] = len(gzip.compress(names))
    if total > grown * BUDGET_BYTES:
        ctx.warn(
            f"network + transit are {total / 1e6:.2f} MB gz, "
            f"over the {grown * BUDGET_BYTES / 1e6:.1f} MB budget"
        )
    return {
        "network": "network.bin.gz",
        "transit": "transit.bin.gz",
        "transitNames": "transitNames.json",
        "macro": "macro_flows.bin.gz",
        "peds": "peds.bin.gz",
        "logistics": "logistics.json",
        "projectFlows": "project_flows.json",
        "fire": "fire.bin.gz",
        "flood": "flood.bin.gz",
        "cityEvents": "city_events.json",
        "garages": "garages.json",
        "stops": "stops.json",
        "furniture": "furniture.json",
        "staircases": "staircases.json",
        "cycling": "cycling.json",
        "streetLife": "streetLife.json",
        "fairs": "fairs.json",
        "solids": "solids.json",
        "kerbs": "kerbs.json",
        "boats": "boats.json",
        "railSignals": "rail_signals.json",
    }
