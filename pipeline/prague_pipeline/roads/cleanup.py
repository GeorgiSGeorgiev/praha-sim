"""06_roads car-network cleanup (M6b plan, part 1): doubled paths, gaps and kinked junction approaches.

Runs on the merged edges (EPSG:5514, node keys `u_key`/`v_key`) before the strong-component prune,
so a snapped gap can keep a street that the prune would otherwise cut. The drawn `ways` layer is not
touched: a dropped edge is still drawn, it is just not a car path.
- `drop_doubles`: dead-ended stubs beside a path are dropped; edges doubling a path at both ends are
  merged into it (the one with fewer tags goes) if a detour of about the same length still joins its
  two ends in the same direction(s).
- `snap_gaps`: a dead end (not a service road) is joined to the nearest car edge at the same level if
  the gap is under SNAP_NEAR_M or the street names match, unless a path or barrier marks it as closed.
- `simplify_junctions`: vertices within JUNCTION_R_M of a junction node are dropped where that moves
  the line by at most MAX_DEV_M, so approach paths have no kink just before the turn curve.
"""

from __future__ import annotations

import geopandas as gpd
import igraph as ig
import numpy as np
import pandas as pd
import shapely
import shapely.ops

from ..crs import s5514_to_wgs84
from . import netcheck as nc
from .graph import coord_keys

SNAP_NEAR_M = 4.0
SNAP_AHEAD_DEG = 90.0  # a short gap must lie in front of the dead end
SNAP_NAME_AHEAD_DEG = 60.0  # a same-name gap up to netcheck.GAP_M must lie roughly straight ahead
SNAP_ANY_M = 1.5  # closer than this, any direction
END_NODE_M = 2.0  # a snap point this close to a target's end uses that end node
BLOCK_M = 1.0  # a barrier this close to the gap, or a path starting at the dead end, keeps it closed
DETOUR_K, DETOUR_M = 1.5, 15.0  # a merged edge's ends must stay joined within K * length + M
JUNCTION_R_M = nc.KINK_NEAR_M
MAX_DEV_M = 2.5
ROUNDS = 3


def tag_score(edges: pd.DataFrame) -> np.ndarray:
    """More tagged (and more important) edges score higher; the lower one of a doubled pair goes."""
    s = 2.0 * edges["name"].notna().to_numpy() + edges["ref"].notna().to_numpy()
    s = s + (edges["speed_source"].to_numpy() == "tag") + ~edges["lanes_estimate"].to_numpy(dtype=bool)
    s = s + ~edges["width_estimate"].to_numpy(dtype=bool)
    return s + 0.1 * (10 - edges["class_id"].to_numpy(dtype=float))


def _arrays(edges: pd.DataFrame):
    g = edges.geometry.to_numpy()
    lvl = nc.level_key(edges["bridge"].to_numpy(), edges["tunnel"].to_numpy(), edges["layer"].to_numpy())
    return g, edges["u_key"].to_numpy(), edges["v_key"].to_numpy(), edges["oneway"].to_numpy(), lvl


class _Detours:
    """Directed graph of the edges to test whether an edge's ends stay joined without it."""

    def __init__(self, edges: pd.DataFrame):
        u, v = edges["u_key"].to_numpy(), edges["v_key"].to_numpy()
        keys, inv = np.unique(np.r_[u, v], return_inverse=True)
        n = len(u)
        self.iu, self.iv = inv[:n], inv[n:]
        two = np.flatnonzero(edges["oneway"].to_numpy() == 0)
        self.arc_edge = np.r_[np.arange(n), two]
        arcs = np.column_stack([np.r_[self.iu, self.iv[two]], np.r_[self.iv, self.iu[two]]])
        self.w = shapely.length(edges.geometry.to_numpy())[self.arc_edge].astype(float)
        self.g = ig.Graph(n=len(keys), edges=arcs.tolist(), directed=True)
        self.two = edges["oneway"].to_numpy() == 0

    def redundant(self, e: int, limit: float) -> bool:
        mine = self.arc_edge == e
        saved = self.w[mine].copy()
        self.w[mine] = 1e9
        pairs = [(self.iu[e], self.iv[e])] + ([(self.iv[e], self.iu[e])] if self.two[e] else [])
        ok = all(self.g.distances(a, b, weights=self.w)[0][0] <= limit for a, b in pairs)
        if not ok:
            self.w[mine] = saved
        return ok  # a dropped edge keeps its arcs blocked for the next tests


