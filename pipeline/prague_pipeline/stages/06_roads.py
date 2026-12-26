"""06_roads: OSM -> drivable simulation graph + render layers (all ways, rail incl. tram tracks).

The graph is the largest strongly connected component of the car-drivable ways in the read extent
(area + READ_MARGIN), clipped to the area + GRAPH_BUFFER and pruned again; `area_edges_pruned` counts
edges inside the area that could not stay (dead-end one-ways, private loops). Roads cut off at the clip
line count as joined outside it, so the dual carriageways leaving the area keep both directions.
Before the prune, roads/cleanup.py drops doubled paths and snaps false dead ends; after it, kinked
junction approaches are simplified (M6b). Columns: docs/schemas.md.
"""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from .. import osm
from ..boundaries import area_bbox, area_polygon
from ..context import Context, StageReport
from ..crs import gdf_to_5514, geoms_to_5514
from ..ids import stable_ids
from ..io import read_layer, write_layer
from ..roads import cleanup, netcheck
from ..roads.attrs import drivable_mask, flip_side, merge_key, road_attributes, tunnel_tags
from ..roads.clearance import Clearance
from ..roads.graph import chain_coords, coord_keys, key_lonlat, merge_degree2, split, strong_component

STAGE = "06_roads"
DEPENDS = ["01_boundaries", "03_buildings"]
GPKG = "roads.gpkg"
READ_MARGIN = 1500.0  # read roads well beyond the area so the graph is cut far from it
GRAPH_BUFFER = 1000.0  # graph = SCC edges touching the area buffered by this
RENDER_BUFFER = 100.0
TRAM_SNAP_M = 4.0  # an edge carries tram tracks if >= half of it lies within this of a tram track
RENDER_ATTRS = (
    "width_m",
    "width_estimate",
    "bridge",
    "tunnel",
    "passage",
    "layer",
    "surface",
    "crossing_kind",
)
PATH_KINDS = ("pedestrian", "footway", "path", "cycleway", "steps", "bridleway")  # keep a dead end closed
RAIL_KINDS = {"rail", "tram", "subway", "light_rail", "funicular", "narrow_gauge", "monorail"}


def fetch(ctx: Context):
    return osm.fetch(ctx)


def _signals(path, bbox) -> np.ndarray:
    pts = osm.read(path, "points", bbox, where="highway = 'traffic_signals'", to_5514=False)
    return coord_keys(shapely.get_x(pts.geometry.to_numpy()), shapely.get_y(pts.geometry.to_numpy()))


def _closures(path, bbox, lines: gpd.GeoDataFrame) -> tuple[np.ndarray, np.ndarray]:
    """Barrier points and lines, and non-car paths (EPSG:5514): a gap they mark is not snapped."""
    pts = osm.read(path, "points", bbox, where="barrier IS NOT NULL")
    bl = lines[lines["barrier"].notna()]
    walk = lines[lines["highway"].isin(PATH_KINDS)]
    barriers = np.r_[pts.geometry.to_numpy(), geoms_to_5514(bl.geometry.to_numpy())]
    return barriers, geoms_to_5514(walk.geometry.to_numpy())


def clean_network(edges: gpd.GeoDataFrame, barriers, paths) -> tuple[gpd.GeoDataFrame, dict]:
    """Doubled paths and false dead ends (before the strong-component prune)."""
    edges, a = cleanup.drop_doubles(edges)
    edges, b = cleanup.snap_gaps(edges, barriers, paths)
    orphan = ~netcheck.components(edges["u_key"].to_numpy(), edges["v_key"].to_numpy())
    return edges, {**a, **b, "orphan_edges_before_pruning": int(orphan.sum())}


