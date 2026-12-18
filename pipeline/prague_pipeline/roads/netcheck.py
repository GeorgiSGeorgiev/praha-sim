"""Car-network checks shared by `pp net-audit` and the 06_roads cleanup (roads/cleanup.py).

All inputs are plain arrays in EPSG:5514 metres, one row per directed-or-two-way edge, with node keys
`u`/`v` (any int64 ids). Four kinds of fault (M6b plan, part 1):
- duplicate stretches: an edge that runs beside another path (parallel, same level) for most of its
  length, either dead-ended (`stub`) or connected at both ends (`dup`, a doubled path);
- orphans: edges outside the largest connected piece of the network;
- false dead ends: a dead end (not a service road) with another car edge near it at the same level;
- kinks: a heading change at one vertex near a junction node.
"""

from __future__ import annotations

import igraph as ig
import numpy as np
import pandas as pd
import shapely

STUB_NEAR_M = 4.0  # a stub runs within this of the path it doubles
DUP_NEAR_M = 3.0  # two connected edges this close along most of the shorter one are duplicates
PARALLEL_DEG = 20.0
BESIDE_SHARE = 0.7  # share of an edge's samples that must lie beside another path
SHORT_M = 80.0  # a connected edge within STUB_NEAR_M (not DUP_NEAR_M) of a path counts up to this long
SAMPLE_M = 2.0
END_SKIP_M = 3.0  # samples this close to a junction end are skipped (everything is near there)
GAP_M = 12.0
KINK_DEG = 25.0
KINK_NEAR_M = 10.0


def level_key(bridge: np.ndarray, tunnel: np.ndarray, layer: np.ndarray) -> np.ndarray:
    """One int per edge: equal keys are at the same level (bridge, tunnel, OSM layer)."""
    lay = np.nan_to_num(np.asarray(layer, dtype=float)).astype(np.int64)
    return (
        np.asarray(bridge, bool).astype(np.int64)
        | (np.asarray(tunnel, bool).astype(np.int64) << 1)
        | ((lay + 16) << 2)
    )


