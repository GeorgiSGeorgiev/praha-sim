"""Rules that keep the pedestrian graph (pack/sim_peds.py) off carriageways, tram tracks, water and walls.

Sides are map sides of a road edge's own direction (EPSG:5514 east/north): left = cross(direction, to) > 0.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..context import Context
from ..io import read_layer
from . import water as wt
from .frame import to_scene, wgs84_to_scene

# dual carriageways: a one-way road edge with an anti-parallel one-way road edge this far away on one side
# has no sidewalk on that side (the inner side lies in the median or on the other carriageway)
DUAL_MIN_M, DUAL_MAX_M = 6.0, 35.0
DUAL_SHARE = 0.6
DUAL_MIN_CLASS = 3
ANTI_PARALLEL_COS = -0.7
SAMPLE_M = 10.0
TANGENT_M = 1.0
# a tram street's width estimate counts the car lanes only: the walking line lay between the tracks
TRAM_EXTRA_HALF_M = 3.3
# a walkway piece is dropped with this much of it inside water (water shrunk by the tolerance first)
WATER_SHRINK_M = 1.5
WATER_MAX_INSIDE_M = 2.0
TERRACE_INSIDE_M = 0.5  # ... or under a raised terrace
GATE_RADIUS_M = 1.5  # extra radius around a wall gate's half width where a walkway may cross a wall
# a narrow tram street (Křižovnická by Klementinum: two tracks, no room for a sidewalk): a mapped footway
# or path along it whose line lies this close beyond the track zone has its walkers on the road (user
# 2026-12-22); it is dropped, and people take the arcade or the street's crossings
ALONGSIDE_M = (
    12.0  # a road with a mapped footway or pedestrian street this near on most of it gets no sidewalk
)
ALONGSIDE_SHARE = 0.7
NARROW_TRAM_M = 8.0
NARROW_TRAM_MARGIN_M = 2.0
NARROW_TRAM_SHARE = 0.6
ALONG_COS = 0.8  # a footway this parallel to the street (cos of the angle) runs along it


def terraces(records: list[dict]) -> list:
    """Raised terraces of data/curated/building_splits.yaml (`terrace: true`), scene metres: the paths mapped
    on them would be drawn on the ground below, so people walked through them (user 2026-12-24)."""
    rings = [p["polygon"] for r in records for p in r["parts"] if p.get("terrace") is True]
    return [shapely.Polygon([wgs84_to_scene(lon, lat) for lon, lat in q]) for q in rings]


def _tangent(geoms: np.ndarray, idx: np.ndarray, s: np.ndarray) -> np.ndarray:
    length = shapely.length(geoms[idx])
    a = shapely.line_interpolate_point(geoms[idx], np.clip(s - TANGENT_M, 0, length))
    b = shapely.line_interpolate_point(geoms[idx], np.clip(s + TANGENT_M, 0, length))
    d = np.column_stack([shapely.get_x(b) - shapely.get_x(a), shapely.get_y(b) - shapely.get_y(a)])
    return d / np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]


def dual_carriageway_sides(
    geoms: np.ndarray, oneway: np.ndarray, cls: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """(left, right) bool per edge: no sidewalk on that side because another one-way road runs the opposite
    way DUAL_MIN_M..DUAL_MAX_M off on it along >= DUAL_SHARE of the edge."""
    n = len(geoms)
    left, right = np.zeros(n, dtype=bool), np.zeros(n, dtype=bool)
    ok = np.flatnonzero((np.asarray(oneway) == 1) & (np.asarray(cls) >= DUAL_MIN_CLASS))
    if len(ok) < 2:
        return left, right
    g = geoms[ok]
    length = shapely.length(g)
    k = np.maximum(1, np.ceil(length / SAMPLE_M).astype(int))
    own = np.repeat(np.arange(len(g)), k)
    s = (np.concatenate([np.arange(c) + 0.5 for c in k]) / k[own]) * length[own]
    pts = shapely.line_interpolate_point(g[own], s)
    t_own = _tangent(g, own, s)
    tree = shapely.STRtree(g)
    pi, ci = tree.query(pts, predicate="dwithin", distance=DUAL_MAX_M)
    keep = ci != own[pi]
    pi, ci = pi[keep], ci[keep]
    if not len(pi):
        return left, right
    sc = shapely.line_locate_point(g[ci], pts[pi])
    q = shapely.line_interpolate_point(g[ci], sc)
    dx, dy = shapely.get_x(q) - shapely.get_x(pts[pi]), shapely.get_y(q) - shapely.get_y(pts[pi])
    dist = np.hypot(dx, dy)
    t_c = _tangent(g, ci, sc)
    anti = (t_own[pi] * t_c).sum(axis=1) < ANTI_PARALLEL_COS
    inside = (sc > 0.01) & (sc < shapely.length(g[ci]) - 0.01)  # abreast, not beyond the other's end
    hit = anti & inside & (dist >= DUAL_MIN_M) & (dist <= DUAL_MAX_M)
    cross = t_own[pi, 0] * dy - t_own[pi, 1] * dx
    nsamp = len(pts)
    on_left = np.zeros(nsamp, dtype=bool)
    on_right = np.zeros(nsamp, dtype=bool)
    on_left[pi[hit & (cross > 0)]] = True
    on_right[pi[hit & (cross < 0)]] = True
    share_l = np.bincount(own, weights=on_left, minlength=len(g)) / k
    share_r = np.bincount(own, weights=on_right, minlength=len(g)) / k
    left[ok] = share_l >= DUAL_SHARE
    right[ok] = share_r >= DUAL_SHARE
    return left, right


def sidewalk_sides(side_tag: np.ndarray, dual_left: np.ndarray, dual_right: np.ndarray):
    """(allow_left, allow_right) from the OSM sidewalk code (-1 unknown, 0 none, 1 right, 2 left, 3 both)
    and the dual-carriageway exclusions."""
    tag = np.asarray(side_tag)
    allow_l = np.isin(tag, [-1, 2, 3]) & ~dual_left
    allow_r = np.isin(tag, [-1, 1, 3]) & ~dual_right
    return allow_l, allow_r


class Obstacles:
    """Water and terrain-step walls a walkway must not run through (scene frame)."""

    def __init__(self, water: np.ndarray, walls: list[np.ndarray] | None, gates: np.ndarray | None):
        shrunk = shapely.buffer(water, -WATER_SHRINK_M) if len(water) else water
        shrunk = shrunk[~shapely.is_empty(shrunk)] if len(shrunk) else shrunk
        self.water = shrunk
        self.water_tree = shapely.STRtree(shrunk) if len(shrunk) else None
        wl = [shapely.LineString(w) for w in (walls or []) if len(w) >= 2]
        self.walls = np.array(wl, dtype=object)
        self.wall_tree = shapely.STRtree(self.walls) if wl else None
        self.gates = (
            shapely.buffer(shapely.points(gates[:, :2]), gates[:, 2] / 2 + GATE_RADIUS_M)
            if gates is not None and len(gates)
            else np.empty(0, dtype=object)
        )

    def inside_water_m(self, line) -> float:
        if self.water_tree is None:
            return 0.0
        hit = self.water_tree.query(line, predicate="intersects")
        return float(sum(shapely.length(shapely.intersection(line, self.water[int(h)])) for h in hit))

    def crosses_wall(self, line) -> bool:
        """True if the line crosses a wall somewhere other than through a gate."""
        if self.wall_tree is None:
            return False
        for h in self.wall_tree.query(line, predicate="intersects"):
            pt = shapely.intersection(line, self.walls[int(h)])
            if pt.is_empty:
                continue
            if len(self.gates) and shapely.intersects(pt, self.gates).any():
                continue
            return True
        return False


def load_water(ctx: Context) -> np.ndarray:
    return water_from_gpkg(ctx.paths.build("07_landuse") / "landuse.gpkg")


def water_from_gpkg(gpkg) -> np.ndarray:
    """Dissolved water polygons in the scene frame (IPR ground water and OSM water, as 14_pack draws them)."""
    ipr = read_layer(gpkg, "landuse")
    ipr = ipr[ipr["ground"].astype(bool)]
    osm = read_layer(gpkg, "osm_landuse")
    return wt.bodies(
        to_scene(ipr.geometry.to_numpy())[ipr["class_id"].to_numpy() == wt.WATER_CLASS],
        to_scene(osm.geometry.to_numpy())[osm["class_id"].to_numpy() == wt.WATER_CLASS],
    )


class NarrowTram:
    """The carriageways of narrow tram streets (scene frame), for footways that would run on them."""

    def __init__(self, lines: list[np.ndarray], width_m: np.ndarray):
        half = np.maximum(np.nan_to_num(width_m, nan=NARROW_TRAM_M) / 2, TRAM_EXTRA_HALF_M)
        keep = [k for k, ln in enumerate(lines) if len(ln) >= 2]
        self.zones = np.array(
            [shapely.buffer(shapely.LineString(lines[k]), half[k] + NARROW_TRAM_MARGIN_M) for k in keep],
            dtype=object,
        )
        self.lines = np.array([shapely.LineString(lines[k]) for k in keep], dtype=object)
        self.tree = shapely.STRtree(self.zones) if len(self.zones) else None

    def on_road(self, line) -> bool:
        """True if most of the line (NARROW_TRAM_SHARE of its length) lies in one narrow tram street and
        runs along it (a footway across the street is a crossing, kept)."""
        if self.tree is None or line.length <= 0:
            return False
        c = shapely.get_coordinates(line)
        d = c[-1] - c[0]
        dn = float(np.hypot(*d))
        if dn < 1e-6:
            return False
        for h in self.tree.query(line, predicate="intersects"):
            inside = shapely.length(shapely.intersection(line, self.zones[int(h)]))
            if inside < NARROW_TRAM_SHARE * line.length:
                continue
            road = self.lines[int(h)]
            s = road.project(line.interpolate(0.5, normalized=True))
            a = road.interpolate(max(s - TANGENT_M, 0.0))
            b = road.interpolate(min(s + TANGENT_M, road.length))
            t = np.array([b.x - a.x, b.y - a.y])
            tn = float(np.hypot(*t))
            if tn > 1e-6 and abs(float(d @ t)) / (dn * tn) >= ALONG_COS:
                return True
        return False


def narrow_tram(edges, to_scene) -> NarrowTram:
    """NarrowTram of the 06 `edges` (EPSG:5514) with trams, at most NARROW_TRAM_M wide."""
    width = edges["width_m"].to_numpy(dtype=float)
    sel = edges["tram"].fillna(False).to_numpy(dtype=bool) & (
        np.nan_to_num(width, nan=NARROW_TRAM_M) <= NARROW_TRAM_M
    )
    lines = []
    for g in edges.geometry.to_numpy()[sel]:
        c = shapely.get_coordinates(g)
        lines.append(np.column_stack(to_scene(c[:, 0], c[:, 1])))
    return NarrowTram(lines, width[sel])


def sidewalk_needed(road_geoms: np.ndarray, foot_geoms: np.ndarray) -> np.ndarray:
    """False for a road that has a mapped footway or pedestrian street within ALONGSIDE_M along most of it."""
    out = np.ones(len(road_geoms), dtype=bool)
    if not len(foot_geoms):
        return out
    tree = shapely.STRtree(foot_geoms)
    length = shapely.length(road_geoms)
    n = np.maximum(1, np.ceil(length / SAMPLE_M).astype(int))
    idx = np.repeat(np.arange(len(road_geoms)), n)
    t = (np.concatenate([np.arange(k) + 0.5 for k in n]) / n[idx]) * length[idx]
    pts = shapely.line_interpolate_point(road_geoms[idx], t)
    hit = np.zeros(len(pts), dtype=bool)
    near = tree.query(pts, predicate="dwithin", distance=ALONGSIDE_M)
    hit[np.unique(near[0])] = True
    share = np.bincount(idx, weights=hit, minlength=len(road_geoms)) / n
    out[share >= ALONGSIDE_SHARE] = False
    return out
