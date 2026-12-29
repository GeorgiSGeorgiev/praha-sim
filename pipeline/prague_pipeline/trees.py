"""Trees for rendering (07_landuse layer `trees`): IPR tree points (CC BY 4.0), OSM (ODbL) or estimated.

Sources, in order:
1. IPR Praha "Sdílená data o zeleni – vegetační prvky – body", elements coded as a single tree
   (kod_vp = 71): real positions in parks and streets, maintained by the districts, TSK and the city
   (data base © IPR Praha, CC BY 4.0). No heights: estimated by leaf type. Forests are not covered.
2. OSM `natural=tree` nodes not within MERGE_M of an IPR tree. Tag heights are used where present.
3. OSM `natural=tree_row` lines, sampled every ROW_SPACING m, where IPR has no tree nearby.
4. A deterministic jittered grid inside wooded land use (IPR ground classes forest/trees, which are
   not tree surveys), marked `estimate`.

Heights are estimated per leaf type with a seeded ±20 % variation. All estimates are flagged.
"""

from __future__ import annotations

import zlib

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

ROW_SPACING = 8.0
WOOD_SPACING = 13.0
WOOD_CLASSES = {16, 17}  # forest, trees
DEFAULT_H = {"broadleaved": 12.0, "needleleaved": 15.0, None: 11.0}
KIND = {"broadleaved": 0, "needleleaved": 1}
SOURCES = ("ipr", "osm_node", "osm_row", "wood_fill", "park_fill")
PARK_CLASS = 15
# Parks the city tree inventory does not cover (district-managed parks such as Mahlerovy sady by the
# TV tower) would read as bare lawn. Estimate: where less than PARK_COVER_MIN of a park lies within
# PARK_COVER_M of a mapped tree (street rows along its edge do not count as cover for its middle),
# the uncovered part is filled on a PARK_SPACING grid, keeping PARK_KEEP of the points.
PARK_MIN_HA = 0.3
CEMETERY_MIN_HA = 2.0  # Prague's large cemeteries stand under old trees (Olšany); churchyards often do not
PARK_COVER_M = 12.0
PARK_COVER_MIN = 0.35
PARK_EDGE_M = 15.0  # the interior on which cover is measured starts this far in from the edge
PARK_SPACING = 15.0
PARK_KEEP = 0.65
STREET_TREE_FACTOR = 0.7  # estimate: street trees are pruned and younger than park trees
MERGE_M = 3.0  # an OSM tree this close to an IPR tree is the same tree
IPR_LEAF = {1: "needleleaved", 2: "broadleaved", 3: "broadleaved", 4: "broadleaved"}
IPR_FRUIT = 3  # kod_drevin 3: fruit trees (blossom in spring in the renderer)
# crown radius as a share of tree height; keep in sync with web/src/render/worker/trees.ts
CROWN_R = {0: 0.25, 1: 0.19}  # broadleaf, conifer
MIN_CLEAR_H = 3.5  # m: a tree squeezed below this next to a wall is dropped


def _num(v) -> float:
    try:
        return float(str(v).replace("m", "").replace(",", ".").strip())
    except (TypeError, ValueError):
        return float("nan")


def _jitter(keys: np.ndarray) -> np.ndarray:
    """Deterministic factor in [0.8, 1.2] from string keys."""
    return np.array([0.8 + 0.4 * ((zlib.crc32(k.encode()) % 1000) / 999) for k in keys])


