"""flood.bin.gz (kind 7): the flood model of 12_flood for the simulation (docs/schemas.md, "flood.bin.gz").

Discharges are m3/s as u16 (65535 = never); heights are the network's `y_cm - 15000` u16. The road and
walk closure discharges are read off the network.bin and peds.bin just built, edge by edge.
"""

from __future__ import annotations

import json

import numpy as np
import shapely

from ..context import Context
from ..io import read_layer
from . import sim_heights as sh
from .binfmt import KIND_FLOOD, Arr, decode_container, encode_container, gzip_bytes
from .frame import to_scene

BUDGET_BYTES = 1_500_000
NEVER = 65535
SAMPLE_M = 5.0
# the depth (m) at which a road / a footway is closed: the thresholds 0.15 and 0.10 of 12_flood
ROAD_KEY, WALK_KEY, WET_KEY = 15, 10, 0
F_ROAD_BRIDGE, F_ROAD_TUNNEL = 2, 4  # network.bin edge flag bits
F_WALK_BRIDGE, F_WALK_TUNNEL = 1, 2  # peds.bin edge flag bits


def sample_edges(xz_cm: np.ndarray, vert_start: np.ndarray, step_m: float = SAMPLE_M):
    """Points every `step_m` along each polyline, ends included: (edge index, x m, z m) flat arrays."""
    xz = xz_cm.reshape(-1, 2) / 100.0
    eid, px, pz = [], [], []
    for e in range(len(vert_start) - 1):
        p = xz[vert_start[e] : vert_start[e + 1]]
        if not len(p):
            continue
        seg = np.hypot(*np.diff(p, axis=0).T) if len(p) > 1 else np.zeros(0)
        cum = np.concatenate([[0.0], np.cumsum(seg)])
        s = np.unique(np.append(np.arange(0.0, cum[-1], step_m), cum[-1]))
        eid.append(np.full(len(s), e))
        px.append(np.interp(s, cum, p[:, 0]))
        pz.append(np.interp(s, cum, p[:, 1]))
    if not eid:
        return np.empty(0, int), np.empty(0), np.empty(0)
    return np.concatenate(eid), np.concatenate(px), np.concatenate(pz)


def edge_close(
    n_edges: int,
    xz_cm: np.ndarray,
    vert_start: np.ndarray,
    flags: np.ndarray,
    bridge_bit: int,
    tunnel_bit: int,
    depth_q: np.ndarray,
    wet_q: np.ndarray,
    index_of,
) -> np.ndarray:
    """u16 per edge: the lowest closing discharge over its samples (`depth_q`, per cell). Bridge edges
    never close; a tunnel edge closes when either end is wet (`wet_q` > 0 depth)."""
    out = np.full(n_edges, NEVER, dtype=np.uint16)
    eid, x, z = sample_edges(xz_cm, vert_start)
    if len(eid):
        cell = index_of(x, z)
        ok = cell >= 0
        np.minimum.at(out, eid[ok], depth_q[cell[ok]])
    tunnel = (flags & tunnel_bit) > 0
    for e in np.flatnonzero(tunnel):
        ends = np.array([vert_start[e], vert_start[e + 1] - 1])
        xy = xz_cm.reshape(-1, 2)[ends] / 100.0
        cell = index_of(xy[:, 0], xy[:, 1])
        cell = cell[cell >= 0]
        out[e] = wet_q[cell].min() if len(cell) else NEVER
    out[(flags & bridge_bit) > 0] = NEVER
    return out


def encode(
    meta: list[int],
    q: np.ndarray,
    chain_xz_cm: np.ndarray,
    wse: np.ndarray,
    cells: tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray],
    roads: tuple[np.ndarray, np.ndarray],
    walks: tuple[np.ndarray, np.ndarray],
    barriers: tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray],
) -> bytes:
    index, ground, chain, wet, wet_bar = cells
    start, xz_cm, top, mobile = barriers
    sections = {
        0: [np.array(meta, dtype=np.int32)],
        1: [
            q.astype(np.uint16),
            Arr(chain_xz_cm.astype(np.int32).reshape(-1), delta=2),
            wse.astype(np.uint16).reshape(-1),
        ],
        2: [
            Arr(index.astype(np.uint32), delta=1),
            ground.astype(np.uint16),
            chain.astype(np.uint16),
            wet.astype(np.uint16),
            wet_bar.astype(np.uint16),
        ],
        3: [roads[0].astype(np.uint16), roads[1].astype(np.uint16)],
        4: [walks[0].astype(np.uint16), walks[1].astype(np.uint16)],
        5: [
            start.astype(np.uint32),
            Arr(xz_cm.astype(np.int32).reshape(-1), delta=2),
            top.astype(np.uint16),
            mobile.astype(np.uint8),
        ],
    }
    return gzip_bytes(encode_container(sections, KIND_FLOOD))


