"""cycling.json: where bicycles ride and stand (docs/schemas.md, "Simulation globals"). From OSM (ODbL):
the walkways of peds.bin that carry a cycle path, the streets of network.bin with a cycle lane or track
beside the carriageway, and the mapped parking for bicycles, shared bicycles and motorcycles."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import shapely

from .. import osm
from ..boundaries import area_bbox, area_polygon
from ..context import Context
from ..crs import gdf_to_5514
from ..era.build import load_curated
from ..roads.attrs import _col
from .binfmt import decode_container
from .frame import krovak_to_scene, to_scene

CYCLE_OK = ("yes", "designated", "permissive")
WALK_KINDS = ("cycleway", "footway", "path", "pedestrian", "track", "living_street")
LANE = ("lane", "track", "opposite_lane", "opposite_track", "share_busway", "exclusive", "advisory", "yes")
MATCH_M = 0.6  # a walkway edge lies on the way it was made from
SAMPLES = 5  # points along an edge looked at
FWD, BWD = 1, 2  # lane bits: right of the edge's line as written, left of it
PARK_BIKE, PARK_SHARED, PARK_MOTO = 0, 1, 2
PARK_KIND = {
    "bicycle_parking": PARK_BIKE,
    "bicycle_rental": PARK_SHARED,
    "motorcycle_parking": PARK_MOTO,
}
DEFAULT_CAPACITY = {PARK_BIKE: 8, PARK_SHARED: 6, PARK_MOTO: 4}  # where OSM gives none (estimate)
MAX_CAPACITY = 40  # drawn per place at most
WALL_CLEAR_M = 0.5


def rideable(df: pd.DataFrame) -> np.ndarray:
    """Rows a bicycle may ride: a cycleway, or a path or footway with cycling allowed."""
    hw, bike = _col(df, "highway"), _col(df, "bicycle")
    yes = bike.isin(CYCLE_OK).fillna(False)
    no = bike.isin(["no", "dismount"]).fillna(False)
    own = hw.eq("cycleway").fillna(False)
    return ((own & ~no) | (hw.isin(WALK_KINDS).fillna(False) & yes)).to_numpy(dtype=bool)


def lane_sides(df: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    """(right, left) per road way: a cycle lane or track on that side of the way as digitised."""

    def has(name: str) -> np.ndarray:
        return _col(df, name).isin(LANE).fillna(False).to_numpy(dtype=bool)

    both = has("cycleway_both")
    plain = has("cycleway")
    one = _col(df, "oneway").isin(["yes", "true", "1"]).fillna(False).to_numpy(dtype=bool)
    # `cycleway=lane` on a one-way street is the lane on its right
    return both | plain | has("cycleway_right"), both | (plain & ~one) | has("cycleway_left")


def _on(
    points: np.ndarray, geoms: np.ndarray, tree: shapely.STRtree, dist: float
) -> tuple[np.ndarray, np.ndarray]:
    """(point index, line index) pairs within `dist`."""
    if not len(geoms):
        return np.empty(0, int), np.empty(0, int)
    q, i = tree.query(points, predicate="dwithin", distance=dist)
    return q, i


def on_ways(edges: np.ndarray, ways: np.ndarray, dist: float = MATCH_M) -> np.ndarray:
    """Per edge polyline: the way (index) most of its sample points lie on, else -1."""
    out = np.full(len(edges), -1)
    if not len(edges) or not len(ways):
        return out
    f = (np.arange(SAMPLES) + 0.5) / SAMPLES
    ln = shapely.length(edges)
    pts = shapely.line_interpolate_point(np.repeat(edges, SAMPLES), (ln[:, None] * f[None, :]).ravel())
    q, w = _on(pts, ways, shapely.STRtree(ways), dist)
    pair = np.unique(np.column_stack([q // SAMPLES, w, q % SAMPLES]), axis=0)
    key, n = np.unique(pair[:, :2], axis=0, return_counts=True)
    order = np.lexsort((key[:, 1], -n, key[:, 0]))
    key, n = key[order], n[order]
    first = np.r_[True, key[1:, 0] != key[:-1, 0]] if len(key) else np.empty(0, bool)
    ok = first & (n > SAMPLES // 2)
    out[key[ok, 0]] = key[ok, 1]
    return out


def same_way(edge, way) -> bool:
    """The edge runs along the way's direction (not against it)."""
    a, b = (shapely.line_interpolate_point(edge, d, normalized=True) for d in (0.4, 0.6))
    return shapely.line_locate_point(way, b) >= shapely.line_locate_point(way, a)


def polylines(blob: bytes) -> np.ndarray:
    """The edges of a network.bin or peds.bin blob as scene polylines."""
    _, sec = decode_container(blob)
    vert_start = next(a for a in sec[2][::-1] if len(a) == len(sec[2][0]) + 1).astype(np.int64)
    xz = np.asarray(sec[3][0]).reshape(-1, 2) / 100.0
    n = np.diff(vert_start)
    return shapely.linestrings(xz[: vert_start[-1]], indices=np.repeat(np.arange(len(n)), n))


