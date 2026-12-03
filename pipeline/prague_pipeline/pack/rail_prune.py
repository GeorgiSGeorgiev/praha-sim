"""Railway yard stubs pruned: dead-end yard, siding and spur tracks are left out of the tiles and the
train snapping (user 2026-12-03: "the rails to be continuous, with low amount of service dead-ends").

OSM maps every stub of the main station's throats: storage sidings ending in the middle of the yard,
spurs to buffer stops by the hall. Drawn as ballast strips they read as broken track. A railway way is
cut into pieces at the vertices it shares with other ways (OSM junctions); a piece tagged
`service` in PRUNE_SERVICE whose end no other piece touches is removed, again and again, until the
stub is gone or its pruned length would pass MAX_STUB_M (a long siding to a depot stays). Main lines
(no `service` tag) and crossovers are never removed, so every through route stays continuous.
"""

from __future__ import annotations

import collections

import geopandas as gpd
import numpy as np
import shapely

PRUNE_SERVICE = frozenset({"yard", "siding", "spur"})
GRAPH_RAILWAY = frozenset({"rail", "light_rail", "narrow_gauge"})  # one network (trams and metro are apart)
MAX_STUB_M = 250.0
KEY_M = 0.01  # shared OSM vertices are identical; this only absorbs float noise


def _key(p) -> tuple[int, int]:
    return (round(p[0] / KEY_M), round(p[1] / KEY_M))


def prune_stubs(rail: gpd.GeoDataFrame) -> tuple[gpd.GeoDataFrame, dict[str, float]]:
    """`rail` without its dead-end service stubs (columns kept; a way that loses part of its length
    becomes one row per kept stretch). Needs columns `railway`, `service` and a geometry."""
    geoms = rail.geometry.to_numpy()
    railway = rail["railway"].astype("string").fillna("").to_numpy()
    service = rail["service"].astype("string").fillna("").to_numpy()
    rows = np.flatnonzero(np.isin(railway, list(GRAPH_RAILWAY)))
    coords = {int(r): np.asarray(geoms[r].coords)[:, :2] for r in rows}
    use: collections.Counter = collections.Counter()
    for c in coords.values():
        for k in {_key(p) for p in c}:
            use[k] += 1
    # pieces between junction vertices: (row, first vertex, last vertex, end keys, length)
    pieces: list[tuple[int, int, int, tuple, tuple, float]] = []
    for r, c in coords.items():
        ks = [_key(p) for p in c]
        cut = [0] + [j for j in range(1, len(c) - 1) if use[ks[j]] > 1] + [len(c) - 1]
        for a, b in zip(cut[:-1], cut[1:], strict=True):
            seg = c[a : b + 1]
            pieces.append((r, a, b, ks[a], ks[b], float(np.hypot(*np.diff(seg, axis=0).T).sum())))
    deg: collections.Counter = collections.Counter()
    for p in pieces:
        deg[p[3]] += 1
        deg[p[4]] += 1
    prunable = [railway[p[0]] == "rail" and service[p[0]] in PRUNE_SERVICE for p in pieces]
    alive = [True] * len(pieces)
    stub = collections.defaultdict(float)  # pruned length hanging off a node so far
    changed = True
    while changed:
        changed = False
        for i, (_, _, _, ka, kb, length) in enumerate(pieces):
            if not (alive[i] and prunable[i]):
                continue
            for dead, other in ((ka, kb), (kb, ka)):
                if deg[dead] == 1 and stub[dead] + length <= MAX_STUB_M:
                    alive[i] = False
                    deg[ka] -= 1
                    deg[kb] -= 1
                    if deg[other] > 0:
                        stub[other] = max(stub[other], stub[dead] + length)
                    changed = True
                    break
    gone = collections.defaultdict(list)
    for i, p in enumerate(pieces):
        if not alive[i]:
            gone[p[0]].append(i)
    counts = {
        "pieces_pruned": int(sum(not a for a in alive)),
        "ways_touched": len(gone),
        "pruned_m": round(sum(p[5] for i, p in enumerate(pieces) if not alive[i]), 1),
    }
    if not gone:
        return rail, counts
    keep_idx: list[int] = []
    new_geoms: list = []
    for r in range(len(rail)):
        if r not in gone:
            keep_idx.append(r)
            new_geoms.append(geoms[r])
            continue
        c = coords[r]
        kept = [c[p[1] : p[2] + 1] for i, p in enumerate(pieces) if p[0] == r and alive[i]]
        if not kept:
            continue
        merged = (
            shapely.line_merge(shapely.MultiLineString(kept))
            if len(kept) > 1
            else shapely.LineString(kept[0])
        )
        for part in shapely.get_parts(merged):
            keep_idx.append(r)
            new_geoms.append(part)
    out = rail.iloc[keep_idx].copy()
    out[rail.geometry.name] = gpd.GeoSeries(new_geoms, index=out.index, crs=rail.crs)
    return out.reset_index(drop=True), counts
