"""Walls vs buildings and ways (user item 4): cut wall pieces that run inside building footprints (the
Bludiště poked through the Hunger Wall), and open a gate where a wall crosses a road, footway or path,
a railway, tram line or funicular (the Petřín funicular passes through the Hunger Wall), or a short
tunnel through the wall (a gateway mapped as tunnel=yes / building_passage). Before 2026-12-03 rail
lines and short tunnels left the wall closed across them (user item 13).

Gates are cut from the wall lines (width = way width + 1 m, at least 3 m) and written to
`wallGates.json` so the renderer can draw an arch or lintel over the opening (docs/schemas.md).
Scene frame, metres.
"""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import shapely
from shapely.ops import substring

from . import lines as ln
from .terrain_tiles import sample_dem

SHRINK_M = 0.5  # a wall along a facade stays; only what lies deeper inside a building goes
MIN_PIECE_M = 2.0
GATE_PAD_M = 1.0
GATE_MIN_M = 3.0
GATE_MAX_M = 14.0
MERGE_M = 0.5  # openings closer than this become one gate
SKIP_WAY = ln.SKIP_HIGHWAY | {"sidewalk", "crossing", "proposed", "construction", "abandoned"}
PASSAGE_MAX_M = 40.0  # a tunnel this short that crosses a wall is a gateway through it
RAIL_GATE_M = 4.0  # opening for one track (rail, tram); the funicular is narrower
RAIL_GATE = {"funicular": 3.0}
FIELDS = ["x", "z", "y", "a", "w", "h", "t"]


def _pieces(g, lo_hi: list[tuple[float, float]]):
    """The parts of line `g` outside the closed intervals `lo_hi` (arc length), longer than MIN_PIECE_M."""
    length = g.length
    edges = [0.0]
    for lo, hi in lo_hi:
        edges += [lo, hi]
    edges.append(length)
    out = []
    for a, b in zip(edges[0::2], edges[1::2], strict=True):
        if b - a >= MIN_PIECE_M:
            out.append(substring(g, a, b))
    return out


def cut_buildings(wl: pd.DataFrame, foot: np.ndarray) -> tuple[pd.DataFrame, dict]:
    """Remove wall parts inside building footprints (shrunk by SHRINK_M)."""
    if not len(wl) or not len(foot):
        return wl, {"walls_cut_by_buildings": 0, "wall_pieces_removed_m": 0.0}
    inner = shapely.buffer(foot, -SHRINK_M)
    inner = inner[~shapely.is_empty(inner)]
    tree = shapely.STRtree(inner)
    geoms = wl["geometry"].to_numpy()
    rows, keep_geom = [], []
    cut_rows, removed = 0, 0.0
    for i, g in enumerate(geoms):
        hit = tree.query(g, predicate="intersects")
        if not len(hit):
            rows.append(i)
            keep_geom.append(g)
            continue
        rest = shapely.difference(g, shapely.union_all(inner[hit]))
        parts = [
            p for p in shapely.get_parts(rest) if p.geom_type == "LineString" and p.length >= MIN_PIECE_M
        ]
        merged = shapely.line_merge(shapely.multilinestrings(parts)) if parts else None
        parts = (
            [p for p in shapely.get_parts(merged) if p.length >= MIN_PIECE_M] if merged is not None else []
        )
        cut_rows += 1
        removed += g.length - sum(p.length for p in parts)
        for p in parts:
            rows.append(i)
            keep_geom.append(p)
    out = wl.iloc[rows].copy().reset_index(drop=True)
    out["geometry"] = np.array(keep_geom, dtype=object)
    return out, {"walls_cut_by_buildings": cut_rows, "wall_pieces_removed_m": round(removed, 1)}


def way_widths(ways: pd.DataFrame) -> np.ndarray:
    cls = ways["highway"].map(ln.road_class).to_numpy()
    tagged = ~ways["width_estimate"].astype(bool).to_numpy()
    drivable = ways["drivable"].astype(bool).to_numpy()
    fallback = np.array([ln.DEFAULT_WIDTH.get(c, 2.0) for c in cls])
    w = np.where(tagged | drivable, ways["width_m"].to_numpy(dtype=float), fallback)
    return np.where(cls >= 10, np.maximum(w, GATE_MIN_M - GATE_PAD_M), w)


