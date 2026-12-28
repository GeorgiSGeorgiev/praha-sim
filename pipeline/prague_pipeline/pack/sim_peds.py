"""peds.bin.gz (kind 5): the walkable graph and activity spots for the pedestrian simulation
(docs/schemas.md, "Simulation globals"). Graph from 06 `ways` (footways, pedestrian streets, steps, paths)
and 06 `edges` (the sidewalks of roads); spots in pack/peds_spots.py."""

from __future__ import annotations

import numpy as np
import shapely

from ..context import Context
from ..era.build import load_curated
from ..io import read_layer
from . import footfall as ff
from . import metro_stairs
from . import peds_clip as pc
from . import peds_cross as pcx
from . import peds_rules as pr
from . import portals as pt
from . import sim_heights as sh
from .binfmt import KIND_PEDS, Arr, encode_container, gzip_bytes
from .frame import krovak_to_scene, scene_to_krovak, to_scene
from .peds_deck import STEP_M, Drawn, on_decks, settle_nodes, side_room
from .peds_spots import collect, mall_points, snap
from .sim_network import boundary_mask
from .water import loose_ways

# edge types (docs/schemas.md)
SIDEWALK, FOOTWAY, PEDESTRIAN, STEPS, PATH, LIVING, CROSSING = 1, 2, 3, 4, 5, 6, 7
WAY_TYPE = {
    "footway": FOOTWAY,
    "cycleway": FOOTWAY,
    "pedestrian": PEDESTRIAN,
    "steps": STEPS,
    "path": PATH,
    "track": PATH,
    "bridleway": PATH,
}
# walkable width in metres by type where OSM gives none (estimate)
DEFAULT_WIDTH_M = {
    SIDEWALK: 2.0, FOOTWAY: 2.5, PEDESTRIAN: 8.0, STEPS: 2.5, PATH: 2.0, LIVING: 4.0, CROSSING: 3.0,
}  # fmt: skip
# edge flag bits: 1 bridge, 2 tunnel, 4 people have priority (marked crossing), 8 right side only,
# 16 left side only, 32 signals tagged
F_BRIDGE, F_TUNNEL, F_PRIORITY, F_RIGHT, F_LEFT, F_SIGNALS = 1, 2, 4, 8, 16, 32
ROAD_MIN_CLASS = 3  # classes 1-2 (motorway, trunk) have no sidewalk; tunnels none
LIVING_CLASS = 8
RAIL_M = 0.45  # people on stairs keep this far off their sides
SIDE_PAD_M = 1.0  # sidewalk line: half the carriageway + this
SIDE_MAX_M = 25.0
SAMPLE_M = 10.0


def split_at_shared(
    polys: list[np.ndarray],
) -> tuple[np.ndarray, list[tuple[int, np.ndarray, int, int]]]:
    """Cut polylines at their end points and at vertices shared with another polyline (OSM junctions).
    Returns node coordinates (N, 2) sorted by position key and pieces (source index, coords, from node,
    to node)."""
    counts = np.array([len(p) for p in polys])
    allc = np.vstack(polys)
    own = np.repeat(np.arange(len(polys)), counts)
    k = np.rint(allc * 100).astype(np.int64)
    key = k[:, 0] * 4_000_000_007 + k[:, 1]
    pair = np.unique(np.column_stack([key, own]), axis=0)  # distinct (vertex, polyline)
    uk, n_own = np.unique(pair[:, 0], return_counts=True)
    shared = uk[n_own >= 2]
    ends = np.concatenate([np.cumsum(counts) - counts, np.cumsum(counts) - 1])
    node_keys = np.union1d(shared, key[ends])
    first = np.unique(key, return_index=True)[1]  # coordinates of each distinct key
    ukeys = np.unique(key)
    node_xy = allc[first[np.searchsorted(ukeys, node_keys)]]
    is_node = np.isin(key, node_keys)
    starts = np.concatenate([[0], np.cumsum(counts)])
    pieces = []
    for i, p in enumerate(polys):
        a, b = starts[i], starts[i + 1]
        cuts = np.flatnonzero(is_node[a:b])
        if cuts[0] != 0:
            cuts = np.concatenate([[0], cuts])
        if cuts[-1] != len(p) - 1:
            cuts = np.concatenate([cuts, [len(p) - 1]])
        nid = np.searchsorted(node_keys, key[a:b][cuts])
        for j in range(len(cuts) - 1):
            seg = p[cuts[j] : cuts[j + 1] + 1]
            if nid[j] != nid[j + 1] or shapely.length(shapely.linestrings(seg)) > 1.0:
                pieces.append((i, seg, int(nid[j]), int(nid[j + 1])))
    return node_xy, pieces