def build_graph(lines_wgs84: gpd.GeoDataFrame, signals: np.ndarray) -> tuple[gpd.GeoDataFrame, dict]:
    """Drivable ways (WGS84) -> merged edges in EPSG:5514 with attributes and node keys."""
    attrs = road_attributes(lines_wgs84)
    geoms = lines_wgs84.geometry.to_numpy().copy()
    back = attrs["oneway"].to_numpy() == -1
    geoms[back] = shapely.reverse(geoms[back])  # oneway=-1 becomes a forward one-way
    attrs.loc[back, "oneway"] = 1
    attrs.loc[back, "sidewalk_side"] = flip_side(
        attrs.loc[back, "sidewalk_side"].to_numpy()
    )  # right is now left
    seg = split(geoms, forced=signals)
    key = merge_key(attrs).to_numpy()
    chains = merge_degree2(seg, key[seg.way], attrs["oneway"].to_numpy()[seg.way] != 0, signals)
    rows, lines = [], []
    side_way = attrs["sidewalk_side"].to_numpy()
    turn_f, turn_b = attrs["turn_fwd"].to_numpy(), attrs["turn_bwd"].to_numpy()
    side_conflicts = 0
    osm_ids = lines_wgs84["osm_id"].to_numpy()
    for segs, rev in chains:
        coords = chain_coords(seg, segs, rev)
        first, last = segs[0], segs[-1]
        u = int(seg.v[first]) if rev[0] else int(seg.u[first])
        v = int(seg.u[last]) if rev[-1] else int(seg.v[last])
        ways = sorted({osm_ids[seg.way[s]] for s in segs})
        # sidewalk side seen along the merged edge: a way run backwards swaps right and left; ways digitised
        # against each other that disagree leave it unknown
        sides = {
            int(flip_side(side_way[seg.way[s]]) if r else side_way[seg.way[s]])
            for s, r in zip(segs, rev, strict=True)
        }
        side_conflicts += len(sides) > 1
        # the arrows that count are those of the way that reaches the junction at each end
        tf = (turn_b if rev[-1] else turn_f)[seg.way[last]]
        tb = (turn_f if rev[0] else turn_b)[seg.way[first]]
        side = sides.pop() if len(sides) == 1 else -1
        rows.append((seg.way[first], u, v, ";".join(ways), len(segs), side, int(tf), int(tb)))
        lines.append(coords)
    df = pd.DataFrame(
        rows, columns=["way_row", "u_key", "v_key", "osm_ways", "segments", "side_chain", "tf", "tb"]
    )
    edges = gpd.GeoDataFrame(
        pd.concat([df, attrs.iloc[df["way_row"].to_numpy()].reset_index(drop=True)], axis=1),
        geometry=shapely.linestrings(
            np.vstack(lines), indices=np.repeat(np.arange(len(lines)), [len(c) for c in lines])
        )
        if lines
        else [],
        crs="EPSG:5514",
    )
    edges["sidewalk_side"] = edges.pop("side_chain")
    edges["turn_fwd"], edges["turn_bwd"] = edges.pop("tf"), edges.pop("tb")
    info = {"segments": len(seg.u), "edges_merged": len(edges), "sidewalk_side_conflicts": side_conflicts}
    return edges.drop(columns=["way_row"]), info


