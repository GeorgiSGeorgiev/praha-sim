"""Joins onto the IPR 3D buildings: RÚIAN SO (attributes, new buildings), IPR floors, OSM tags, IDs."""

from __future__ import annotations

import zlib

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from ..geom import overlap_table

SO_MATCH_SHARE = 0.2  # an SO joins the IPR building holding >= 20 % of its polygon, else it is new
SO_NEAREST_M = 15.0  # SO without polygon: nearest building within this distance
OSM_MATCH_SHARE = 0.5  # OSM polygon joins the building covering >= 50 % of it
STOREY_M = 3.2  # estimate for buildings without IPR 3D geometry
PITCH_M = 3.5  # ridge allowance for estimated pitched roofs
HIGH_BIT = 1 << 31


def _best(left: np.ndarray, right: np.ndarray, area: np.ndarray, n_left: int):
    """For each left index the right index with the largest overlap (-1 if none) and that area."""
    best = np.full(n_left, -1, dtype=np.int64)
    best_a = np.zeros(n_left)
    order = np.lexsort((right, -area, left))  # by left, then area desc, then right asc
    first = np.r_[True, left[order][1:] != left[order][:-1]]
    pick = order[first]
    best[left[pick]] = right[pick]
    best_a[left[pick]] = area[pick]
    return best, best_a


def match_so(so: gpd.GeoDataFrame, bld: gpd.GeoDataFrame) -> pd.DataFrame:
    """SO -> building row index (-1 = no IPR building). Returns so index, b index, overlap share."""
    n = len(so)
    fp = bld.geometry.to_numpy()
    poly = so.geometry.to_numpy()
    li, rj, area = overlap_table(poly, fp)
    best, best_a = _best(li, rj, area, n)
    so_area = shapely.area(poly)
    share = np.divide(best_a, so_area, out=np.zeros(n), where=so_area > 0)
    target = np.where(share >= SO_MATCH_SHARE, best, -1)
    # SO without polygon: building containing the definition point, else the nearest one nearby
    nopoly = np.flatnonzero(~so["has_polygon"].to_numpy())
    if len(nopoly):
        pts = np.asarray(so["point"].to_numpy()[nopoly], dtype=object)
        tree = shapely.STRtree(fp)
        pi, bj = tree.query_nearest(pts, max_distance=SO_NEAREST_M, all_matches=False)
        target[nopoly[pi]] = bj
    return pd.DataFrame({"so": np.arange(n), "b": target, "share": share.round(4)})


def aggregate_so(so: gpd.GeoDataFrame, m: pd.DataFrame, n_b: int) -> pd.DataFrame:
    """Per building: summed flats/areas, max floors and categorical fields from the primary SO."""
    s = so.reset_index(drop=True).copy()
    s["b"], s["share"] = m["b"].to_numpy(), m["share"].to_numpy()
    s = s[s["b"] >= 0]
    s["so_area"] = s.geometry.area
    s = s.sort_values(["b", "share", "so_area", "kod"], ascending=[True, False, False, True])
    g = s.groupby("b")
    prim = g.head(1).set_index("b")
    out = pd.DataFrame(index=pd.RangeIndex(n_b))
    out["so_count"] = g.size().reindex(out.index).fillna(0).astype(int)
    out["so_kods"] = g["kod"].agg(lambda k: ";".join(str(v) for v in sorted(k))).reindex(out.index)
    out["primary_so"] = prim["kod"].reindex(out.index).astype("Int64")
    out["flats"] = g["pocetbytu"].sum(min_count=1).reindex(out.index).fillna(0).astype(int)
    out["floor_area"] = g["podlahovaplocha"].sum(min_count=1).reindex(out.index)
    out["built_area"] = g["zastavenaplocha"].sum(min_count=1).reindex(out.index)
    out["floors_ruian"] = g["pocetpodlazi"].max().reindex(out.index).astype("Int64")
    years = pd.to_numeric(prim["dokonceni"].astype(str).str[:4], errors="coerce")
    out["completion_year"] = years.reindex(out.index).astype("Int64")
    for src, dst in (
        ("druhkonstrukcekod", "construction_code"),
        ("zpusobvyuzitikod", "use_code"),
        ("zpusobvytapenikod", "heating_code"),
        ("vybavenivytahemkod", "elevator_code"),
        ("typstavebnihoobjektukod", "so_type_code"),
    ):
        out[dst] = pd.to_numeric(prim[src], errors="coerce").reindex(out.index).astype("Int64")
    momc = pd.to_numeric(prim["momckod"], errors="coerce").reindex(out.index)
    out["momc_ruian"] = momc.map(lambda v: f"{int(v):06d}" if pd.notna(v) else None)
    return out