def end_degrees(u: np.ndarray, v: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Number of edge ends at each edge's u and v node (a loop counts twice)."""
    keys, inv, cnt = np.unique(np.r_[u, v], return_inverse=True, return_counts=True)
    n = len(u)
    return cnt[inv[:n]], cnt[inv[n:]]


def _heading(geoms: np.ndarray, d: np.ndarray, length: np.ndarray) -> np.ndarray:
    """Heading (radians) of each line at distance d along it, from points 0.75 m either side."""
    a = shapely.line_interpolate_point(geoms, np.clip(d - 0.75, 0, length))
    b = shapely.line_interpolate_point(geoms, np.clip(d + 0.75, 0, length))
    return np.arctan2(shapely.get_y(b) - shapely.get_y(a), shapely.get_x(b) - shapely.get_x(a))


def _angle_deg(h1: np.ndarray, h2: np.ndarray, directed: np.ndarray) -> np.ndarray:
    """Heading difference in degrees; undirected pairs compare modulo 180."""
    a = np.abs(np.degrees((h1 - h2 + np.pi) % (2 * np.pi) - np.pi))
    return np.where(directed, a, np.minimum(a, 180 - a))


def beside(
    geoms: np.ndarray, oneway: np.ndarray, level: np.ndarray, du: np.ndarray, dv: np.ndarray
) -> pd.DataFrame:
    """Per edge: share of its samples within STUB_NEAR_M / DUP_NEAR_M of another parallel edge at the
    same level, and the edge most of those samples lie beside (`partner4`, `partner3`, -1 if none)."""
    n = len(geoms)
    length = shapely.length(geoms)
    k = np.maximum(1, np.ceil(length / SAMPLE_M)).astype(int)
    edge = np.repeat(np.arange(n), k)
    first = np.repeat(np.cumsum(k) - k, k)
    d = (np.arange(len(edge)) - first + 0.5) * (length / k)[edge]
    skip = ((d < END_SKIP_M) & (du[edge] > 1)) | ((d > length[edge] - END_SKIP_M) & (dv[edge] > 1))
    skip &= k[edge] > 1
    edge, d = edge[~skip], d[~skip]
    out = pd.DataFrame({"samples": np.bincount(edge, minlength=n)})
    for col in ("share4", "share3"):
        out[col] = 0.0
    for col in ("partner4", "partner3"):
        out[col] = -1
    if not len(edge):
        return out
    pts = shapely.line_interpolate_point(geoms[edge], d)
    tree = shapely.STRtree(geoms)
    si, ti = tree.query(pts, predicate="dwithin", distance=STUB_NEAR_M)
    keep = (ti != edge[si]) & (level[ti] == level[edge[si]])
    si, ti = si[keep], ti[keep]
    dist = shapely.distance(pts[si], geoms[ti])
    h_e = _heading(geoms[edge[si]], d[si], length[edge[si]])
    s_t = shapely.line_locate_point(geoms[ti], pts[si])
    h_t = _heading(geoms[ti], s_t, length[ti])
    directed = (oneway[edge[si]] != 0) & (oneway[ti] != 0)
    par = _angle_deg(h_e, h_t, directed) <= PARALLEL_DEG
    pairs = pd.DataFrame({"s": si[par], "t": ti[par], "dist": dist[par]})
    for near, share, partner in ((STUB_NEAR_M, "share4", "partner4"), (DUP_NEAR_M, "share3", "partner3")):
        p = pairs[pairs["dist"] <= near].sort_values(["s", "dist"]).drop_duplicates("s")
        if not len(p):
            continue
        p = p.assign(e=edge[p["s"].to_numpy()])
        hits = p.groupby("e").size()
        out.loc[hits.index, share] = hits.to_numpy() / out.loc[hits.index, "samples"].to_numpy()
        mode = p.groupby(["e", "t"]).size().reset_index(name="c").sort_values(["e", "c", "t"])
        mode = mode.drop_duplicates("e", keep="last")
        out.loc[mode["e"].to_numpy(), partner] = mode["t"].to_numpy()
    return out


def duplicates(
    geoms: np.ndarray, u: np.ndarray, v: np.ndarray, oneway: np.ndarray, level: np.ndarray
) -> pd.DataFrame:
    """Edges that double another path: kind 'stub' (dead-ended) or 'dup' (connected at both ends)."""
    du, dv = end_degrees(u, v)
    b = beside(geoms, oneway, level, du, dv)
    dead = (du == 1) | (dv == 1)
    length = shapely.length(geoms)
    s4, s3 = b["share4"].to_numpy(), b["share3"].to_numpy()
    stub = dead & (s4 >= BESIDE_SHARE)
    dup = ~dead & (((length <= SHORT_M) & (s4 >= BESIDE_SHARE)) | (s3 >= BESIDE_SHARE))
    idx = np.flatnonzero(stub | dup)
    use3 = dup[idx] & (s3[idx] >= BESIDE_SHARE) & ~((length[idx] <= SHORT_M) & (s4[idx] >= BESIDE_SHARE))
    partner = np.where(use3, b["partner3"].to_numpy()[idx], b["partner4"].to_numpy()[idx])
    mid = shapely.line_interpolate_point(geoms[idx], 0.5, normalized=True)
    return pd.DataFrame(
        {
            "edge": idx,
            "kind": np.where(stub[idx], "stub", "dup"),
            "partner": partner,
            "share": np.where(use3, s3[idx], s4[idx]).round(2),
            "length_m": length[idx].round(1),
            "x": shapely.get_x(mid),
            "y": shapely.get_y(mid),
        }
    )


def components(u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Per edge: True if it lies in the largest (undirected) connected piece of the network."""
    nodes, inv = np.unique(np.r_[u, v], return_inverse=True)
    n = len(u)
    g = ig.Graph(n=len(nodes), edges=np.column_stack([inv[:n], inv[n:]]).tolist(), directed=False)
    member = np.asarray(g.connected_components().membership)
    sizes = np.bincount(member[inv[:n]], minlength=member.max() + 1)  # by edge count
    return member[inv[:n]] == int(np.argmax(sizes))


def dead_end_gaps(
    geoms: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    highway: np.ndarray,
    level: np.ndarray,
    name: np.ndarray,
    inner=None,
) -> pd.DataFrame:
    """Dead ends of non-service edges with another car edge (not touching this one) within GAP_M at the
    same level. `ahead_deg`: angle between the way out of the dead end and the nearest point; `inner`:
    optional polygon, dead ends outside it are skipped (cuts at the graph's edge)."""
    du, dv = end_degrees(u, v)
    rows = []
    for end, deg, node in ((0, du, u), (1, dv, v)):
        sel = np.flatnonzero((deg == 1) & (np.asarray(highway) != "service") & (u != v))
        rows.append(pd.DataFrame({"edge": sel, "end": end, "node": node[sel]}))
    de = pd.concat(rows, ignore_index=True)
    cols = ["edge", "end", "node", "target", "gap", "s", "name_match", "ahead_deg", "x", "y", "px", "py"]
    if not len(de):
        return pd.DataFrame(columns=cols)
    e = de["edge"].to_numpy()
    length = shapely.length(geoms)
    at = np.where(de["end"].to_numpy() == 0, 0.0, length[e])
    pts = shapely.line_interpolate_point(geoms[e], at)
    if inner is not None:
        ok = shapely.contains_xy(inner, shapely.get_x(pts), shapely.get_y(pts))
        de, e, at, pts = de[ok].reset_index(drop=True), e[ok], at[ok], pts[ok]
    tree = shapely.STRtree(geoms)
    si, ti = tree.query(pts, predicate="dwithin", distance=GAP_M)
    es = e[si]
    touch = (u[ti] == u[es]) | (u[ti] == v[es]) | (v[ti] == u[es]) | (v[ti] == v[es])
    keep = (ti != es) & ~touch & (level[ti] == level[es])
    si, ti = si[keep], ti[keep]
    p = pd.DataFrame({"i": si, "target": ti, "gap": shapely.distance(pts[si], geoms[ti])})
    p = p.sort_values(["i", "gap", "target"]).drop_duplicates("i")
    i, t = p["i"].to_numpy(), p["target"].to_numpy()
    s = shapely.line_locate_point(geoms[t], pts[i])
    q = shapely.line_interpolate_point(geoms[t], s)
    # the way out of the dead end: from 2 m inside the edge to the dead end
    inside = np.where(de["end"].to_numpy()[i] == 0, np.minimum(2.0, length[e[i]]), length[e[i]] - 2.0)
    back = shapely.line_interpolate_point(geoms[e[i]], np.clip(inside, 0, length[e[i]]))
    ox, oy = shapely.get_x(pts[i]) - shapely.get_x(back), shapely.get_y(pts[i]) - shapely.get_y(back)
    gx, gy = shapely.get_x(q) - shapely.get_x(pts[i]), shapely.get_y(q) - shapely.get_y(pts[i])
    ahead = np.degrees(np.abs(np.arctan2(ox * gy - oy * gx, ox * gx + oy * gy)))
    nm = pd.Series(name, dtype="string").fillna("")
    a, b = nm.iloc[e[i]].to_numpy(), nm.iloc[t].to_numpy()
    match = (a != "") & (a == b)
    return pd.DataFrame(
        {
            "edge": e[i],
            "end": de["end"].to_numpy()[i],
            "node": de["node"].to_numpy()[i],
            "target": t,
            "gap": p["gap"].to_numpy().round(2),
            "s": s,
            "name_match": match,
            "ahead_deg": ahead.round(1),
            "x": shapely.get_x(pts[i]),
            "y": shapely.get_y(pts[i]),
            "px": shapely.get_x(q),
            "py": shapely.get_y(q),
        }
    )


def kinks(geoms: np.ndarray, u: np.ndarray, v: np.ndarray, min_degree: int = 3) -> pd.DataFrame:
    """Vertices with a heading change over KINK_DEG within KINK_NEAR_M of a junction node (a node with
    at least `min_degree` edge ends)."""
    du, dv = end_degrees(u, v)
    xy, gi = shapely.get_coordinates(geoms, return_index=True)
    first = np.r_[True, gi[1:] != gi[:-1]]
    last = np.r_[gi[1:] != gi[:-1], True]
    mid = np.flatnonzero(~first & ~last)
    if not len(mid):
        return pd.DataFrame(columns=["edge", "vertex", "turn_deg", "near_m", "x", "y"])
    h_in = np.arctan2(*(xy[mid] - xy[mid - 1])[:, ::-1].T)
    h_out = np.arctan2(*(xy[mid + 1] - xy[mid])[:, ::-1].T)
    turn = _angle_deg(h_in, h_out, np.ones(len(mid), bool))
    start = np.flatnonzero(first)
    stop = np.flatnonzero(last)
    g = gi[mid]
    d0 = np.hypot(*(xy[mid] - xy[start[g]]).T)
    d1 = np.hypot(*(xy[mid] - xy[stop[g]]).T)
    near = np.minimum(np.where(du[g] >= min_degree, d0, np.inf), np.where(dv[g] >= min_degree, d1, np.inf))
    sel = (turn > KINK_DEG) & (near <= KINK_NEAR_M)
    return pd.DataFrame(
        {
            "edge": g[sel],
            "vertex": (mid - start[g])[sel],
            "turn_deg": turn[sel].round(1),
            "near_m": near[sel].round(1),
            "x": xy[mid[sel], 0],
            "y": xy[mid[sel], 1],
        }
    )