def _scc(edges: gpd.GeoDataFrame, clip) -> tuple[np.ndarray, int]:
    """The strong component, with every node beyond `clip` joined to the others by the roads outside."""
    keys = np.unique(np.r_[edges["u_key"], edges["v_key"]])
    pts = geoms_to_5514(shapely.points(*key_lonlat(keys)))
    outside = keys[~shapely.contains_xy(clip, shapely.get_x(pts), shapely.get_y(pts))]
    return strong_component(
        edges["u_key"].to_numpy(), edges["v_key"].to_numpy(), edges["oneway"].to_numpy(), outside
    )


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE)
    path = fetch(ctx)
    bbox = area_bbox(ctx, READ_MARGIN)
    poly = area_polygon(ctx)
    lines = osm.read(path, "lines", bbox, to_5514=False)

    drivable = lines[drivable_mask(lines)].reset_index(drop=True)
    signals = _signals(path, bbox)
    edges, info = build_graph(drivable, signals)
    edges, fixes = clean_network(edges, *_closures(path, bbox, lines))
    # prune on the whole read extent first, so cuts happen ~1.5 km away; then clip and prune the
    # new stubs at the clip line (far from the area) once more
    in_area = shapely.intersects(edges.geometry.to_numpy(), poly)
    area_ids = set(edges.index[in_area])
    clip = poly.buffer(GRAPH_BUFFER)
    in_scc, n_comp = _scc(edges, clip)
    edges = edges[in_scc]
    edges = edges[shapely.intersects(edges.geometry.to_numpy(), clip)]
    edges = edges[_scc(edges, clip)[0]]
    edges, kinks = cleanup.simplify_junctions(edges, edges["roundabout"].to_numpy())
    area_kept = len(area_ids & set(edges.index))
    pruned_in_area = len(area_ids) - area_kept
    edges = edges.reset_index(drop=True)

    node_keys = np.unique(np.r_[edges["u_key"], edges["v_key"]])
    lon, lat = key_lonlat(node_keys)
    node_ids = stable_ids([str(k) for k in node_keys.tolist()])  # key = OSM vertex at 1e-7 deg
    nid = dict(zip(node_keys.tolist(), node_ids.tolist(), strict=True))
    edges["u"] = edges["u_key"].map(nid).astype("int64")
    edges["v"] = edges["v_key"].map(nid).astype("int64")
    edges["length_m"] = edges.geometry.length.round(2)
    edges["edge_id"] = stable_ids(
        edges["osm_ways"].str.split(";").str[0]
        + ":"
        + edges["u"].astype(str)
        + ":"
        + edges["v"].astype(str)
        + ":"
        + edges["segments"].astype(str)
    )

    rail_all = osm.read(path, "lines", area_bbox(ctx, RENDER_BUFFER), where="railway IS NOT NULL")
    rail = rail_all[rail_all["railway"].isin(list(RAIL_KINDS))]
    rail = (
        gpd.GeoDataFrame(
            {
                "osm_id": rail["osm_id"],
                "railway": rail["railway"],
                "name": rail["name"],
                "service": rail["service"],
                "bridge": rail["bridge"].notna(),
                "tunnel": tunnel_tags(rail["tunnel"])[0],
                "passage": tunnel_tags(rail["tunnel"])[1],
                "layer": rail["layer"],
            },
            geometry=rail.geometry,
            crs="EPSG:5514",
        )
        .sort_values("osm_id")
        .reset_index(drop=True)
    )
    tram = rail[(rail["railway"] == "tram") & ~rail["tunnel"]]
    if len(tram):
        zone = shapely.union_all(tram.geometry.to_numpy()).buffer(TRAM_SNAP_M)
        inside = shapely.length(shapely.intersection(edges.geometry.to_numpy(), zone))
        edges["tram"] = inside >= 0.5 * edges["length_m"].to_numpy()
    else:
        edges["tram"] = False

    deg = pd.concat([edges["u"], edges["v"]]).value_counts()
    sig = set(signals.tolist())
    t = gpd.GeoSeries(geoms_to_5514(shapely.points(lon, lat)), crs="EPSG:5514")
    nodes = (
        gpd.GeoDataFrame(
            {
                "node_id": node_ids,
                "degree": pd.Series(node_ids).map(deg).fillna(0).astype(int).to_numpy(),
                "signals": np.isin(node_keys, list(sig)),
            },
            geometry=t,
            crs="EPSG:5514",
        )
        .sort_values("node_id")
        .reset_index(drop=True)
    )

    keep_cols = [
        "edge_id",
        "u",
        "v",
        "highway",
        "class_id",
        "link",
        "name",
        "ref",
        "oneway",
        "roundabout",
        "length_m",
        "speed_mps",
        "speed_source",
        "lanes_fwd",
        "lanes_bwd",
        "lanes_estimate",
        "turn_fwd",
        "turn_bwd",
        "width_m",
        "width_estimate",
        "hgv",
        "maxweight_t",
        "maxheight_m",
        "bridge",
        "tunnel",
        "layer",
        "surface",
        "tram",
        "foot_no",
        "sidewalk_side",
        "osm_ways",
        "segments",
        "geometry",
    ]
    edges = edges[keep_cols].sort_values("edge_id").reset_index(drop=True)

    render = lines[
        lines["highway"].notna() & ~lines["highway"].isin(["proposed", "construction", "abandoned"])
    ]
    render = gdf_to_5514(render)
    render = render[shapely.intersects(render.geometry.to_numpy(), poly.buffer(RENDER_BUFFER))]
    rattrs = road_attributes(render)
    ways = gpd.GeoDataFrame(
        {
            "osm_id": render["osm_id"].to_numpy(),
            "highway": render["highway"].to_numpy(),
            "name": render["name"].to_numpy(),
            "drivable": drivable_mask(render),
            "area": render["area"].astype("string").str.lower().eq("yes").fillna(False).to_numpy(),
            **{c: rattrs[c].to_numpy() for c in RENDER_ATTRS},
        },
        geometry=render.geometry.to_numpy(),
        crs="EPSG:5514",
    )
    order = np.argsort(ways["osm_id"].to_numpy(), kind="stable")
    ways = ways.iloc[order].reset_index(drop=True)

    # car lanes off the house walls (roads/clearance.py), the same shift for ways, graph and nodes
    hw = ways["highway"]
    car = ways["drivable"].to_numpy() | hw.eq("busway").to_numpy() | hw.eq("service").to_numpy()
    fixed = (ways[["bridge", "tunnel", "passage"]].any(axis=1) | ways["layer"].ne(0)).to_numpy()
    lanes = (rattrs["lanes_fwd"] + rattrs["lanes_bwd"]).to_numpy()[order]
    houses = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings").geometry.to_numpy()
    car &= shapely.get_type_id(ways.geometry.to_numpy()) == 1
    clear = Clearance(ways.geometry.to_numpy()[car], lanes[car], fixed[car], shapely.force_2d(houses))
    ways["geometry"] = clear.move(ways.geometry.to_numpy(), only_shared=~car)
    edges["geometry"] = clear.move(edges.geometry.to_numpy())
    edges["length_m"] = edges.geometry.length.round(2)
    nodes["geometry"] = clear.move(nodes.geometry.to_numpy())

    rep = StageReport()
    for name, g in (("edges", edges), ("nodes", nodes), ("ways", ways), ("rail", rail)):
        rep.outputs[f"{GPKG}:{name}"] = write_layer(g, out / GPKG, name)
    km = edges["length_m"].sum() / 1000
    rep.counts = {
        "drivable_ways_read": len(drivable),
        "segments": info["segments"],
        "edges_after_merge": info["edges_merged"],
        "graph_edges": len(edges),
        "graph_nodes": len(nodes),
        "graph_km": round(float(km), 1),
        "area_edges": len(area_ids),
        "area_edges_pruned": pruned_in_area,
        "strong_components_before_pruning": n_comp,
        "oneway_share": round(float((edges["oneway"] == 1).mean()), 3),
        "speed_from_tag_share": round(float((edges["speed_source"] == "tag").mean()), 3),
        "hgv_restricted_edges": int((edges["hgv"] > 0).sum() + (edges["maxweight_t"] < 12).sum()),
        "signal_nodes": int(nodes["signals"].sum()),
        "tram_edges": int(edges["tram"].sum()),
        "foot_no_edges": int(edges["foot_no"].sum()),
        "sidewalk_side_counts": {
            int(k): int(n) for k, n in edges["sidewalk_side"].value_counts().sort_index().items()
        },
        "sidewalk_side_merge_conflicts": info["sidewalk_side_conflicts"],
        "crossing_ways_by_kind": {
            int(k): int(n) for k, n in ways["crossing_kind"].value_counts().sort_index().items()
        },
        "render_ways": len(ways),
        "rail_km_by_kind": {
            k: round(float(v) / 1000, 1)
            for k, v in rail.assign(l=rail.geometry.length).groupby("railway")["l"].sum().items()
        },
        "edges_by_class": edges["highway"].value_counts().sort_index().to_dict(),
        "network_fixes": {**fixes, **kinks},
        "lanes_off_houses": clear.counts(),
    }
    return rep