def best_overlap(bld: gpd.GeoDataFrame, other: gpd.GeoDataFrame, min_share_of_other: float = 0.0):
    """For each building the `other` row with the largest overlap (-1 if none / below the share)."""
    li, rj, area = overlap_table(bld.geometry.to_numpy(), other.geometry.to_numpy())
    if min_share_of_other > 0:
        keep = area >= min_share_of_other * shapely.area(other.geometry.to_numpy()[rj])
        li, rj, area = li[keep], rj[keep], area[keep]
    best, _ = _best(li, rj, area, len(bld))
    return best


def osm_match(bld: gpd.GeoDataFrame, osm: gpd.GeoDataFrame, so_to_b: dict[int, int]) -> np.ndarray:
    """Per building the OSM row: by ref:ruian:building first, else the largest overlap >= 50 %."""
    best = np.full(len(bld), -1, dtype=np.int64)
    if "ref_ruian_building" in osm:
        ref = pd.to_numeric(osm["ref_ruian_building"], errors="coerce")
        area = osm.geometry.area.to_numpy()
        for j in np.argsort(-area, kind="stable"):  # larger OSM polygons win on conflicts
            if pd.notna(ref.iloc[j]) and (b := so_to_b.get(int(ref.iloc[j]), -1)) >= 0 and best[b] < 0:
                best[b] = j
    osm_geoms = osm.geometry.to_numpy()
    li, rj, area = overlap_table(osm_geoms, bld.geometry.to_numpy())
    keep = area >= OSM_MATCH_SHARE * shapely.area(osm_geoms[li])
    keep &= ~np.isin(li, best[best >= 0])  # an OSM polygon matched by reference is used only once
    by_overlap, _ = _best(rj[keep], li[keep], area[keep], len(bld))
    fill = (best < 0) & (by_overlap >= 0)
    best[fill] = by_overlap[fill]
    return best


def stable_ids(ipr_ids: pd.Series, so_kods: pd.Series) -> np.ndarray:
    """IPR ID_BUD as-is (< 2^31); buildings without IPR geometry: 2^31 | crc31('ruian:<kod>')."""
    out = np.zeros(len(ipr_ids), dtype=np.int64)
    used: set[int] = set()
    ipr = pd.to_numeric(ipr_ids, errors="coerce")
    for i in np.argsort(ipr.fillna(np.inf).to_numpy(), kind="stable"):
        v = ipr.iloc[i]
        if pd.notna(v) and 0 < v < HIGH_BIT and int(v) not in used:
            out[i] = int(v)
        else:
            key = f"ipr:{ipr_ids.iloc[i]}" if pd.notna(v) else f"ruian:{so_kods.iloc[i]}"
            h = zlib.crc32(key.encode()) & (HIGH_BIT - 1)
            while (HIGH_BIT | h) in used:
                h = (h + 1) & (HIGH_BIT - 1)
            out[i] = HIGH_BIT | h
        used.add(int(out[i]))
    return out


def spatial_keys(points: np.ndarray, zones: gpd.GeoDataFrame) -> np.ndarray:
    """Code of the zone polygon containing each point (None outside every zone)."""
    tree = shapely.STRtree(zones.geometry.to_numpy())
    pi, zj = tree.query(points, predicate="within")
    out = np.full(len(points), None, dtype=object)
    order = np.lexsort((zj, pi))
    first = np.r_[True, pi[order][1:] != pi[order][:-1]] if len(order) else np.array([], bool)
    out[pi[order][first]] = zones["kod"].to_numpy()[zj[order][first]]
    return out
