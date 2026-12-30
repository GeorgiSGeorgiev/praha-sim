"""Trees for rendering (07_landuse layer `trees`).

Where a tree stands comes from, in this order:
1. IPR Praha "Sdílená data o zeleni – vegetační prvky – body", elements coded as a single tree (kod_vp = 71):
   real positions in parks and streets, kept by the districts, TSK and the city (data base © IPR Praha, CC
   BY 4.0), with conifer, broadleaf or fruit tree but no species.
2. OSM `natural=tree` nodes that are not an IPR tree already (MERGE_M, PAIR_M), with their species where tagged,
   and `natural=tree_row` lines sampled every ROW_SPACING m (ODbL).
3. The surface model of ČÚZK (canopy.py): every other crown of the city, in woods, parks and private
gardens.

Heights and crown widths of all of them are measured in the surface model. A surveyed tree without a crown
there is a young one (planted since, or too small to be seen from the air): its size is an estimate. The
species is a survey's or guessed from the place (tree_kinds.py), and flagged so.
"""

from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from . import canopy, tree_kinds
from .context import Context
from .fetch import surface
from .fetch.common import ensure
from .pack.raster import fill

ROW_SPACING = 8.0
KIND = {"broadleaved": 0, "needleleaved": 1}
MERGE_M = 3.0  # an OSM tree this close to an IPR tree is the same tree
# ... and so is one up to here where each is the other's nearest: two surveys of one tree (a tall conifer
# by the Slunečnice pond stood twice, 4 m apart, 2026-12-30)
PAIR_M = 5.0
IPR_LEAF = {1: "needleleaved", 2: "broadleaved", 3: "broadleaved", 4: "broadleaved"}
IPR_FRUIT = 3  # kod_drevin 3: fruit trees
YOUNG_M = 4.0  # height of a surveyed tree the surface model shows nothing of (estimate)
HOUSE_M = 1.0  # the surface model smears a house's edge this far
SHORE_M = 3.0  # crowns hang this far over the water
VEHICLE_M = 5.5  # what is lower than this on a street or a track is a vehicle, not a tree
TRUNK_WALL_M = 0.6
WATER_M = 14.0  # trees of the bank
PLACE = {
    16: "wood",
    17: "wood",
    15: "park",
    18: "park",
    21: "park",
    22: "park",
    25: "water",
    29: "wood",
    26: "wood",
    19: "garden",
    20: "garden",
    24: "garden",
    1: "garden",
    9: "wood",
}
VEHICLE_CLASSES = (9, 10, 13)
# station ground: the roofs over platforms and stops stand in no layer of buildings (main station, 5.5 - 6 m)
ROOF_CLASSES, ROOF_M = (8, 9), 7.5


def _num(v) -> float:
    try:
        return float(str(v).replace("m", "").replace(",", ".").strip())
    except (TypeError, ValueError):
        return float("nan")


