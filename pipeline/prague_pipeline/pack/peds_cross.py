"""Crossings where a mapped walkway runs over a car road at street level (pack/sim_peds.py).

OSM marks most crossings as their own `footway=crossing` way, but a pedestrian street or footway that
simply continues over a road (Karlova over Křižovnická to the Charles Bridge tower, user 2026-12-22)
has none: no zebra was drawn, no pedestrian light, and people walked over the tracks as on a pavement.
Here the part of such a walkway over the carriageway (half the road's width plus a margin each side of
the centreline crossing) becomes a crossing of its own. The renderer draws it as a zebra, and the sim
signals it when a junction controller is near (web/src/sim/peds/crossing-signals.ts).
"""

from __future__ import annotations

import numpy as np
import shapely
import shapely.ops

ACROSS_COS = 0.7  # a walkway at least this steep to the road (|sin| of the angle) runs across it
KERB_M = 0.5  # the crossing reaches this far past the carriageway's edge
MAPPED_NEAR_M = 8.0  # a mapped crossing this close on the same road: none added
MIN_HALF_M = 2.0
TANGENT_M = 1.0
UNMARKED = 3
MAX_CLASS = 7  # road classes 1-7 (motorway to residential) get crossings


def _dir(line, s: float) -> np.ndarray:
    a = line.interpolate(max(s - TANGENT_M, 0.0))
    b = line.interpolate(min(s + TANGENT_M, line.length))
    d = np.array([b.x - a.x, b.y - a.y])
    return d / max(float(np.hypot(*d)), 1e-9)


def split_crossings(
    walk: np.ndarray,
    attr: dict[str, np.ndarray],
    walk_types: tuple[int, ...],
    crossing_type: int,
    roads: np.ndarray,
    road_half: np.ndarray,
) -> tuple[np.ndarray, dict[str, np.ndarray], int]:
    """(walkways, their attributes, crossings added): each walkway of `walk_types` at street level
    (attr bridge/tunnel false, not a crossing already) is cut where it crosses an at-grade road in
    `roads` (EPSG:5514 lines, half widths `road_half`); the middle piece is a crossing (attr type
    `crossing_type`, xkind UNMARKED). Attributes of the pieces repeat their walkway's."""
    if not len(walk) or not len(roads):
        return walk, attr, 0
    tree = shapely.STRtree(roads)
    typ = attr["type"]
    mapped = walk[typ == crossing_type]
    mapped_tree = shapely.STRtree(mapped) if len(mapped) else None
    half = np.maximum(np.nan_to_num(road_half, nan=MIN_HALF_M), MIN_HALF_M)
    cuts: dict[int, list[tuple[float, float]]] = {}
    # walkway ends on a road point: (road, point) -> [(walkway, at its start, side of the road, reach)]
    ends: dict[tuple[int, float, float], list[tuple[int, bool, float, float]]] = {}
    for k, line in enumerate(walk):
        if int(typ[k]) not in walk_types or attr["bridge"][k] or attr["tunnel"][k]:
            continue
        for r in tree.query(line, predicate="intersects"):
            road = roads[int(r)]
            for p in shapely.get_parts(shapely.intersection(line, road)):
                if shapely.get_type_id(p) != 0:
                    continue
                s = line.project(p)
                end = s <= 0.5 or s >= line.length - 0.5
                d, t = (
                    _dir(line, min(max(s, TANGENT_M), max(line.length - TANGENT_M, 0.0))),
                    _dir(road, road.project(p)),
                )
                sin = abs(d[0] * t[1] - d[1] * t[0])
                if sin < ACROSS_COS:
                    continue
                if mapped_tree is not None:
                    near = mapped_tree.query(p, predicate="dwithin", distance=MAPPED_NEAR_M)
                    if len(near) and shapely.intersects(mapped[near], road).any():
                        continue
                reach = (half[int(r)] + KERB_M) / max(sin, 0.3)
                if not end:
                    cuts.setdefault(k, []).append((max(s - reach, 0.0), min(s + reach, line.length)))
                    continue
                # a walkway ending on the road: a crossing only where another one goes on from the far side
                start = s <= 0.5
                far = line.interpolate(min(reach, line.length) if start else max(line.length - reach, 0.0))
                side = float(t[0] * (far.y - p.y) - t[1] * (far.x - p.x))
                key = (int(r), round(p.x, 1), round(p.y, 1))
                ends.setdefault(key, []).append((k, start, side, reach))
    for group in ends.values():
        if not (any(g[2] > 0 for g in group) and any(g[2] < 0 for g in group)):
            continue
        for k, start, _, reach in group:
            ln = walk[k].length
            cuts.setdefault(k, []).append((0.0, min(reach, ln)) if start else (max(ln - reach, 0.0), ln))
    out_geom: list = []
    out_src: list[int] = []
    out_x: list[bool] = []
    added = 0
    for k, line in enumerate(walk):
        cut = cuts.get(k)
        if not cut:
            out_geom.append(line)
            out_src.append(k)
            out_x.append(False)
            continue
        cut.sort()
        merged = [list(cut[0])]
        for a, b in cut[1:]:
            if a <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], b)
            else:
                merged.append([a, b])
        pos = 0.0
        for a, b in merged:
            if a - pos > 0.05:
                out_geom.append(shapely.ops.substring(line, pos, a))
                out_src.append(k)
                out_x.append(False)
            out_geom.append(shapely.ops.substring(line, a, b))
            out_src.append(k)
            out_x.append(True)
            added += 1
            pos = b
        if line.length - pos > 0.05:
            out_geom.append(shapely.ops.substring(line, pos, line.length))
            out_src.append(k)
            out_x.append(False)
    src = np.array(out_src, dtype=np.int64)
    is_x = np.array(out_x, dtype=bool)
    new = {key: v[src].copy() for key, v in attr.items()}
    new["type"][is_x] = crossing_type
    if "xkind" in new:
        new["xkind"][is_x] = UNMARKED
    geoms = np.empty(len(out_geom), dtype=object)
    geoms[:] = out_geom
    return geoms, new, added


def split_at_roads(walk, attr, walk_types, crossing_type, edges):
    """split_crossings against the at-grade road edges of the 06 `edges` layer."""
    # streets only: a footway over a service road, a driveway or a living street (classes 8-9) is no crossing
    flat = (
        (edges["class_id"].to_numpy(dtype=np.int64) <= MAX_CLASS)
        & ~edges["tunnel"].fillna(False).to_numpy(dtype=bool)
        & ~edges["bridge"].fillna(False).to_numpy(dtype=bool)
    )
    roads = edges.geometry.to_numpy()[flat]
    return split_crossings(
        walk, attr, walk_types, crossing_type, roads, edges["width_m"].to_numpy(dtype=float)[flat] / 2
    )