def cut_gates(
    wl: pd.DataFrame, ways: pd.DataFrame, dem, rail: pd.DataFrame | None = None
) -> tuple[pd.DataFrame, list[list[float]], dict]:
    """Open a gate in each wall piece where a way or a rail line crosses it. Returns walls, gates, counts."""
    tunnel = ways["tunnel"].fillna(False).astype(bool).to_numpy()
    gate = tunnel | (ways["passage"].fillna(False).astype(bool).to_numpy() if "passage" in ways else False)
    short = shapely.length(ways["geometry"].to_numpy()) <= PASSAGE_MAX_M
    ok = (
        ~ways["highway"].isin(SKIP_WAY).to_numpy()
        & ~ways["bridge"].fillna(False).astype(bool).to_numpy()
        & (~tunnel | short)
        & ~ways["area"].fillna(False).astype(bool).to_numpy()
    )
    ways = ways[ok]
    passage = gate[ok]  # short tunnels through a wall (gateways)
    n_ways = len(ways)
    wgeom = ways["geometry"].to_numpy()
    width = np.clip(way_widths(ways) + GATE_PAD_M, GATE_MIN_M, GATE_MAX_M)
    if rail is not None and len(rail):
        r_tun = rail["tunnel"].fillna(False).astype(bool).to_numpy()
        r_short = shapely.length(rail["geometry"].to_numpy()) <= PASSAGE_MAX_M
        r_ok = (
            rail["railway"].isin(list(ln.RAIL_CLASS)).to_numpy()
            & ~rail["bridge"].fillna(False).astype(bool).to_numpy()
            & (~r_tun | r_short)
        )
        r = rail[r_ok]
        wgeom = np.concatenate([wgeom, r["geometry"].to_numpy()])
        rw = r["railway"].map(lambda k: RAIL_GATE.get(k, RAIL_GATE_M)).to_numpy(dtype=float)
        width = np.concatenate([width, np.clip(rw + GATE_PAD_M, GATE_MIN_M, GATE_MAX_M)])
    tree = shapely.STRtree(wgeom) if len(wgeom) else None
    rows, new_geom, gates = [], [], []
    crossings = 0
    new_kinds: list[list] = []  # [x, z, "rail" | "passage"]: crossings only the rail and passage rule opens
    if tree is None or not len(wl):
        return wl, gates, {"wall_gates": 0, "wall_way_crossings": 0, "wall_pieces_split": 0}
    split = 0
    for i, g in enumerate(wl["geometry"].to_numpy()):
        hits = tree.query(g, predicate="intersects")
        spans = []
        for k in hits:
            pts = shapely.intersection(g, wgeom[k])
            for p in shapely.get_parts(pts):
                if p.geom_type != "Point":
                    continue  # a way that runs along the wall is no crossing
                s = float(shapely.line_locate_point(g, p))
                spans.append((s - width[k] / 2, s + width[k] / 2))
                crossings += 1
                if k >= n_ways or passage[k]:
                    new_kinds.append([round(p.x, 1), round(p.y, 1), "rail" if k >= n_ways else "passage"])
        if not spans:
            rows.append(i)
            new_geom.append(g)
            continue
        spans.sort()
        merged = [list(spans[0])]
        for lo, hi in spans[1:]:
            if lo <= merged[-1][1] + MERGE_M:
                merged[-1][1] = max(merged[-1][1], hi)
            else:
                merged.append([lo, hi])
        length = g.length
        for lo, hi in merged:
            lo, hi = max(lo, 0.0), min(hi, length)
            if hi - lo < 0.5:
                continue
            mid = (lo + hi) / 2
            c = shapely.line_interpolate_point(g, mid)
            d0 = shapely.line_interpolate_point(g, max(mid - 1.0, 0.0))
            d1 = shapely.line_interpolate_point(g, min(mid + 1.0, length))
            ang = math.atan2(d1.y - d0.y, d1.x - d0.x)
            y = float(sample_dem(dem, np.array([c.x]), np.array([c.y]))[0])
            gates.append(
                [
                    round(c.x, 2), round(c.y, 2), round(y, 2), round(ang, 4), round(hi - lo, 2),
                    round(float(wl["cls"].iat[i]) / 4, 2), round(float(wl["width_m"].iat[i]), 2),
                ]
            )  # fmt: skip
        pieces = _pieces(g, [(max(lo, 0.0), min(hi, length)) for lo, hi in merged])
        split += len(pieces) != 1
        for p in pieces:
            rows.append(i)
            new_geom.append(p)
    out = wl.iloc[rows].copy().reset_index(drop=True)
    out["geometry"] = np.array(new_geom, dtype=object)
    return (
        out,
        gates,
        {
            "wall_gates": len(gates),
            "wall_way_crossings": crossings,
            "wall_pieces_split": split,
            "wall_rail_or_passage_crossings": len(new_kinds),
            "wall_rail_or_passage_sample": new_kinds[:12],
        },
    )