def from_osm(points: pd.DataFrame, lines: pd.DataFrame) -> pd.DataFrame:
    """points/lines: OSM rows (EPSG:5514) already filtered to natural=tree / natural=tree_row."""
    rows = []

    def col(name: str) -> np.ndarray:
        return points[name].to_numpy(dtype=object) if name in points else np.full(len(points), None)

    def cs(name: str) -> np.ndarray:  # the Czech name, where a mapper gave only that
        got = pd.Series(col("other_tags"), dtype=object).astype(str).str.extract(f'"{name}:cs"=>"([^"]+)"')[0]
        return got.where(got.notna(), None).to_numpy(dtype=object)

    if len(points):
        leaf = col("leaf_type")
        rows.append(
            pd.DataFrame(
                {
                    "x": shapely.get_x(points.geometry.to_numpy()),
                    "y": shapely.get_y(points.geometry.to_numpy()),
                    "leaf": np.where(np.isin(leaf.astype(str), list(KIND)), leaf, None),
                    "known": [
                        tree_kinds.of_name(*n)
                        for n in zip(
                            col("taxon"),
                            col("species"),
                            col("genus"),
                            cs("species"),
                            cs("genus"),
                            strict=True,
                        )
                    ],
                    "tagged_m": [_num(v) for v in col("height")],
                    "source": "osm_node",
                    "osm_id": points["osm_id"].astype(str).to_numpy(),
                }
            )
        )
    for oid, g in zip(lines.get("osm_id", []), lines.geometry, strict=False):
        if g is None or g.is_empty:
            continue
        n = max(int(g.length // ROW_SPACING), 1)
        pts = shapely.line_interpolate_point(g, np.linspace(0, g.length, n + 1))
        rows.append(
            pd.DataFrame(
                {
                    "x": shapely.get_x(pts),
                    "y": shapely.get_y(pts),
                    "leaf": None,
                    "known": None,
                    "tagged_m": np.nan,
                    "source": "osm_row",
                    "osm_id": str(oid),
                }
            )
        )
    return pd.concat(rows, ignore_index=True) if rows else pd.DataFrame()


def from_ipr(points: gpd.GeoDataFrame) -> pd.DataFrame:
    """IPR tree points (EPSG:5514, columns objectid, kod_drevin, id_strom): real positions."""
    if not len(points):
        return pd.DataFrame()
    n = len(points)
    code = (
        pd.to_numeric(points["kod_drevin"], errors="coerce")
        if "kod_drevin" in points
        else pd.Series([np.nan] * n)
    )
    street = np.zeros(n, bool)
    if "id_strom" in points:  # (trees with a street-row id stand in streets)
        sid = points["id_strom"]
        street = (sid.notna() & (sid.astype(str).str.len() > 0)).to_numpy()
    return pd.DataFrame(
        {
            "x": shapely.get_x(points.geometry.to_numpy()),
            "y": shapely.get_y(points.geometry.to_numpy()),
            "leaf": code.map(IPR_LEAF).to_numpy(dtype=object),
            "known": np.where(code.to_numpy() == IPR_FRUIT, tree_kinds.ID["fruit"], None),
            "street": street,
            "tagged_m": np.nan,
            "source": "ipr",
            "osm_id": None,
        }
    )


def merge_ipr(ipr: pd.DataFrame, osm_trees: pd.DataFrame) -> pd.DataFrame:
    """IPR trees plus the OSM trees (nodes, row samples) that are not one of them. The species and the kind of
    leaf that OSM knows go to the IPR tree at its place."""
    if not len(ipr):
        return osm_trees
    if not len(osm_trees):
        return ipr
    tree = shapely.STRtree(shapely.points(ipr["x"].to_numpy(), ipr["y"].to_numpy()))
    q = shapely.points(osm_trees["x"].to_numpy(), osm_trees["y"].to_numpy())
    near, dist = tree.query_nearest(q, max_distance=PAIR_M, all_matches=False, return_distance=True)
    first = np.full(len(ipr), np.inf)
    np.minimum.at(first, near[1], dist)
    node = osm_trees["source"].to_numpy(dtype=object)[near[0]] == "osm_node"
    near = near[:, (dist <= MERGE_M) | (node & (dist <= first[near[1]]))]
    keep = np.ones(len(osm_trees), dtype=bool)
    keep[near[0]] = False
    known = ipr["known"].to_numpy(dtype=object).copy()
    leaf = ipr["leaf"].to_numpy(dtype=object).copy()
    theirs = osm_trees["known"].to_numpy(dtype=object)
    leaves = osm_trees["leaf"].to_numpy(dtype=object)
    for i, j in zip(near[0], near[1], strict=True):
        if leaves[i] in KIND:
            leaf[j] = leaves[i]
        if theirs[i] is not None and theirs[i] == theirs[i]:
            known[j] = theirs[i]
    return pd.concat([ipr.assign(known=known, leaf=leaf), osm_trees[keep]], ignore_index=True)


def _mask(
    shapes: np.ndarray, tree: shapely.STRtree, west: int, south: int, size: int, pad: int
) -> np.ndarray:
    """Cells of a chunk (with its rim) whose middle lies in one of the shapes."""
    n = size + 2 * pad
    m = np.zeros((n, n), np.uint8)
    box = shapely.box(west - pad, south - pad, west + size + pad, south + size + pad)
    for i in tree.query(box, predicate="intersects"):
        # (rows run from the north: y turned round)
        g = shapely.transform(shapes[i], lambda c: np.column_stack([c[:, 0], -c[:, 1]]))
        fill(m, g, 1, west - pad, -(south + size + pad), 1.0)
    return m.astype(bool)


def heights(ctx: Context, area) -> dict[tuple[int, int], np.ndarray]:
    """Chunks of the surface model (steps of 0.25 m, bytes) by their south-west corner."""
    out = {}
    for w, s in surface.chunks(area):
        with np.load(ensure(ctx, "surface", surface.remote(w, s), transport=surface.transport)) as z:
            out[w, s] = z["above"]
    return out


def padded(chunks: dict, west: int, south: int, pad: int) -> np.ndarray:
    """A chunk with a rim of its neighbours, metres."""
    size = surface.CHUNK_M
    out = np.zeros((size + 2 * pad,) * 2, np.uint8)
    for dw in (-1, 0, 1):
        for ds in (-1, 0, 1):
            c = chunks.get((west + dw * size, south + ds * size))
            if c is None:
                continue
            # rows from the north: the northern neighbour is the upper rim
            rs = {
                1: (slice(0, pad), slice(size - pad, size)),
                0: (slice(pad, pad + size), slice(0, size)),
                -1: (slice(pad + size, None), slice(0, pad)),
            }[ds]
            cs = {
                -1: (slice(0, pad), slice(size - pad, size)),
                0: (slice(pad, pad + size), slice(0, size)),
                1: (slice(pad + size, None), slice(0, pad)),
            }[dw]
            out[rs[0], cs[0]] = c[rs[1], cs[1]]
    return out.astype(np.float32) * surface.STEP_M


def measure(ctx: Context, area, mapped: pd.DataFrame, solid: np.ndarray, water: np.ndarray) -> tuple:
    """All trees of the area with height_m and crown_m: the surveyed ones and those found in the surface
    model. `solid`: houses and decks. Returns (frame, counts)."""
    chunks = heights(ctx, area)
    keep_out = np.concatenate([shapely.buffer(solid, HOUSE_M, 2), shapely.buffer(water, -SHORE_M, 2)])
    keep_out = keep_out[~shapely.is_empty(keep_out)]
    index = shapely.STRtree(keep_out)
    known = mapped[["x", "y"]].to_numpy(dtype=float) if len(mapped) else np.empty((0, 2))
    size, pad = surface.CHUNK_M, canopy.PAD
    high = np.full(len(mapped), np.nan)
    wide = np.full(len(mapped), np.nan)
    found, flat = [], 0
    for w, s in chunks:
        h = padded(chunks, w, s, pad)
        h[_mask(keep_out, index, w, s, size, pad)] = 0.0
        near = np.flatnonzero(
            (known[:, 0] > w - pad)
            & (known[:, 0] < w + size + pad)
            & (known[:, 1] > s - pad)
            & (known[:, 1] < s + size + pad)
        )
        c = canopy.crowns(h, w - pad, s + size + pad, known[near])
        inside = (c.x >= w) & (c.x < w + size) & (c.y >= s) & (c.y < s + size)
        own = inside & (c.seed >= 0)
        high[near[c.seed[own]]] = c.height[own]
        wide[near[c.seed[own]]] = c.width[own]
        new = inside & (c.seed < 0)
        found.append(np.column_stack([c.x, c.y, c.height, c.width])[new])
        flat += c.flat
    f = np.concatenate(found) if found else np.empty((0, 4))
    f = f[shapely.contains_xy(area, f[:, 0], f[:, 1])]
    seen = np.isfinite(high)
    rows = mapped["source"].to_numpy() == "osm_row"
    young = ~seen & ~rows
    got = mapped.assign(
        height_m=np.where(seen, high, np.where(mapped["tagged_m"] > 1, mapped["tagged_m"], YOUNG_M)),
        crown_m=np.where(seen, wide, 1.8),
        estimate=young,
    )[seen | young]
    new = pd.DataFrame(
        {
            "x": f[:, 0],
            "y": f[:, 1],
            "height_m": f[:, 2],
            "crown_m": f[:, 3],
            "leaf": None,
            "known": None,
            "source": "surface",
            "osm_id": None,
            "estimate": False,
        }
    )
    out = pd.concat([got, new], ignore_index=True)
    return out, {
        "surveyed_seen": int(seen.sum()),
        "surveyed_not_seen": int(young.sum()),
        "row_samples_dropped": int((~seen & rows).sum()),
        "found_in_surface": len(new),
        "flat_things_left_out": flat,
    }


def place_of(df: pd.DataFrame, ground: gpd.GeoDataFrame, water: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(place name, land-use class) of each tree. `ground`: polygons with class_id."""
    pts = shapely.points(df["x"].to_numpy(), df["y"].to_numpy())
    cls = np.zeros(len(df), int)
    hit = shapely.STRtree(ground.geometry.to_numpy()).query(pts, predicate="within")
    cls[hit[0]] = ground["class_id"].to_numpy()[hit[1]]
    place = np.array([PLACE.get(c, "street") for c in range(64)], dtype=object)[cls]
    if "street" in df:
        place[df["street"].fillna(False).astype(bool).to_numpy()] = "street"
    if len(water):
        wet = np.unique(shapely.STRtree(water).query(pts, predicate="dwithin", distance=WATER_M)[0])
        wet = wet[place[wet] != "street"]
        place[wet] = "water"
    return place.astype(str), cls


def name_kinds(df: pd.DataFrame, place: np.ndarray, own_mix=()) -> pd.DataFrame:
    known = pd.to_numeric(df["known"], errors="coerce").to_numpy(dtype=float)
    kind = tree_kinds.guess(
        df["x"].to_numpy(),
        df["y"].to_numpy(),
        df["height_m"].to_numpy(dtype=float),
        df["crown_m"].to_numpy(dtype=float),
        place,
        df["leaf"].to_numpy(dtype=object),
        own_mix,
    )
    sure = np.isfinite(known)
    kind[sure] = known[sure].astype(int)
    return df.assign(kind=kind, kind_known=sure)


def clear_buildings(df: pd.DataFrame, footprints: np.ndarray) -> tuple[pd.DataFrame, dict]:
    """Keep trees out of buildings: a trunk in or at a wall is dropped, a crown that would reach through one
    is cut narrower (real trees there are pruned or lean away). `df` needs x, y, crown_m; EPSG:5514."""
    if not len(df) or not len(footprints):
        return df, {"at_wall": 0, "narrowed": 0}
    pts = shapely.points(df["x"].to_numpy(), df["y"].to_numpy())
    idx, dist = shapely.STRtree(footprints).query_nearest(pts, return_distance=True, all_matches=False)
    d = np.full(len(df), np.inf)
    d[idx[0]] = dist
    crown = df["crown_m"].to_numpy(dtype=float)
    fit = np.minimum(crown, np.maximum(2.0 * d, 1.5))
    gone = d < TRUNK_WALL_M
    out = df.assign(crown_m=fit)[~gone].reset_index(drop=True)
    return out, {"at_wall": int(gone.sum()), "narrowed": int((~gone & (fit < crown - 0.01)).sum())}


def to_frame(df: pd.DataFrame) -> gpd.GeoDataFrame:
    df = df.round({"height_m": 1, "crown_m": 1}).sort_values(["source", "x", "y"], kind="stable")
    geom = shapely.points(df["x"].to_numpy(), df["y"].to_numpy())
    cols = ["height_m", "crown_m", "kind", "kind_known", "estimate", "source", "osm_id"]
    return gpd.GeoDataFrame(df[cols].reset_index(drop=True), geometry=geom, crs="EPSG:5514")