def _capacity(v: pd.Series, kind: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    n = pd.to_numeric(v, errors="coerce").to_numpy(dtype=float)
    est = ~(n >= 1)
    d = np.array([DEFAULT_CAPACITY[int(k)] for k in kind], dtype=float)
    return np.minimum(np.where(est, d, n), MAX_CAPACITY).astype(int), est


def parking(ctx: Context, foot: np.ndarray | None, roads: np.ndarray) -> tuple[list, dict]:
    """Rows [x, z, heading, kind, capacity, estimate]: the stands run along the nearest street or wall."""
    where = "amenity IN ('bicycle_parking','bicycle_rental','motorcycle_parking')"
    path, bbox, area = osm.fetch(ctx), area_bbox(ctx, 50.0), area_polygon(ctx)
    rows, seen = [], {"indoor_dropped": 0, "in_building_dropped": 0}
    bt = shapely.STRtree(foot) if foot is not None and len(foot) else None
    rt = shapely.STRtree(roads) if len(roads) else None
    for layer in ("points", "multipolygons"):
        df = osm.read(path, layer, bbox, where=where)
        if not len(df):
            continue
        g = shapely.centroid(df.geometry.to_numpy())
        kind = df["amenity"].map(PARK_KIND).to_numpy()
        cap, est = _capacity(_col(df, "capacity"), kind)
        inside = (
            _col(df, "bicycle_parking").isin(["building", "shed", "lockers"]).fillna(False).to_numpy(bool)
        )
        x, z = krovak_to_scene(shapely.get_x(g), shapely.get_y(g))
        for i in range(len(df)):
            if not shapely.intersects(area, g[i]):
                continue
            if inside[i]:
                seen["indoor_dropped"] += 1
                continue
            p = shapely.Point(x[i], z[i])
            if bt is not None and len(bt.query(p, predicate="within")):
                seen["in_building_dropped"] += 1
                continue
            h = 0.0
            if rt is not None:
                j = int(rt.nearest(p))
                s = shapely.line_locate_point(roads[j], p)
                a, b = (
                    shapely.line_interpolate_point(roads[j], float(np.clip(s + d, 0, roads[j].length)))
                    for d in (-1.0, 1.0)
                )
                h = float(np.arctan2(b.y - a.y, b.x - a.x))
            rows.append(
                [
                    round(float(x[i]), 1),
                    round(float(z[i]), 1),
                    round(h, 2),
                    int(kind[i]),
                    int(cap[i]),
                    int(est[i]),
                ]
            )
    rows.sort()
    k = np.array([r[3] for r in rows], dtype=int)
    seen["places"] = {n: int((k == v).sum()) for n, v in PARK_KIND.items()}
    seen["spaces"] = {n: int(sum(r[4] for r in rows if r[3] == v)) for n, v in PARK_KIND.items()}
    seen["capacity_estimated"] = int(sum(r[5] for r in rows))
    return rows, seen


def shares(recs: list[dict]) -> dict:
    """The simulation's shares (two_wheelers.yaml `tw-sim-shares`, estimates), camelCase for the worker."""
    v = next((r["values"] for r in recs if r.get("id") == "tw-sim-shares"), {})
    parts = {k: k.split("_") for k in v}
    return {p[0] + "".join(w.capitalize() for w in p[1:]): v[k] for k, p in parts.items()}


def build(ctx: Context, net: bytes, peds: bytes, foot: np.ndarray | None) -> tuple[bytes, dict]:
    """cycling.json content and counters; `net` and `peds` are the blobs just built."""
    df = osm.read(osm.fetch(ctx), "lines", area_bbox(ctx, 200.0), where="highway IS NOT NULL", to_5514=False)
    df = gdf_to_5514(df)
    geoms = to_scene(df.geometry.to_numpy())
    walk, road = polylines(peds), polylines(net)
    ride = rideable(df)
    paths = np.flatnonzero(on_ways(walk, geoms[ride]) >= 0)
    right, left = lane_sides(df)
    lane = right | left
    lw, r, lf = geoms[lane], right[lane], left[lane]
    lanes = []
    for e, w in enumerate(on_ways(road, lw)):
        if w < 0:
            continue
        a, b = (r[w], lf[w]) if same_way(road[e], lw[w]) else (lf[w], r[w])
        lanes.append([e, (FWD if a else 0) | (BWD if b else 0)])
    rows, seen = parking(ctx, foot, road)
    doc = {
        "version": 1,
        "paths": paths.tolist(),
        "lanes": lanes,
        "parking": rows,
        "shares": shares(load_curated("two_wheelers")),
    }
    ln = shapely.length(walk)
    counts = {
        "path_edges": len(paths),
        "path_km": round(float(ln[paths].sum() / 1000), 1),
        "lane_edges": len(lanes),
        "lane_km": round(float(sum(shapely.length(road[e]) for e, _ in lanes) / 1000), 1),
        "parking": seen,
    }
    return json.dumps(doc, separators=(",", ":")).encode(), counts