def encode(
    node_cm: np.ndarray,
    node_flags: np.ndarray,
    ends: tuple[np.ndarray, np.ndarray],
    attrs: tuple[np.ndarray, ...],
    length_cm: np.ndarray,
    vert_start: np.ndarray,
    xz_cm: np.ndarray,
    y: np.ndarray,
    spots: tuple[np.ndarray, ...],
    footfall: tuple[np.ndarray, np.ndarray, np.ndarray] | None = None,
) -> bytes:
    """Pure encoder. attrs = (type, side dm, width dm, flags), one u8 array each; spots = (xz_cm (S, 2),
    kind, weight, edge, s_cm). footfall = (edge density u8, edge tourist share u8, spot tourist share u8),
    appended to sections 2 and 4 (readers that ignore trailing arrays are unaffected)."""
    n, e, v, s = len(node_cm), len(ends[0]), len(xz_cm), len(spots[1])
    ef = [footfall[0].astype(np.uint8), footfall[1].astype(np.uint8)] if footfall else []
    sf = [footfall[2].astype(np.uint8)] if footfall else []
    sections = {
        0: [np.array([1, n, e, v, s], np.int32)],
        1: [Arr(node_cm.astype(np.int32).reshape(-1), delta=2), node_flags.astype(np.uint8)],
        2: [
            ends[0].astype(np.uint32),
            ends[1].astype(np.uint32),
            *(a.astype(np.uint8) for a in attrs),
            length_cm.astype(np.uint32),
            vert_start.astype(np.uint32),
            *ef,
        ],
        3: [Arr(xz_cm.astype(np.int32).reshape(-1), delta=2), y.astype(np.uint16)],
        4: [
            Arr(spots[0].astype(np.int32).reshape(-1), delta=2),
            spots[1].astype(np.uint8),
            spots[2].astype(np.uint8),
            spots[3].astype(np.uint32),
            spots[4].astype(np.uint32),
            *sf,
        ],
    }
    return gzip_bytes(encode_container(sections, KIND_PEDS))


def _lines(geoms: np.ndarray, attr: dict[str, np.ndarray]) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    parts, src = shapely.get_parts(geoms, return_index=True)
    ok = shapely.get_type_id(parts) == 1
    return parts[ok], {k: v[src[ok]] for k, v in attr.items()}


