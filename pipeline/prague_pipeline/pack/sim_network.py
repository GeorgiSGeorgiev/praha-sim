"""network.bin.gz (kind 2): the 06 drivable graph with scene-frame polylines (docs/schemas.md)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..context import Context
from ..io import read_layer
from . import sim_heights as sh
from .binfmt import KIND_NETWORK, Arr, encode_container, gzip_bytes
from .frame import krovak_to_scene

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
) -> bytes:
    """Pure encoder. attrs = (cls, lanesFwd, lanesBwd, speed km/h, flags), one u8 array each."""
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


def build(
    ctx: Context, hm: sh.HeightModel, area_5514, walls: list[np.ndarray] | None = None
) -> tuple[bytes, dict, np.ndarray, np.ndarray]:
    """Returns (file bytes gzip, counts, edge scene polylines object array, edge bridge flags);
    `walls`: terrain step polylines (pack/steps.py), no kerb parking beside them."""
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
    half = np.nan_to_num(edges["width_m"].to_numpy(dtype=float), nan=6.0) / 2
    by_wall = wall_sides(out_polys, half, walls or [])
    for k in np.flatnonzero(by_wall.any(axis=1)):
        vfs[k] = vfs[k] | np.uint8(V_WALL_RIGHT * by_wall[k, 0] + V_WALL_LEFT * by_wall[k, 1])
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

    hgv = edges["hgv"].to_numpy(dtype=int)
    eflags = (
        edges["oneway"].to_numpy(dtype=int).clip(0, 1)
        | (bridge.astype(int) << 1)
        | (tunnel.astype(int) << 2)
        | (edges["tram"].to_numpy(dtype=bool).astype(int) << 3)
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
    eflags |= (narrow.astype(np.uint8) << 7).astype(np.uint8)
    speed = np.rint(edges["speed_mps"].to_numpy(dtype=float) * 3.6).clip(1, 255).astype(np.uint8)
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
    )
    n, e, v = len(nodes), len(edges), len(xz)
    counts = {
        "nodes": n,
        "edges": e,
        "vertices": v,
        "deck_vertices": deck_v,
        "edges_wall_beside_kerb": [int(by_wall[:, 0].sum()), int(by_wall[:, 1].sum())],
        "tunnel_vertices": tunnel_v,
        "boundary_nodes": int(boundary.sum()),
        "signal_nodes": int(nodes["signals"].sum()),
        "bytes_network": len(blob),
    }
    geoms = np.empty(len(out_polys), dtype=object)
    geoms[:] = [shapely.linestrings(p) for p in out_polys]
    return blob, counts, geoms, bridge