def drop_doubles(edges: gpd.GeoDataFrame) -> tuple[gpd.GeoDataFrame, dict]:
    stats = {"stubs_dropped": 0, "doubles_merged": 0}
    kept: set[int] = set()  # osm way lists of doubles kept for want of a detour (rounds repeat them)
    for _ in range(ROUNDS):
        g, u, v, one, lvl = _arrays(edges)
        d = nc.duplicates(g, u, v, one, lvl)
        if not len(d):
            break
        score = tag_score(edges)
        flagged = set(d["edge"].tolist())
        drop = set(d.loc[d["kind"] == "stub", "edge"].tolist())
        stats["stubs_dropped"] += len(drop)
        dup = d[d["kind"] == "dup"]
        length = shapely.length(g)
        detours = _Detours(edges)
        for e in sorted(dup["edge"].tolist(), key=lambda i: (score[i], length[i], i)):
            p = int(dup.loc[dup["edge"] == e, "partner"].iloc[0])
            if p in drop:
                continue
            if p in flagged and (score[p], length[p], -p) < (score[e], length[e], -e):
                continue  # mutual doubles: the partner has fewer tags and goes instead
            if detours.redundant(e, DETOUR_K * length[e] + DETOUR_M):
                drop.add(e)
                stats["doubles_merged"] += 1
            else:
                kept.add(edges["osm_ways"].iat[e] if "osm_ways" in edges else e)
        if not drop:
            break
        edges = edges.drop(index=edges.index[sorted(drop)]).reset_index(drop=True)
    return edges, {**stats, "doubles_kept_no_detour": len(kept)}


def snappable(gaps: pd.DataFrame) -> np.ndarray:
    """Gaps (netcheck.dead_end_gaps rows) that the cleanup joins unless a barrier or path closes them."""
    g, ahead = gaps["gap"].to_numpy(dtype=float), gaps["ahead_deg"].to_numpy(dtype=float)
    near = (g < SNAP_NEAR_M) & ((g < SNAP_ANY_M) | (ahead <= SNAP_AHEAD_DEG))
    return near | (gaps["name_match"].to_numpy(dtype=bool) & (ahead <= SNAP_NAME_AHEAD_DEG))


def _blocked(
    gap_lines: np.ndarray, dead_pts: np.ndarray, barriers: np.ndarray, paths: np.ndarray
) -> np.ndarray:
    out = np.zeros(len(gap_lines), bool)
    if len(barriers):
        i, _ = shapely.STRtree(barriers).query(gap_lines, predicate="dwithin", distance=BLOCK_M)
        out[i] = True
    if len(paths):
        ends = np.r_[shapely.get_point(paths, 0), shapely.get_point(paths, -1)]
        i, _ = shapely.STRtree(ends).query(dead_pts, predicate="dwithin", distance=BLOCK_M)
        out[i] = True
    return out


def _key(x: float, y: float) -> int:
    lon, lat = s5514_to_wgs84().transform(np.array([x]), np.array([y]))
    return int(coord_keys(np.asarray(lon), np.asarray(lat))[0])


def snap_gaps(
    edges: gpd.GeoDataFrame, barriers: np.ndarray, paths: np.ndarray
) -> tuple[gpd.GeoDataFrame, dict]:
    """`barriers`: barrier points and lines, `paths`: non-car highway lines (EPSG:5514)."""
    g, u, v, one, lvl = _arrays(edges)
    gaps = nc.dead_end_gaps(g, u, v, edges["highway"].to_numpy(), lvl, edges["name"].to_numpy())
    gaps = gaps[snappable(gaps)].sort_values(["gap", "edge"]).reset_index(drop=True)
    stats = {"gaps_found": int(len(gaps)), "gaps_snapped_near": 0, "gaps_snapped_name": 0, "gaps_blocked": 0}
    if not len(gaps):
        return edges, {**stats, "edges_split_for_snaps": 0}
    pts = shapely.points(gaps[["x", "y"]].to_numpy())
    lines = shapely.linestrings(
        np.stack([gaps[["x", "y"]].to_numpy(), gaps[["px", "py"]].to_numpy()], axis=1)
    )
    blocked = _blocked(lines, pts, barriers, paths)
    length = shapely.length(g)
    dead = set(gaps["node"].tolist())
    resolved: set[int] = set()
    splits: dict[int, list[tuple[float, int]]] = {}
    geoms = list(g)
    extended: set[int] = set()
    for r, row in enumerate(gaps.itertuples(index=False)):
        if int(row.target) in extended or int(row.edge) in splits:
            continue  # its geometry or its cut points would no longer match the measured gap
        if row.node in resolved:
            continue
        t, s = int(row.target), float(row.s)
        if s <= END_NODE_M:
            node, xy = int(u[t]), shapely.get_coordinates(g[t])[0]
        elif s >= length[t] - END_NODE_M:
            node, xy = int(v[t]), shapely.get_coordinates(g[t])[-1]
        else:
            node, xy = None, np.array([row.px, row.py])
        resolved.add(int(row.node))
        if node in dead:
            resolved.add(node)  # two dead ends facing each other are one gap
        if blocked[r]:
            stats["gaps_blocked"] += 1
            continue
        if node is None:
            node = _key(*xy)
            splits.setdefault(t, []).append((s, node))
        e = int(row.edge)
        extended.add(e)
        c = shapely.get_coordinates(geoms[e])
        if row.end == 0:
            geoms[e] = shapely.linestrings(np.vstack([xy, c]))
            edges.at[edges.index[e], "u_key"] = node
        else:
            geoms[e] = shapely.linestrings(np.vstack([c, xy]))
            edges.at[edges.index[e], "v_key"] = node
        stats["gaps_snapped_name" if row.name_match and row.gap >= SNAP_NEAR_M else "gaps_snapped_near"] += 1
    edges = edges.set_geometry(gpd.GeoSeries(geoms, index=edges.index, crs=edges.crs))
    edges, n_split = _split(edges, splits)
    return edges, {**stats, "edges_split_for_snaps": n_split}