def build(
    ctx: Context,
    hm: sh.HeightModel,
    area_5514,
    foot: np.ndarray | None = None,
    portals: list | None = None,
    walls: list[np.ndarray] | None = None,
    gates: np.ndarray | None = None,
    stairs: list[dict] | None = None,
    seats: np.ndarray | None = None,
    widths: dict[str, float] | None = None,
    sights: np.ndarray | None = None,
    drawn: Drawn | None = None,
) -> tuple[bytes, dict]:
    """`walls`: terrain step polylines (scene xz, pack/steps.py); `gates`: (n, 3) wall gate x, z, width;
    `stairs`: the ways down into the metro (pack/stops_load.py); `seats`: the benches;
    `widths`: how wide each staircase is drawn (m, by its OSM id);
    `sights`: the statues people stop at on a bridge; `drawn`: the bridges as drawn (pack/peds_deck.py)."""
    gpkg = ctx.paths.build("06_roads") / "roads.gpkg"
    ways = read_layer(
        gpkg,
        "ways",
        columns=[
            *("osm_id", "highway", "drivable", "width_m", "width_estimate", "bridge", "tunnel"),
            "crossing_kind",
        ],
    )
    own = ways["osm_id"].map(widths or {}).astype(float)
    ways["width_m"] = (own - 2 * RAIL_M).clip(lower=0.6).fillna(ways["width_m"])  # (between the rails)
    ways["width_estimate"] = ways["width_estimate"].fillna(True).astype(bool) & own.isna()
    water = pr.load_water(ctx)
    ways = ways[~loose_ways(ways, to_scene(ways.geometry.to_numpy()), water)]  # nobody walks into the river
    ways = ways[~ways["drivable"].astype(bool) & ways["highway"].isin(list(WAY_TYPE))]
    wtype = ways["highway"].map(WAY_TYPE).to_numpy(dtype=np.int64)
    xkind = ways["crossing_kind"].fillna(0).to_numpy(dtype=np.int64)
    wtype = np.where(xkind > 0, CROSSING, wtype)
    wgeom, wat = _lines(
        ways.geometry.to_numpy(),
        {
            "type": wtype,
            "xkind": xkind,
            "width": np.where(
                ways["width_estimate"].fillna(True).to_numpy(dtype=bool),
                np.nan,
                ways["width_m"].to_numpy(dtype=float),
            ),
            "bridge": ways["bridge"].fillna(False).to_numpy(dtype=bool),
            "tunnel": ways["tunnel"].fillna(False).to_numpy(dtype=bool),
        },
    )
    edge_cols = ["class_id", "width_m", "width_estimate", "bridge", "tunnel", "oneway", "tram"]
    edges = read_layer(gpkg, "edges", columns=[*edge_cols, "foot_no", "sidewalk_side"])
    cls = edges["class_id"].to_numpy(dtype=np.int64)
    walk = (cls >= ROAD_MIN_CLASS) & ~edges["tunnel"].fillna(False).to_numpy(dtype=bool)
    egeom = edges.geometry.to_numpy()
    # a walkway running over a road at street level crosses it there (pack/peds_cross.py)
    wgeom, wat, crossings_added = pcx.split_at_roads(wgeom, wat, (FOOTWAY, PEDESTRIAN, PATH), CROSSING, edges)
    foot = wgeom[np.isin(wat["type"], [FOOTWAY, PEDESTRIAN])]
    living = cls == LIVING_CLASS
    no_foot = edges["foot_no"].fillna(False).to_numpy(dtype=bool)
    tag = edges["sidewalk_side"].fillna(-1).to_numpy(dtype=np.int64)
    dual_l, dual_r = pr.dual_carriageway_sides(egeom, edges["oneway"].to_numpy(), cls)
    allow_l, allow_r = pr.sidewalk_sides(tag, dual_l, dual_r)
    drop_foot_no = walk & no_foot
    drop_tag = walk & ~no_foot & ~living & (tag == 0)
    drop_dual = walk & ~no_foot & ~living & (tag != 0) & ~allow_l & ~allow_r
    drop_alongside = (
        walk & ~living & ~(drop_foot_no | drop_tag | drop_dual) & ~pr.sidewalk_needed(egeom, foot)
    )
    road = walk & ~no_foot & ~drop_tag & ~drop_dual & ~drop_alongside
    rtype = np.where(living[road], LIVING, SIDEWALK)
    one_right = road & ~living & allow_r & ~allow_l
    one_left = road & ~living & allow_l & ~allow_r
    tram_extra = np.where(
        edges["tram"].fillna(False).to_numpy(dtype=bool)
        & edges["width_estimate"].fillna(True).to_numpy(dtype=bool),
        pr.TRAM_EXTRA_HALF_M,
        0.0,
    )
    rwidth = edges["width_m"].to_numpy(dtype=float)[road]
    rhalf = rwidth / 2 + tram_extra[road]
    rflags = (np.where(one_right, F_RIGHT, 0) + np.where(one_left, F_LEFT, 0))[road]
    sw_counts = {
        "sidewalks_dropped": {
            "foot_no": int(drop_foot_no.sum()),
            "sidewalk_none_tag": int(drop_tag.sum()),
            "dual_carriageway_both_sides": int(drop_dual.sum()),
            "footway_alongside": int(drop_alongside.sum()),
        },
        "sidewalks_one_sided": {
            "right_by_tag": int((one_right & np.isin(tag, [1])).sum()),
            "left_by_tag": int((one_left & np.isin(tag, [2])).sum()),
            "by_dual_carriageway": int(((one_right | one_left) & ~np.isin(tag, [1, 2])).sum()),
            "tag_and_dual": int(((one_right | one_left) & np.isin(tag, [1, 2]) & (dual_l | dual_r)).sum()),
        },
        "tram_street_sidewalks_widened": int((road & (tram_extra > 0) & ~living).sum()),
    }
    ctx.log.info(
        "[%s] peds: %d footway-like ways, %d road edges with sidewalks (dropped %s; one-sided %s)",
        *(ctx.area.name, len(wgeom), int(road.sum())),
        sw_counts["sidewalks_dropped"],
        sw_counts["sidewalks_one_sided"],
    )

    geoms = np.concatenate([wgeom, egeom[road]])
    attr_type = np.concatenate([wat["type"], rtype])
    attr_bridge = np.concatenate([wat["bridge"], edges["bridge"].fillna(False).to_numpy(dtype=bool)[road]])
    attr_tunnel = np.concatenate([wat["tunnel"], np.zeros(int(road.sum()), dtype=bool)])
    attr_half = np.concatenate([np.full(len(wgeom), np.nan), rhalf])
    attr_flags = np.concatenate(
        [np.where(wat["xkind"] == 2, F_PRIORITY, 0) + np.where(wat["xkind"] == 1, F_SIGNALS, 0), rflags]
    )
    attr_width = np.concatenate([wat["width"], np.full(int(road.sum()), np.nan)])
    coords, gi = shapely.get_coordinates(geoms, return_index=True)
    sx, sz = krovak_to_scene(coords[:, 0], coords[:, 1])
    polys = np.split(np.column_stack([sx, sz]), np.cumsum(np.bincount(gi, minlength=len(geoms)))[:-1])
    down = metro_stairs.join(polys, stairs or [], (attr_type, attr_tunnel, ~np.isfinite(attr_half)))
    polys = down.polys
    attr_type, attr_bridge, attr_tunnel, attr_half, attr_flags, attr_width = (
        np.concatenate([a, b])
        for a, b in zip(
            (attr_type, attr_bridge, attr_tunnel, attr_half, attr_flags, attr_width),
            down.attrs(attr_flags.dtype),
            strict=True,
        )
    )
    node_m, pieces = split_at_shared(polys)  # scene metres: identical vertices stay identical
    ke, kn = scene_to_krovak(node_m[:, 0], node_m[:, 1])
    boundary = boundary_mask(shapely.points(ke, kn), area_5514)
    pieces_kept: list[int] = []
    out_polys, ys, e_from, e_to, e_type, e_side, e_width, e_flags = [], [], [], [], [], [], [], []
    # no path through a tunnel portal's headwall (pack/portals.py): a path draped on the ground climbed
    # the wall's face where the cutting meets the hill over the tube; a mapped tunnel may pass its opening
    headwalls = [pt.headwall(q) for q in portals or []]
    holes = [pt.opening(q) for q in portals or []]
    wall_tree = shapely.STRtree(headwalls) if headwalls else None
    dropped_portal = 0
    obst = pr.Obstacles(water, walls, gates)
    narrow_tram = pr.narrow_tram(edges, krovak_to_scene)
    raised = pr.terraces(load_curated("building_splits"))
    dropped_water = dropped_wall = dropped_tram = dropped_terrace = 0
    on_deck = {"moved": 0, "draped": 0, "nowhere": 0, "nodes": 0, "no_deck_x_z_len": []}
    if drawn is not None:
        own = [not (int(attr_type[s]) == SIDEWALK or s in down.gone or s in down.heights) for s, *_ in pieces]
        bridged = [q for q, ok in zip(pieces, own, strict=True) if ok and attr_bridge[q[0]]]
        node_m, on_deck["nodes"] = settle_nodes(drawn, hm, node_m, bridged, attr_width)
    off_deck = [0, 0]  # bridge walkway vertices off the road deck's width, of them interpolated
    for src, seg, a, b in pieces:
        if src in down.gone:
            continue
        p = seg.copy()
        p[0], p[-1] = node_m[a], node_m[b]
        if wall_tree is not None and len(p) >= 2:
            line = shapely.LineString(p)
            hit = wall_tree.query(line, predicate="intersects")
            if len(hit) and not (
                bool(attr_tunnel[src]) and all(shapely.intersects(line, holes[int(k)]) for k in hit)
            ):
                dropped_portal += 1
                continue
        t = int(attr_type[src])
        br, tu = bool(attr_bridge[src]), bool(attr_tunnel[src])
        if not (br or tu) and len(p) >= 2:
            line = shapely.LineString(p)
            if obst.inside_water_m(line) > pr.WATER_MAX_INSIDE_M:
                dropped_water += 1
                continue
            if any(shapely.length(shapely.intersection(line, q)) > pr.TERRACE_INSIDE_M for q in raised):
                dropped_terrace += 1
                continue
            if t != STEPS and obst.crosses_wall(line):
                dropped_wall += 1
                continue
            if t in (FOOTWAY, PATH) and narrow_tram.on_road(line):
                dropped_tram += 1
                continue
        if src in down.heights:
            y = down.heights[src]
        elif br or tu:
            p = sh.densify_flagged(p, np.ones(len(p), dtype=bool), STEP_M if br else sh.DENSIFY_M)
            y, f, off, filled = sh.walk_heights(hm, p, br)
            if br and drawn is not None and t != SIDEWALK:
                p, y = on_decks(drawn, p, y, attr_width[src], on_deck)
            off_deck[0] += off
            off_deck[1] += filled
            tu = tu or bool((f & sh.V_UNDER).any())
        else:
            y = np.full(len(p), sh.DRAPE, dtype=np.uint16)
            if t != SIDEWALK and getattr(hm, "walks", None) is not None:
                p, y = hm.walks.on(p)  # over the short ramps beside walls (pack/path_slabs.py)
        w = attr_width[src]
        half = attr_half[src]
        out_polys.append(p)
        pieces_kept.append(src)
        ys.append(y)
        e_from.append(a)
        e_to.append(b)
        e_type.append(t)
        e_side.append(
            0.0
            if t != SIDEWALK
            else float(np.clip((half if np.isfinite(half) else 3.0) + SIDE_PAD_M, 1, SIDE_MAX_M))
        )
        e_width.append(float(w) if np.isfinite(w) else DEFAULT_WIDTH_M[t])
        e_flags.append(int(br) | (int(tu) << 1) | int(attr_flags[src]))
    # the walking band stays inside bridge parapets and off the walls beside sidewalks (pack/peds_clip.py)
    types_a = np.array(e_type)
    width_a, side_a = np.array(e_width), np.array(e_side)
    bridge_a = np.array([bool(f & F_BRIDGE) for f in e_flags])
    lim_p = pc.parapet_limits(hm, out_polys, bridge_a, types_a == SIDEWALK)
    lim_b = pc.building_limits(
        out_polys,
        types_a == SIDEWALK,
        side_a,
        width_a,
        foot if foot is not None else np.empty(0, dtype=object),
    )
    clip_p, clip_b = lim_p < width_a, lim_b < width_a
    width_a = np.minimum(width_a, np.minimum(lim_p, lim_b))
    if drawn is not None:
        on_deck["narrowed"] = side_room(drawn, out_polys, ys, side_a, width_a, np.array(e_flags))
    e_width, e_side = width_a.tolist(), side_a.tolist()
    nv = np.array([len(p) for p in out_polys])
    vert_start = np.concatenate([[0], np.cumsum(nv)]).astype(np.uint32)
    xz = np.vstack(out_polys)
    seg_len = np.hypot(*np.diff(xz, axis=0).T)
    seg_len[vert_start[1:-1] - 1] = 0.0
    cum = np.concatenate([[0.0], np.cumsum(seg_len)])
    length_m = cum[vert_start[1:] - 1] - cum[vert_start[:-1]]

    spots = collect(ctx, seats, sights)
    lines = np.empty(len(out_polys), dtype=object)
    lines[:] = [shapely.linestrings(p) for p in out_polys]
    sp = down.add_spots(snap(spots, lines), pieces_kept)
    # busy places draw more people, and tourists (curated footfall records, pack/footfall.py)
    malls = mall_points(ctx)
    hot = ff.with_malls(ff.load(), malls)
    spot_mult = hot.multiplier(sp.xz)
    weight = np.clip(np.rint(sp.weight * spot_mult), 1, 255).astype(np.uint8)
    spot_tourist = hot.tourist(
        sp.xz, np.array([ff.TOURIST_BY_SPOT_KIND.get(int(k), ff.DEFAULT_SPOT_TOURIST) for k in sp.kind])
    )
    edge_mult, edge_tourist = ff.edge_values(hot, out_polys, types_a, bridge_a)
    density_u8 = ff.density_code(edge_mult)
    blob = encode(
        np.rint(node_m * 100).astype(np.int32),
        boundary.astype(np.uint8),
        (np.array(e_from), np.array(e_to)),
        (
            np.array(e_type),
            np.clip(np.rint(np.array(e_side) * 10), 0, 255),
            np.clip(np.rint(np.array(e_width) * 10), 1, 255),
            np.array(e_flags),
        ),
        np.rint(length_m * 100).astype(np.uint32),
        vert_start,
        np.rint(xz * 100).astype(np.int32),
        np.concatenate(ys),
        (np.rint(sp.xz * 100), sp.kind, weight, sp.edge, np.rint(sp.s * 100)),
        (density_u8, np.rint(edge_tourist * 255), np.rint(spot_tourist * 255)),
    )
    types = np.array(e_type)
    flag_a = np.array(e_flags)
    counts = {
        "metro_stairs": down.counts,
        "nodes": len(node_m),
        "edges": len(out_polys),
        "vertices": len(xz),
        "edges_by_type": {int(t): int((types == t).sum()) for t in np.unique(types)},
        "km_by_type": {int(t): round(float(length_m[types == t].sum() / 1000), 1) for t in np.unique(types)},
        "bridge_edges": int((flag_a & F_BRIDGE).astype(bool).sum()),
        "bridge_vertices_off_deck_interpolated": off_deck,
        "bridge_ways_on_drawn_decks": on_deck,
        "underpass_edges": int(((flag_a & F_TUNNEL) > 0).sum()),
        "edges_dropped_portal_headwall": dropped_portal,
        "edges_dropped_water": dropped_water,
        "edges_dropped_wall": dropped_wall,
        "edges_dropped_terrace": dropped_terrace,
        "edges_dropped_narrow_tram": dropped_tram,
        "crossings_added": crossings_added,
        **sw_counts,
        "crossings_by_kind": {
            k: int(((types == CROSSING) & (flag_a & m > 0)).sum())
            for k, m in (("priority", F_PRIORITY), ("signals", F_SIGNALS))
        }
        | {"total": int((types == CROSSING).sum())},
        "edges_one_side_right": int((flag_a & F_RIGHT > 0).sum()),
        "edges_one_side_left": int((flag_a & F_LEFT > 0).sum()),
        "boundary_nodes": int(boundary.sum()),
        "edges_clipped_parapet": int(clip_p.sum()),
        "edges_clipped_building": int(clip_b.sum()),
        "footfall": {
            "records": len(hot.ids) - len(malls),
            "malls": len(malls),
            "hour_share": round(hot.hour_share, 4),
            "reference_busy_hour": round(hot.reference),
            "record_multipliers": {i: round(float(m), 2) for i, m in zip(hot.ids, hot.mult, strict=True)},
            "people_at_the_counts": round(
                float((edge_mult * ff.WALKWAY_PER_M[types_a] * length_m)[edge_mult > 5].sum())
            ),
            "edges_density_over_1": int((edge_mult > 1.05).sum()),
            "edge_density_min_max": [round(float(edge_mult.min()), 2), round(float(edge_mult.max()), 2)],
            "edges_tourist_over_baseline": int((edge_tourist > ff.BASELINE_TOURIST + 0.02).sum()),
            "edge_tourist_min_max": [
                round(float(edge_tourist.min()), 2),
                round(float(edge_tourist.max()), 2),
            ],
            "spots_density_over_1": int((spot_mult > 1.05).sum()),
            "spot_multiplier_min_max": [round(float(spot_mult.min()), 2), round(float(spot_mult.max()), 2)],
            "spot_weights_saturated": int((np.rint(sp.weight * spot_mult) > 255).sum()),
        },
        "spots": len(sp.kind),
        "spots_by_kind": {int(k): int((sp.kind == k).sum()) for k in np.unique(sp.kind)},
        "spots_dropped_no_edge": spots.n - len(sp.kind),
        "bytes_peds": len(blob),
    }
    return blob, counts