def _barriers(ctx: Context, top_default: float) -> tuple:
    g = read_layer(ctx.paths.build("12_flood") / "barriers.gpkg", "barriers")
    starts, pts, tops, mob = [0], [], [], []
    for geom, top, m in zip(
        g.geometry.to_numpy(), g["top_m"].to_numpy(), g["mobile"].to_numpy(), strict=True
    ):
        for part in shapely.get_parts(to_scene(np.array([geom], dtype=object))[0]):
            xy = shapely.get_coordinates(part)
            if len(xy) < 2:
                continue
            pts.append(np.rint(xy * 100).astype(np.int32))
            starts.append(starts[-1] + len(xy))
            tops.append(top if np.isfinite(top) else top_default)
            mob.append(1 if m else 0)
    xz = np.vstack(pts) if pts else np.empty((0, 2), np.int32)
    return (
        np.array(starts, dtype=np.uint32),
        xz,
        sh.to_u16(np.array(tops, dtype=float)),
        np.array(mob, dtype=np.uint8),
    )


def build(ctx: Context, net: bytes, peds: bytes) -> tuple[bytes, dict]:
    d = ctx.paths.build("12_flood")
    meta = json.loads((d / "flood.json").read_text(encoding="utf-8"))
    _, nsec = decode_container(net)
    _, psec = decode_container(peds)
    n_e, n_pe = len(nsec[2][0]), len(psec[2][0])
    steps = np.array(meta["steps_m3s"])
    if meta.get("empty"):  # no river inside the terrain (the fixture): a model that never floods
        never = np.full(n_e, NEVER, dtype=np.uint16), np.full(n_e, NEVER, dtype=np.uint16)
        never_p = np.full(n_pe, NEVER, dtype=np.uint16), np.full(n_pe, NEVER, dtype=np.uint16)
        e = np.empty(0, np.uint16)
        head = [1, 0, 0, len(steps), 500, 0, 0, 0, 0, n_e, n_pe, 0]
        blob = encode(
            head,
            steps,
            np.empty((0, 2)),
            e,
            (np.empty(0, np.uint32), e, e, e, e),
            never,
            never_p,
            (np.zeros(1, np.uint32), np.empty((0, 2)), e, np.empty(0, np.uint8)),
        )
        return blob, {"empty": True, "bytes": len(blob), "edges": n_e, "walk_edges": n_pe}

    g = meta["grid"]
    z = np.load(d / "cells.npz")
    nx, nz = g["nx"], g["nz"]

    def index_of(x, zz):
        ix = np.floor((np.asarray(x) - g["x0"]) / g["cell"]).astype(np.int64)
        iz = np.floor((np.asarray(zz) - g["z0"]) / g["cell"]).astype(np.int64)
        ok = (ix >= 0) & (ix < nx) & (iz >= 0) & (iz < nz)
        return np.where(ok, iz * nx + ix, -1)

    wet, wet_bar = z["free_0"], z["bar_0"]
    pick = np.flatnonzero(z["inside"] & (wet != NEVER))
    ground_u16 = sh.to_u16(z["ground"][pick].astype(float))
    label = z["label"][pick]
    cells = (pick, ground_u16, label, wet[pick], wet_bar[pick])

    ex, ps = nsec[2], psec[2]
    gx, gp = nsec[3], psec[3]
    roads = tuple(
        edge_close(
            n_e,
            gx[0],
            ex[9],
            ex[7],
            F_ROAD_BRIDGE,
            F_ROAD_TUNNEL,
            z[f"{k}_{ROAD_KEY}"],
            z[f"{k}_0"],
            index_of,
        )
        for k in ("free", "bar")
    )
    walks = tuple(
        edge_close(
            n_pe,
            gp[0],
            ps[7],
            ps[5],
            F_WALK_BRIDGE,
            F_WALK_TUNNEL,
            z[f"{k}_{WALK_KEY}"],
            z[f"{k}_0"],
            index_of,
        )
        for k in ("free", "bar")
    )
    st = np.array(meta["stations_scene_m"])
    wse = sh.to_u16(np.array(meta["wse_m"]).T)  # (C, S) station-major
    bars = _barriers(
        ctx, float(np.nanmax(np.array(meta["wse_m"])[steps.tolist().index(meta["design"]["q"])]))
    )
    head = [1, len(pick), len(st), len(steps), 500, round(g["x0"] * 100), round(g["z0"] * 100)]
    head += [nx, nz, n_e, n_pe, len(bars[2])]
    blob = encode(head, steps, np.rint(st * 100), wse, cells, roads, walks, bars)
    q100 = 4020
    counts = {
        "cells": len(pick),
        "stations": len(st),
        "steps": len(steps),
        "road_edges_closed_by_q100": [int((r <= q100).sum()) for r in roads],
        "walk_edges_closed_by_q100": [int((w <= q100).sum()) for w in walks],
        "road_edges_closed_by_6000": [int((r <= 6000).sum()) for r in roads],
        "road_edges": n_e,
        "walk_edges": n_pe,
        "barrier_lines": len(bars[2]),
        "barrier_lines_mobile": int(bars[3].sum()),
        "bytes": len(blob),
    }
    return blob, counts