def _split(
    edges: gpd.GeoDataFrame, splits: dict[int, list[tuple[float, int]]]
) -> tuple[gpd.GeoDataFrame, int]:
    """Cut each target edge at its snap points (sorted along it) into pieces with the new node keys."""
    pieces, drop = [], []
    for t, cuts in splits.items():
        row = edges.iloc[t]
        line = row.geometry
        cuts = sorted(cuts)
        at = [0.0] + [s for s, _ in cuts] + [line.length]
        keys = [int(row["u_key"])] + [k for _, k in cuts] + [int(row["v_key"])]
        for a, b, ka, kb in zip(at[:-1], at[1:], keys[:-1], keys[1:], strict=True):
            if b - a < 1e-3 or ka == kb:
                continue
            p = row.copy()
            p["u_key"], p["v_key"] = ka, kb
            p["geometry"] = shapely.ops.substring(line, a, b)
            pieces.append(p)
        drop.append(edges.index[t])
    if not drop:
        return edges, 0
    rest = edges.drop(index=drop)
    out = pd.concat([rest, gpd.GeoDataFrame(pieces, crs=edges.crs)], ignore_index=True)
    return gpd.GeoDataFrame(out, geometry="geometry", crs=edges.crs), len(drop)


def _deviation(c: np.ndarray, a: int, b: int) -> float:
    """Largest distance of the vertices strictly between a and b from the chord c[a] -> c[b]."""
    if b - a < 2:
        return 0.0
    chord = shapely.linestrings(c[[a, b]])
    return float(shapely.distance(shapely.points(c[a + 1 : b]), chord).max())


def _trim(c: np.ndarray) -> np.ndarray:
    """Drop vertices after c[0] within JUNCTION_R_M of it, as far as MAX_DEV_M allows."""
    j = 1
    while j < len(c) - 1 and np.hypot(*(c[j] - c[0])) < JUNCTION_R_M:
        j += 1
    while j > 1 and _deviation(c, 0, j) > MAX_DEV_M:
        j -= 1
    return np.vstack([c[:1], c[j:]])


def simplify_junctions(edges: gpd.GeoDataFrame, roundabout: np.ndarray) -> tuple[gpd.GeoDataFrame, dict]:
    g, u, v, _, _ = _arrays(edges)
    du, dv = nc.end_degrees(u, v)
    bad = nc.kinks(g, u, v)
    touched = np.zeros(len(g), bool)
    touched[bad["edge"].to_numpy(dtype=int)] = True
    touched &= ~np.asarray(roundabout, bool)
    geoms, removed, changed = list(g), 0, 0
    for e in np.flatnonzero(touched):
        c = shapely.get_coordinates(g[e])
        n0 = len(c)
        if du[e] >= 3:
            c = _trim(c)
        if dv[e] >= 3:
            c = _trim(c[::-1])[::-1]
        if len(c) < n0:
            geoms[e] = shapely.linestrings(c)
            removed += n0 - len(c)
            changed += 1
    edges = edges.set_geometry(gpd.GeoSeries(geoms, index=edges.index, crs=edges.crs))
    return edges, {
        "kinked_edges": int(touched.sum()),
        "kink_edges_simplified": changed,
        "kink_vertices_removed": removed,
    }
