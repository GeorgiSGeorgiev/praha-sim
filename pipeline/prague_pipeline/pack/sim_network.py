"""network.bin.gz (kind 2): the 06 drivable graph with scene-frame polylines (docs/schemas.md)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..boundaries import layer as boundary_layer
from ..context import Context
from ..era.build import load_curated
from ..io import read_layer
from . import garages, house_room, lane_level, signal_walls
from . import sim_heights as sh
from . import truck_zones as tz
from . import under as un
from .binfmt import KIND_NETWORK, Arr, encode_container, gzip_bytes
from .frame import krovak_to_scene, to_scene
from .portals import footprint

BOUNDARY_INSET_M = 50.0  # a node this close to the cut at area + 1 km (or beyond it) is a boundary node
GRAPH_BUFFER_M = 1000.0  # 06_roads GRAPH_BUFFER


def boundary_mask(nodes_geom: np.ndarray, area_5514) -> np.ndarray:
    """Nodes within 50 m of the area + 1 km cut or beyond it (shared with 11_demand_assignment)."""
    buf = area_5514.buffer(GRAPH_BUFFER_M - BOUNDARY_INSET_M)
    return ~shapely.contains_xy(buf, shapely.get_x(nodes_geom), shapely.get_y(nodes_geom))


def _scene_lines(geoms: np.ndarray) -> list[np.ndarray]:
    coords = shapely.get_coordinates(geoms)
    counts = shapely.get_num_coordinates(geoms)
    x, z = krovak_to_scene(coords[:, 0], coords[:, 1])
    xz = np.column_stack([x, z])
    return np.split(xz, np.cumsum(counts)[:-1])


ROUND_BIT = 4  # of an edge's access bits: it belongs to a roundabout (junction=roundabout or circular)
# node flags beside NODE_SIGNAL (1) and NODE_BOUNDARY (2): cars come and go there
NODE_GARAGE = 4  # ... under the ground (pack/garages.py)
NODE_DOOR = 8  # ... at a building
DOOR_M = 4.0


def _interpolate_missing(y: np.ndarray, xz: np.ndarray) -> np.ndarray:
    """Tunnel vertices with no mapped tunnel line take heights linearly (by distance) between the others."""
    known = y != sh.DRAPE
    if known.all() or not known.any():
        return y
    cum = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xz, axis=0).T))])
    return np.where(known, y, np.rint(np.interp(cum, cum[known], y[known].astype(float))).astype(np.uint16))


def encode(
    node_cm: np.ndarray,
    node_flags: np.ndarray,
    node_ids: np.ndarray,
    ends: tuple[np.ndarray, np.ndarray],
    edge_ids: np.ndarray,
    attrs: tuple[np.ndarray, ...],
    length_cm: np.ndarray,
    vert_start: np.ndarray,
    xz_cm: np.ndarray,
    y: np.ndarray,
    vflags: np.ndarray,
    access: np.ndarray | None = None,
    turns: tuple[np.ndarray, np.ndarray] | None = None,
    walls: list[np.ndarray] | None = None,
    houses: tuple | None = None,
    corners: tuple | None = None,
) -> bytes:
    """Pure encoder. attrs = (cls, lanesFwd, lanesBwd, speed km/h, flags), one u8 array each;
    `access`: the heavy-vehicle zone bits per edge (truck_zones.py, section 4, optional);
    `turns`: turn-lane arrows per edge along and against it (attrs.turn_mask, section 5, optional);
    `walls`: retaining walls near signals (signal_walls.py, section 6, optional);
    `houses`: the room between the houses (house_room.py, section 7, optional);
    `corners`: the walls beside the turns (house_room.py, section 8, optional)."""
    n, e, v = len(node_cm), len(edge_ids), len(xz_cm)
    sections = {
        0: [np.array([1, n, e, v], np.int32)],
        1: [
            Arr(node_cm.astype(np.int32).reshape(-1), delta=2),
            node_flags.astype(np.uint8),
            node_ids.astype(np.uint32),
        ],
        2: [
            ends[0].astype(np.uint32),
            ends[1].astype(np.uint32),
            edge_ids.astype(np.uint32),
            *(a.astype(np.uint8) for a in attrs),
            length_cm.astype(np.uint32),
            vert_start.astype(np.uint32),
        ],
        3: [Arr(xz_cm.astype(np.int32).reshape(-1), delta=2), y.astype(np.uint16), vflags.astype(np.uint8)],
    }
    if access is not None:
        sections[4] = [access.astype(np.uint8)]
    if turns is not None:
        sections[5] = [t.astype(np.uint16) for t in turns]
    if walls is not None:
        sections[6] = signal_walls.section(walls)
    if houses is not None:
        sections[7] = list(houses)
    if corners is not None:
        sections[8] = list(corners)
    return gzip_bytes(encode_container(sections, KIND_NETWORK))


NARROW_LANE_M = 2.75  # a moving lane at least this wide ...
NARROW_KERB_M = 2.0  # ... plus one parked car: narrower carriageways get no kerb parking (EDGE_NARROW)


V_WALL_RIGHT, V_WALL_LEFT = 4, 8  # a terrain step beside the kerb: + lateral side ((-dz, dx)), - side
WALL_KERB_M = 4.0  # ... within this of the carriageway's edge (sampled every WALL_SAMPLE_M)
WALL_SAMPLE_M = 5.0


def wall_sides(polys: list[np.ndarray], half: np.ndarray, walls: list[np.ndarray]) -> np.ndarray:
    """(n, 2) bool per edge: a terrain step stands beside its + / - side (no parked cars under a
    retaining wall, user 2026-12-07)."""
    out = np.zeros((len(polys), 2), dtype=bool)
    if not walls or not polys:
        return out
    wg = np.array([shapely.LineString(w) for w in walls if len(w) >= 2], dtype=object)
    tree = shapely.STRtree(wg)
    for k, p in enumerate(polys):
        g = shapely.LineString(p)
        if g.length < 1.0:
            continue
        s = np.linspace(0.0, g.length, max(2, int(g.length / WALL_SAMPLE_M) + 1))
        c = shapely.get_coordinates(shapely.line_interpolate_point(g, s))
        d = np.gradient(c, axis=0)
        d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
        for sign, col in ((1.0, 0), (-1.0, 1)):
            q = shapely.points(c + sign * np.column_stack([-d[:, 1], d[:, 0]]) * (half[k] + WALL_KERB_M / 2))
            if len(tree.query(q, predicate="dwithin", distance=WALL_KERB_M / 2)[0]):
                out[k, col] = True
    return out


FACADE_SAMPLE_M = 6.0  # facade gap sampled this often along an edge
FACADE_REACH_M = 20.0  # a building front farther than this from the centreline is no street wall
FACADE_SIDEWALKS_M = 3.0  # two sidewalks of 1.5 m between the fronts and the carriageway
FACADE_NARROW_SHARE = 0.5  # narrow where at least this share of the samples is


def facade_narrow(polys: list[np.ndarray], lanes: np.ndarray, foot: np.ndarray | None) -> np.ndarray:
    """Per edge: the building fronts either side stand too close for a parked car beside the moving
    lanes and two sidewalks (lanes × NARROW_LANE_M + NARROW_KERB_M + FACADE_SIDEWALKS_M) along at
    least FACADE_NARROW_SHARE of it. Most narrow Old Town and Malá Strana lanes have no OSM width,
    so the width test alone let cars park in them (user 2026-12-09)."""
    out = np.zeros(len(polys), dtype=bool)
    if foot is None or not len(foot) or not polys:
        return out
    fp = np.asarray(foot, dtype=object)
    tree = shapely.STRtree(fp)
    for k, p in enumerate(polys):
        g = shapely.LineString(p)
        if g.length < 2 * FACADE_SAMPLE_M:
            continue
        need = lanes[k] * NARROW_LANE_M + NARROW_KERB_M + FACADE_SIDEWALKS_M
        s = np.arange(FACADE_SAMPLE_M / 2, g.length, FACADE_SAMPLE_M)
        c = shapely.get_coordinates(shapely.line_interpolate_point(g, s))
        ahead = shapely.get_coordinates(shapely.line_interpolate_point(g, np.minimum(s + 0.5, g.length)))
        d = ahead - c
        d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
        nrm = np.column_stack([-d[:, 1], d[:, 0]])
        gap = np.zeros(len(c))
        for sign in (1.0, -1.0):
            rays = shapely.linestrings(np.stack([c, c + sign * nrm * FACADE_REACH_M], axis=1))
            hit = np.full(len(c), np.inf)
            ri, bi = tree.query(rays, predicate="intersects")
            if len(ri):
                pts = shapely.points(c[ri])
                dist = shapely.distance(pts, fp[bi])
                np.minimum.at(hit, ri, dist)
            gap += hit
        out[k] = np.isfinite(gap).any() and np.mean(gap < need) >= FACADE_NARROW_SHARE
    return out


def build(
    ctx: Context,
    hm: sh.HeightModel,
    area_5514,
    walls: list[np.ndarray] | None = None,
    foot: np.ndarray | None = None,
    entrances: np.ndarray | None = None,
    portals: list | None = None,
    ground=None,
    openings: np.ndarray | None = None,
    garden: np.ndarray | None = None,
) -> tuple[bytes, dict, np.ndarray, np.ndarray, np.ndarray, list[dict]]:
    """Returns (file bytes gzip, counts, edge scene polylines object array, edge bridge flags, edge tunnel
    flags, car park ramps); `entrances`: mapped car park entrances (scene xz);
    `walls`: terrain step polylines (pack/steps.py), no kerb parking beside them; `foot`: building
    footprints (scene xz), no kerb parking between fronts too close together; `openings`: the passages through
    them and what a landmark's own model replaces (scene polygons); `garden`: garden and city walls (scene
    polygons): a lane that makes room for a house does not end in the wall opposite."""
    gpkg = ctx.paths.build("06_roads") / "roads.gpkg"
    edges = read_layer(gpkg, "edges")
    nodes = read_layer(gpkg, "nodes")
    n_idx = pd.Index(nodes["node_id"])
    frm, to = n_idx.get_indexer(edges["u"]), n_idx.get_indexer(edges["v"])
    if (frm < 0).any() or (to < 0).any():
        raise RuntimeError("06 edges reference missing nodes")
    nx, nz = krovak_to_scene(
        shapely.get_x(nodes.geometry.to_numpy()), shapely.get_y(nodes.geometry.to_numpy())
    )
    node_xz = np.column_stack([nx, nz])
    bridge = edges["bridge"].to_numpy(dtype=bool)
    tunnel = edges["tunnel"].to_numpy(dtype=bool)

    polys = _scene_lines(edges.geometry.to_numpy())
    ys, vfs, out_polys = [], [], []
    deck_v = tunnel_v = 0
    for k, p in enumerate(polys):
        p = p.copy()
        p[0], p[-1] = node_xz[frm[k]], node_xz[to[k]]  # both ends are exactly the node positions
        if bridge[k] or tunnel[k]:
            p = sh.densify_flagged(p, np.ones(len(p), dtype=bool))
            y, f = sh.annotate(hm, p, "road", road_edge_bridge=bool(bridge[k]))
            if tunnel[k]:
                f |= sh.V_UNDER
                y = _interpolate_missing(y, p)
            deck_v += int((f & sh.V_DECK).astype(bool).sum())
            tunnel_v += int((f & sh.V_UNDER).astype(bool).sum())
        else:
            y, f = np.full(len(p), sh.DRAPE, dtype=np.uint16), np.zeros(len(p), dtype=np.uint8)
        out_polys.append(p)
        ys.append(y)
        vfs.append(f)
    tunnel = tunnel.copy()
    # ways into underground car parks: ramps, and the level under the street (pack/garages.py)
    width_half = np.nan_to_num(edges["width_m"].to_numpy(dtype=float), nan=6.0) / 2
    parks = garages.find(
        out_polys,
        ys,
        vfs,
        frm,
        to,
        edges["class_id"].to_numpy(dtype=int),
        tunnel,
        bridge,
        width_half,
        edges["oneway"].to_numpy(dtype=int) != 1,
        entrances if entrances is not None else np.empty((0, 2)),
        hm.road_level,
        foot,
        node_xz,
        to_scene(np.array([area_5514], dtype=object))[0],
        footprint(portals) if portals else None,
    )
    in_park = np.zeros(len(tunnel), dtype=bool)
    in_park[list(parks.edges)] = True
    # an underpass drawn at ground level (lines.py FLAG_UNDERPASS: no tube of its own) is at ground level
    # for the vehicles too: at a default depth they fell 8 m under the street (user 2026-12-22)
    flat = np.array(
        [
            bool(t) and not p and bool((y == sh.DRAPE).all())
            for t, p, y in zip(tunnel, in_park, ys, strict=True)
        ]
    )
    # (a long one without heights is no passage in the street: it goes down like any tunnel, below)
    long_flat = flat & ~un.short_covers(out_polys, frm, to, flat)
    for k in np.flatnonzero(long_flat):
        ys[k] = sh.to_u16(hm.ground(out_polys[k]))
    flat &= ~long_flat
    for k in np.flatnonzero(flat):
        vfs[k] = vfs[k] & ~np.uint8(sh.V_UNDER)
    tunnel &= ~flat
    # a short cover (a building passage) is at street level: its own heights near the ground and those
    # it has none for drape, and it is no tunnel for the vehicles on it (a deep short underpass keeps its dip)
    short = un.short_covers(out_polys, frm, to, tunnel & ~in_park)
    deep_short = 0
    for k in np.flatnonzero(short):
        y = un._metres(ys[k])
        d = hm.ground(out_polys[k]) - y
        if np.isfinite(d).any() and np.nanmax(d) >= un.COVER_M:
            # a real underpass: what drives on it is under what drives over it (user 2026-12-22)
            short[k] = False
            deep_short += 1
            continue
        near = ~np.isfinite(y) | (np.abs(hm.ground(out_polys[k]) - y) < un.COVER_M)
        ys[k] = np.where(near, sh.DRAPE, ys[k]).astype(np.uint16)
        vfs[k] = vfs[k] & ~np.uint8(sh.V_UNDER)
    tunnel &= ~short
    under_counts = {
        "short_cover_edges": int(short.sum()),
        "flat_underpass_edges": int(flat.sum()),
        "flat_underpass_x_z_m": [
            [*(round(float(v)) for v in out_polys[k].mean(axis=0)), round(garages._length(out_polys[k]))]
            for k in np.flatnonzero(flat & (edges["class_id"].to_numpy(dtype=int) <= 7))
        ][:40],
        "deep_short_edges": deep_short,
        "long_flat_edges": int(long_flat.sum()),
        "buried_edges": un.bury(out_polys, ys, frm, to, tunnel & ~in_park, hm.ground),
        "car_parks": parks.counts,
        "joined_edges": un.join_edges(out_polys, ys, vfs, frm, to, tunnel, hm.ground),
    }
    for k in np.flatnonzero((tunnel | bridge) & ~in_park):
        ys[k], vfs[k], st = un.settle(out_polys[k], ys[k], vfs[k], hm.ground, level=hm.road_level)
        un.add_counts(under_counts, st)
        if tunnel[k] and not (vfs[k] & sh.V_UNDER).any():
            tunnel[k] = False  # nowhere under COVER_M of ground: not a tunnel for the vehicles on it
            under_counts["false_tunnel_edges"] = under_counts.get("false_tunnel_edges", 0) + 1
    under_counts["ends_met"] = un.meet_at_nodes(out_polys, ys, frm, to, hm.road_level)
    tunnel_v = int(sum(int((f & sh.V_UNDER).astype(bool).sum()) for f in vfs))
    half = np.nan_to_num(edges["width_m"].to_numpy(dtype=float), nan=6.0) / 2
    by_wall = wall_sides(out_polys, half, walls or [])
    high_v = 0
    for k in np.flatnonzero(bridge):
        vfs[k] = sh.mark_high(hm, out_polys[k], ys[k], vfs[k])
        high_v += int((vfs[k] & sh.V_HIGH).astype(bool).sum())
    for k in np.flatnonzero(by_wall.any(axis=1)):
        vfs[k] = vfs[k] | np.uint8(V_WALL_RIGHT * by_wall[k, 0] + V_WALL_LEFT * by_wall[k, 1])
    levelled = {}
    if ground is not None:
        n_lanes = edges[["lanes_fwd", "lanes_bwd"]].fillna(1).to_numpy(dtype=int).clip(0, 8).sum(axis=1)
        levelled = lane_level.level(out_polys, ys, vfs, n_lanes, tunnel, ground)
    nv = np.array([len(p) for p in out_polys])
    vert_start = np.concatenate([[0], np.cumsum(nv)]).astype(np.uint32)
    xz = np.vstack(out_polys)
    seg = np.hypot(*np.diff(xz, axis=0).T)
    seg[vert_start[1:-1] - 1] = 0.0  # the jump between two edges is not length
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    length_cm = np.rint((cum[vert_start[1:] - 1] - cum[vert_start[:-1]]) * 100).astype(np.uint32)
    xz_cm = np.rint(xz * 100).astype(np.int32)

    boundary = boundary_mask(nodes.geometry.to_numpy(), area_5514)
    nflags = nodes["signals"].to_numpy(dtype=bool).astype(np.uint8) | (boundary.astype(np.uint8) << 1)
    nflags[list(parks.nodes)] |= NODE_GARAGE
    # a dead end at a building: a gate or a garage door cars come out of
    if foot is not None and len(foot):
        doors = np.unique(
            shapely.STRtree(foot).query(shapely.points(node_xz), predicate="dwithin", distance=DOOR_M)[0]
        )
        nflags[doors] |= NODE_DOOR

    hgv = edges["hgv"].to_numpy(dtype=int)
    eflags = (
        edges["oneway"].to_numpy(dtype=int).clip(0, 1)
        | (bridge.astype(int) << 1)
        | (tunnel.astype(int) << 2)
        | ((edges["tram"].to_numpy(dtype=bool) & ~tunnel).astype(int) << 3)
        | ((hgv == 1).astype(int) << 4)
        | ((hgv == 2).astype(int) << 5)
        | (edges["link"].to_numpy(dtype=bool).astype(int) << 6)
    ).astype(np.uint8)
    one = edges["oneway"].to_numpy(dtype=int) == 1
    lanes_f = edges["lanes_fwd"].fillna(1).to_numpy(dtype=int).clip(0, 255).astype(np.uint8)
    lanes_b = np.where(one, 0, edges["lanes_bwd"].fillna(1).to_numpy(dtype=int)).clip(0, 255).astype(np.uint8)
    # too narrow for a parked car beside its moving lanes: no kerb parking (the cars driving there
    # could not pass each other, user 2026-12-04)
    width = edges["width_m"].to_numpy(dtype=float)
    lanes = lanes_f.astype(float) + lanes_b
    narrow = np.isfinite(width) & (width < lanes * NARROW_LANE_M + NARROW_KERB_M)
    by_facade = facade_narrow(out_polys, lanes, foot)
    narrow_tag = int(narrow.sum())
    narrow |= by_facade
    eflags |= (narrow.astype(np.uint8) << 7).astype(np.uint8)
    speed = np.rint(edges["speed_mps"].to_numpy(dtype=float) * 3.6).clip(1, 255).astype(np.uint8)
    ku = boundary_layer(ctx, "ku")
    access, access_counts = tz.access_flags(
        load_curated("truck_rules"),
        ku["nazev"].to_numpy(dtype=object),
        ku.geometry.to_numpy(),
        edges["name"].to_numpy(dtype=object),
        edges.geometry.to_numpy(),
    )
    ring = edges["roundabout"].to_numpy(dtype=bool)
    access |= ring.astype(np.uint8) << ROUND_BIT
    turns = tuple(edges[c].to_numpy(dtype=np.uint16) for c in ("turn_fwd", "turn_bwd"))
    lit = nodes["signals"].to_numpy(dtype=bool)
    by_signals = signal_walls.near(node_xz, lit, walls or [])
    if ground is not None:
        by_signals += signal_walls.steep(node_xz, lit, ground)
    room = None
    if foot is not None and len(foot):
        every = foot if garden is None else np.r_[np.asarray(foot, dtype=object), garden]
        room = house_room.Walls(every, openings if openings is not None else np.zeros(0))
    lanes_in = (out_polys, tunnel | bridge, lanes_f, lanes_b)
    houses = house_room.rows(*lanes_in, room)
    corners = house_room.corners(*lanes_in, (frm, to), node_xz, room)
    blob = encode(
        np.rint(node_xz * 100).astype(np.int32),
        nflags,
        nodes["node_id"].to_numpy(dtype=np.uint32),
        (frm, to),
        edges["edge_id"].to_numpy(dtype=np.uint32),
        (edges["class_id"].to_numpy(dtype=np.uint8), lanes_f, lanes_b, speed, eflags),
        length_cm,
        vert_start,
        xz_cm,
        np.concatenate(ys),
        np.concatenate(vfs),
        access,
        turns,
        by_signals,
        houses,
        corners,
    )
    n, e, v = len(nodes), len(edges), len(xz)
    counts = {
        "nodes": n,
        "edges": e,
        "vertices": v,
        "deck_vertices": deck_v,
        "high_deck_vertices": high_v,
        "edges_wall_beside_kerb": [int(by_wall[:, 0].sum()), int(by_wall[:, 1].sum())],
        "tunnel_vertices": tunnel_v,
        "under": under_counts,
        "narrow_edges": {
            "width_tag": narrow_tag,
            "facades": int(by_facade.sum()),
            "total": int(narrow.sum()),
        },
        "truck_zone_edges": access_counts,
        "roundabout_edges": int(ring.sum()),
        "turn_lane_edges": int(((turns[0] > 0) | (turns[1] > 0)).sum()),
        "boundary_nodes": int(boundary.sum()),
        "signal_nodes": int(nodes["signals"].sum()),
        "walls_by_signals": len(by_signals),
        "edges_between_houses": len(houses[0]),
        "nodes_and_points_by_houses": [len(corners[0]), len(corners[2])],
        "lanes_over_an_edge": levelled,
        "bytes_network": len(blob),
    }
    geoms = np.empty(len(out_polys), dtype=object)
    geoms[:] = [shapely.linestrings(p) for p in out_polys]
    return blob, counts, geoms, bridge, tunnel, parks.ramps