def from_osm(points: pd.DataFrame, lines: pd.DataFrame) -> pd.DataFrame:
    """points/lines: OSM rows (EPSG:5514) already filtered to natural=tree / natural=tree_row."""
    rows = []
    if len(points):
        h = points["height"].map(_num).to_numpy() if "height" in points else np.full(len(points), np.nan)
        leaf = points["leaf_type"].where(points["leaf_type"].isin(KIND)) if "leaf_type" in points else None
        leaf = leaf.to_numpy(dtype=object) if leaf is not None else np.full(len(points), None)
        est = ~np.isfinite(h) | (h <= 1) | (h > 45)
        base = np.array([DEFAULT_H.get(x, DEFAULT_H[None]) for x in leaf])
        keys = points["osm_id"].astype(str).to_numpy()
        rows.append(
            pd.DataFrame(
                {
                    "x": shapely.get_x(points.geometry.to_numpy()),
                    "y": shapely.get_y(points.geometry.to_numpy()),
                    "height_m": np.where(est, base * _jitter(keys), h),
                    "leaf": leaf,
                    "estimate": est,
                    "source": "osm_node",
                    "osm_id": keys,
                }
            )
        )
    for oid, g in zip(lines.get("osm_id", []), lines.geometry, strict=False):
        if g is None or g.is_empty:
            continue
        n = max(int(g.length // ROW_SPACING), 1)
        pts = shapely.line_interpolate_point(g, np.linspace(0, g.length, n + 1))
        keys = np.array([f"{oid}:{i}" for i in range(len(pts))])
        rows.append(
            pd.DataFrame(
                {
                    "x": shapely.get_x(pts),
                    "y": shapely.get_y(pts),
                    "height_m": DEFAULT_H[None] * _jitter(keys),
                    "leaf": None,
                    "estimate": True,
                    "source": "osm_row",
                    "osm_id": str(oid),
                }
            )
        )
    return pd.concat(rows, ignore_index=True) if rows else pd.DataFrame()


def from_ipr(points: gpd.GeoDataFrame) -> pd.DataFrame:
    """IPR tree points (EPSG:5514, columns objectid, kod_drevin): real positions, estimated heights."""
    if not len(points):
        return pd.DataFrame()
    code = pd.to_numeric(points.get("kod_drevin"), errors="coerce") if "kod_drevin" in points else None
    leaf = code.map(IPR_LEAF).to_numpy(dtype=object) if code is not None else np.full(len(points), None)
    keys = ("ipr" + points["objectid"].astype(str)).to_numpy()
    base = np.array([DEFAULT_H.get(x, DEFAULT_H[None]) for x in leaf])
    # trees with a street-row id (id_strom) stand in streets, pruned smaller than park trees (estimate)
    if "id_strom" in points:
        sid = points["id_strom"]
        street = (sid.notna() & (sid.astype(str).str.len() > 0)).to_numpy()
        base = np.where(street, base * STREET_TREE_FACTOR, base)
    return pd.DataFrame(
        {
            "x": shapely.get_x(points.geometry.to_numpy()),
            "y": shapely.get_y(points.geometry.to_numpy()),
            "height_m": base * _jitter(keys),
            "leaf": leaf,
            "fruit": (code == IPR_FRUIT).to_numpy() if code is not None else False,
            "estimate": True,  # the position is surveyed, the height is not
            "source": "ipr",
            "osm_id": None,
        }
    )


def merge_ipr(ipr: pd.DataFrame, osm_trees: pd.DataFrame) -> pd.DataFrame:
    """IPR trees plus the OSM trees (nodes, row samples) that are not within MERGE_M of one."""
    if not len(ipr):
        return osm_trees
    if not len(osm_trees):
        return ipr
    tree = shapely.STRtree(shapely.points(ipr["x"].to_numpy(), ipr["y"].to_numpy()))
    q = shapely.points(osm_trees["x"].to_numpy(), osm_trees["y"].to_numpy())
    near = tree.query(q, predicate="dwithin", distance=MERGE_M)
    keep = np.ones(len(osm_trees), dtype=bool)
    keep[np.unique(near[0])] = False
    return pd.concat([ipr, osm_trees[keep]], ignore_index=True)


def park_fill(parks: np.ndarray, taken: np.ndarray) -> pd.DataFrame:
    """Estimated trees for the uncovered part of parks the inventory barely covers (PARK_COVER_MIN)."""
    pts = shapely.points(taken) if len(taken) else np.empty(0, dtype=object)
    tree = shapely.STRtree(pts) if len(pts) else None
    bare = []
    for poly in parks:
        if poly.area < PARK_MIN_HA * 10000.0:
            continue
        # cover is measured on the park's interior: edge rows along the streets do not shade its middle
        core = poly.buffer(-PARK_EDGE_M)
        if core.is_empty or core.area < 0.15 * poly.area:
            continue
        inside = tree.query(poly, predicate="dwithin", distance=PARK_COVER_M) if tree is not None else []
        covered = (
            shapely.intersection(shapely.union_all(shapely.buffer(pts[inside], PARK_COVER_M, 8)), core).area
            if len(inside)
            else 0.0
        )
        if covered < PARK_COVER_MIN * core.area:
            gaps = shapely.union_all(shapely.buffer(pts[inside], 8.0, 8)) if len(inside) else None
            bare.append(poly.difference(gaps) if gaps is not None else poly)
    if not bare:
        return pd.DataFrame()
    df = wood_fill(np.array(bare, dtype=object), taken, PARK_SPACING, "park")
    if not len(df):
        return df
    keys = np.array([f"pk:{x:.0f}:{y:.0f}" for x, y in zip(df["x"], df["y"], strict=True)])
    keep = (_jitter(keys) - 0.8) / 0.4 < PARK_KEEP
    df = df[keep].copy()
    df["source"] = "park_fill"
    df["height_m"] = 8.0 + 20.0 * (_jitter(np.char.add(keys[keep], "h")) - 0.8)  # 8-16 m, estimate
    return df.reset_index(drop=True)


def wood_fill(
    woods: np.ndarray, taken: np.ndarray, spacing: float = WOOD_SPACING, tag: str = "wood"
) -> pd.DataFrame:
    """Jittered grid points inside wooded polygons, skipping points within 6 m of mapped trees."""
    out = []
    tree = shapely.STRtree(shapely.points(taken)) if len(taken) else None
    for i, poly in enumerate(woods):
        minx, miny, maxx, maxy = poly.bounds
        gx, gy = np.meshgrid(np.arange(minx, maxx, spacing), np.arange(miny, maxy, spacing))
        gx, gy = gx.ravel(), gy.ravel()
        if not len(gx):
            continue
        keys = np.array([f"{tag}{i}:{a:.0f}:{b:.0f}" for a, b in zip(gx, gy, strict=True)])
        jx = (_jitter(keys) - 1.0) * spacing * 1.2
        jy = (_jitter(np.char.add(keys, "y")) - 1.0) * spacing * 1.2
        x, y = gx + jx, gy + jy
        inside = shapely.contains_xy(poly, x, y)
        x, y, keys = x[inside], y[inside], keys[inside]
        if tree is not None and len(x):
            near = tree.query(shapely.points(x, y), predicate="dwithin", distance=6.0)
            keep = np.ones(len(x), dtype=bool)
            keep[np.unique(near[0])] = False
            x, y, keys = x[keep], y[keep], keys[keep]
        out.append(
            pd.DataFrame(
                {
                    "x": x,
                    "y": y,
                    "height_m": 14.0 * _jitter(keys),
                    "leaf": None,
                    "estimate": True,
                    "source": "wood_fill",
                    "osm_id": None,
                }
            )
        )
    return pd.concat(out, ignore_index=True) if out else pd.DataFrame()


def to_frame(df: pd.DataFrame) -> gpd.GeoDataFrame:
    df = df.round({"height_m": 1}).sort_values(["source", "x", "y"], kind="stable").reset_index(drop=True)
    df["kind"] = df["leaf"].map(KIND).fillna(0).astype(int)
    df["fruit"] = df["fruit"].fillna(False).astype(bool) if "fruit" in df else False
    geom = shapely.points(df["x"].to_numpy(), df["y"].to_numpy())
    return gpd.GeoDataFrame(
        df[["height_m", "kind", "fruit", "estimate", "source", "osm_id"]], geometry=geom, crs="EPSG:5514"
    )


def clear_buildings(df: pd.DataFrame, footprints: np.ndarray) -> tuple[pd.DataFrame, dict]:
    """Keep crowns out of buildings: trees inside a footprint are dropped, trees whose crown would
    reach a wall are made smaller (real trees there are pruned or lean away), and the ones that would
    end up below MIN_CLEAR_H are dropped. `df` needs x, y, height_m, leaf; footprints in EPSG:5514."""
    if not len(df) or not len(footprints):
        return df, {"inside": 0, "shrunk": 0, "squeezed_out": 0}
    pts = shapely.points(df["x"].to_numpy(), df["y"].to_numpy())
    tree = shapely.STRtree(footprints)
    idx, dist = tree.query_nearest(pts, return_distance=True, all_matches=False)
    d = np.full(len(df), np.inf)
    d[idx[0]] = dist
    kind = df["leaf"].map(KIND).fillna(0).astype(int).to_numpy()
    k = np.where(kind == 1, CROWN_R[1], CROWN_R[0])
    h = df["height_m"].to_numpy(dtype=float)
    fit = np.minimum(h, d / k)
    inside = d <= 0.0
    squeezed = ~inside & (fit < MIN_CLEAR_H)
    shrunk = ~inside & ~squeezed & (fit < h - 1e-6)
    out = df.assign(height_m=fit)[~inside & ~squeezed].reset_index(drop=True)
    return out, {
        "inside": int(inside.sum()),
        "shrunk": int(shrunk.sum()),
        "squeezed_out": int(squeezed.sum()),
    }
