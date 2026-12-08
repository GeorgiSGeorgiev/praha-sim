"""Roads and rail as per-tile polylines (scene frame), with render classes, widths and bridge heights.

Lines are simplified per LOD and densified to that LOD's terrain cell. Each segment belongs to
the tile holding its midpoint, so a run can reach at most one cell past the tile edge, which the
bordered terrain grid still covers. Ground-level lines carry no heights: the renderer drapes them
on the tile's own terrain triangles. Bridge lines carry explicit heights, interpolated (inverse
distance) between the land ends of their connected bridge group, corrected towards the IPR bridge
model where it covers the deck (pack/deck_surface.py) and kept above the DEM.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
import shapely

from ..areas import TILE_SIZE
from ..terrain import Grid
from .terrain_tiles import LOD_CELL, sample_dem

KIND_ROAD, KIND_RAIL = 0, 1
# tunnels under the ground: not drawn, packed with heights as the path vehicles will follow later
KIND_ROAD_TUNNEL, KIND_RAIL_TUNNEL = 2, 3
KIND_WALL = 4  # pack/walls.py: cls = height in ¼ m, width = thickness
TUNNEL_MAX_ROAD_CLASS = 7
FLAG_BRIDGE, FLAG_HEIGHTS, FLAG_DRIVABLE = 1, 2, 4
# the run starts / ends at a tunnel mouth: the renderer draws a portal there (round 8, user item 3)
FLAG_PORTAL_START, FLAG_PORTAL_END = 8, 16
FLAG_UNDERPASS = 32  # ground lines only (bridges use bit 5 for "no parapet left"): a short underpass
PORTAL_DECK_M = 6.0  # a line end this close to a bridge deck gets no portal
PORTAL_MIN_TUNNEL_M = 60.0  # shorter "tunnels" are building passages and underpasses: no portal
PORTAL_MAX_ROAD_CLASS = 5  # trunk … tertiary (a service road through a courtyard gate gets none)
PORTAL_SNAP_M = 0.5

ROAD_CLASS = {
    "motorway": 1, "trunk": 2, "primary": 3, "secondary": 4, "tertiary": 5,
    "unclassified": 6, "road": 6, "residential": 7, "living_street": 8, "service": 9,
    "pedestrian": 10, "footway": 11, "sidewalk": 11, "crossing": 11, "cycleway": 12,
    "path": 13, "bridleway": 13, "steps": 14, "track": 15,
}  # fmt: skip
OTHER_ROAD = 16
SKIP_HIGHWAY = {"corridor", "elevator", "platform", "bus_stop", "proposed", "construction", "abandoned"}
RAIL_CLASS = {
    "rail": 1,
    "tram": 2,
    "subway": 3,
    "light_rail": 4,
    "funicular": 5,
    "narrow_gauge": 6,
    "monorail": 7,
}
# metres, used when OSM has no width tag (06 estimates widths from lanes, which suits drivable ways only)
DEFAULT_WIDTH = {10: 6.0, 11: 2.0, 12: 2.0, 13: 1.5, 14: 2.5, 15: 3.0, OTHER_ROAD: 2.0}
RAIL_WIDTH = {1: 3.2, 2: 2.6, 3: 3.2, 4: 2.6, 5: 2.2, 6: 2.0, 7: 2.0}
LOD_SIMPLIFY = {0: 0.0, 1: 1.0, 2: 4.0}
LOD_MAX_ROAD = {0: 99, 1: 8, 2: 4}  # highest road class kept per LOD
LOD_RAIL = {0: set(RAIL_CLASS.values()), 1: set(RAIL_CLASS.values()), 2: {1}}
BRIDGE_CLEARANCE = 0.5  # m above the DEM at least, and above the land ends


def road_class(highway: str) -> int:
    base = highway[:-5] if isinstance(highway, str) and highway.endswith("_link") else highway
    return ROAD_CLASS.get(base, OTHER_ROAD)


HILL_RISE_M = 3.0  # a short tunnel whose ground rises this much over its ends goes through a hill


def hill_rise(geoms: np.ndarray, dem) -> np.ndarray:
    """Per way: how far the ground over its middle rises above the higher of its two ends (m)."""
    out = np.zeros(len(geoms))
    if dem is None or not len(geoms):
        return out
    for i, g in enumerate(geoms):
        if g is None or g.geom_type != "LineString" or g.length < 1:
            continue
        pts = shapely.line_interpolate_point(
            g, np.array([0, 0.2, 0.35, 0.5, 0.65, 0.8, 1.0]), normalized=True
        )
        h = sample_dem(dem, shapely.get_x(pts), shapely.get_y(pts))
        out[i] = float(np.nanmax(h[1:-1]) - np.nanmax(h[[0, -1]]))
    return out


def _tunnel_mouths(geoms: np.ndarray, force: np.ndarray | None = None) -> shapely.STRtree | None:
    """Index of the end points of the ways of long tunnels (scene frame).

    OSM often splits a tunnel into several ways (a short piece at the mouth, signals, switches), so
    the length test is on the connected tunnel (all its touching ways), not on each way. Joints inside
    a tunnel are end points too, but no ground line meets them."""
    g = geoms[shapely.get_type_id(geoms) == 1] if len(geoms) else geoms
    if not len(g):
        return None
    blobs = shapely.get_parts(shapely.union_all(shapely.buffer(g, 0.3)))
    tree = shapely.STRtree(blobs)
    way, blob = tree.query(g, predicate="intersects")
    total = np.zeros(len(blobs))
    np.add.at(total, blob, shapely.length(g)[way])
    long_ways = np.unique(way[total[blob] >= PORTAL_MIN_TUNNEL_M])
    if force is not None:  # short tunnels through a hill get portals too
        f = force[shapely.get_type_id(geoms) == 1] if len(geoms) else force
        long_ways = np.union1d(long_ways, np.flatnonzero(f))
    if not len(long_ways):
        return None
    g = g[long_ways]
    pts = np.concatenate([shapely.get_point(g, 0), shapely.get_point(g, -1)])
    return shapely.STRtree(pts)


def _short_tunnels(geoms: np.ndarray) -> np.ndarray:
    """Per way: True when its connected tunnel is shorter than PORTAL_MIN_TUNNEL_M. Such a short
    "tunnel" is an underpass below a road or a building passage: it gets no portal, and it is drawn
    at ground level under whatever crosses it (FLAG_UNDERPASS), so the tracks stay connected."""
    out = np.zeros(len(geoms), dtype=bool)
    ok = shapely.get_type_id(geoms) == 1 if len(geoms) else np.zeros(0, bool)
    g = geoms[ok]
    if not len(g):
        return out
    blobs = shapely.get_parts(shapely.union_all(shapely.buffer(g, 0.3)))
    tree = shapely.STRtree(blobs)
    way, blob = tree.query(g, predicate="intersects")
    total = np.zeros(len(blobs))
    np.add.at(total, blob, shapely.length(g)[way])
    longest = np.zeros(len(g))
    np.maximum.at(longest, way, total[blob])
    out[np.flatnonzero(ok)] = longest < PORTAL_MIN_TUNNEL_M
    return out


def _portal_flags(
    geoms: np.ndarray, mouths: shapely.STRtree | None, ok: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """(starts at a mouth, ends at a mouth) per line; only where `ok`."""
    n = len(geoms)
    start = np.zeros(n, dtype=bool)
    end = np.zeros(n, dtype=bool)
    if mouths is None or not n:
        return start, end
    single = shapely.get_type_id(geoms) == 1
    for flag, k in ((start, 0), (end, -1)):
        idx = np.flatnonzero(ok & single)
        if not len(idx):
            continue
        pts = shapely.get_point(geoms[idx], k)
        hit, _ = mouths.query(pts, predicate="dwithin", distance=PORTAL_SNAP_M)
        flag[idx[np.unique(hit)]] = True
    return start, end


def _layer(df: pd.DataFrame) -> np.ndarray:
    """OSM `layer` as an int (missing or unparsable = 0)."""
    if "layer" not in df:
        return np.zeros(len(df), dtype=np.int64)
    return pd.to_numeric(df["layer"], errors="coerce").fillna(0).round().astype(np.int64).to_numpy()


SUBWAY_GAP_M = 250.0  # a metro way this short between tunnel (or bridge) ends at both ends is covered


def bury_subway_gaps(rail: pd.DataFrame) -> tuple[pd.DataFrame, int]:
    """Metro ways not tagged tunnel but lying between two tunnel or bridge ways, shorter than
    SUBWAY_GAP_M, are tunnel: OSM splits the cut-and-cover tube under the Těšnov junction, and Metro C
    came up between two oversized portals in the middle of the street (user 2026-12-07). Prague's metro
    surfaces only on its bridges and on long open stretches outside the centre."""
    if not len(rail) or "railway" not in rail:
        return rail, 0
    sub = (rail["railway"] == "subway").to_numpy()
    tun = rail["tunnel"].astype(bool).to_numpy()
    brg = rail["bridge"].astype(bool).to_numpy() if "bridge" in rail else np.zeros(len(rail), bool)
    geoms = rail.geometry.to_numpy()
    cover = geoms[sub & (tun | brg)]
    cand = np.flatnonzero(sub & ~tun & ~brg & (shapely.length(geoms) < SUBWAY_GAP_M))
    if not len(cover) or not len(cand):
        return rail, 0
    ends = np.concatenate([shapely.get_point(cover, 0), shapely.get_point(cover, -1)])
    tree = shapely.STRtree(ends)
    hit = []
    for i in cand:
        g = geoms[i]
        a = len(tree.query(shapely.get_point(g, 0), predicate="dwithin", distance=1.0))
        b = len(tree.query(shapely.get_point(g, -1), predicate="dwithin", distance=1.0))
        if a and b:
            hit.append(i)
    if not hit:
        return rail, 0
    out = rail.copy()
    col = out.columns.get_loc("tunnel")
    out.iloc[hit, col] = True
    return out, len(hit)


def prepare(ways: pd.DataFrame, rail: pd.DataFrame, dem=None) -> pd.DataFrame:
    """Unified table: geometry (scene LineString), kind, cls, flags, width_m, bridge, portal_start,
    portal_end (the line meets a long tunnel there), underpass (a short tunnel drawn at ground level).

    With `dem`, a short tunnel whose ground rises HILL_RISE_M over its ends (the Vyšehrad rock) stays
    a tunnel with portals; without it, every short tunnel is an underpass."""
    rail, _ = bury_subway_gaps(rail)
    tun_w = ways[ways["tunnel"].astype(bool) & ~ways["area"].astype(bool)]
    tun_r = rail[rail["tunnel"].astype(bool) & rail["railway"].isin(list(RAIL_CLASS))]
    hill_w = hill_rise(tun_w.geometry.to_numpy(), dem) > HILL_RISE_M
    hill_r = hill_rise(tun_r.geometry.to_numpy(), dem) > HILL_RISE_M
    portal_roads = tun_w["highway"].map(road_class).to_numpy() <= PORTAL_MAX_ROAD_CLASS
    road_mouths = _tunnel_mouths(tun_w.geometry.to_numpy()[portal_roads], hill_w[portal_roads])
    rail_mouths = _tunnel_mouths(tun_r.geometry.to_numpy(), hill_r)
    w = ways[~ways["tunnel"].astype(bool) & ~ways["area"].astype(bool)]
    w = w[~w["highway"].isin(SKIP_HIGHWAY)]
    cls = w["highway"].map(road_class).to_numpy()
    tagged = ~w["width_estimate"].astype(bool).to_numpy()
    drivable = w["drivable"].astype(bool).to_numpy()
    width = w["width_m"].to_numpy(dtype=float)
    fallback = np.array([DEFAULT_WIDTH.get(c, 2.0) for c in cls])
    width = np.where(tagged | drivable, width, fallback)
    roads = pd.DataFrame(
        {
            "geometry": w.geometry.to_numpy(),
            "kind": KIND_ROAD,
            "cls": cls,
            "bridge": w["bridge"].astype(bool).to_numpy(),
            "drivable": drivable,
            "width_m": np.clip(width, 1.0, 40.0),
            "layer": _layer(w),
        }
    )
    roads["portal_start"], roads["portal_end"] = _portal_flags(
        roads["geometry"].to_numpy(),
        road_mouths,
        (cls <= PORTAL_MAX_ROAD_CLASS) & ~roads["bridge"].to_numpy(),
    )
    r = rail[~rail["tunnel"].astype(bool) & rail["railway"].isin(list(RAIL_CLASS))]
    rcls = r["railway"].map(RAIL_CLASS).to_numpy()
    rails = pd.DataFrame(
        {
            "geometry": r.geometry.to_numpy(),
            "kind": KIND_RAIL,
            "cls": rcls,
            "bridge": r["bridge"].astype(bool).to_numpy(),
            "drivable": False,
            "width_m": [RAIL_WIDTH[c] for c in rcls],
            "layer": _layer(r),
        }
    )
    rails["portal_start"], rails["portal_end"] = _portal_flags(
        rails["geometry"].to_numpy(), rail_mouths, ~rails["bridge"].to_numpy()
    )
    keep_w = tun_w["highway"].map(road_class).to_numpy() <= TUNNEL_MAX_ROAD_CLASS
    tw = tun_w[keep_w]
    short = _short_tunnels(np.concatenate([tw.geometry.to_numpy(), tun_r.geometry.to_numpy()]))
    short &= ~np.concatenate([hill_w[keep_w], hill_r])  # through a hill: a real tunnel, however short
    tunnels = pd.DataFrame(
        {
            "geometry": np.concatenate([tw.geometry.to_numpy(), tun_r.geometry.to_numpy()]),
            "kind": [KIND_ROAD_TUNNEL] * len(tw) + [KIND_RAIL_TUNNEL] * len(tun_r),
            "cls": np.concatenate(
                [tw["highway"].map(road_class).to_numpy(), tun_r["railway"].map(RAIL_CLASS).to_numpy()]
            ),
            "bridge": False,
            "drivable": np.concatenate([tw["drivable"].astype(bool).to_numpy(), np.zeros(len(tun_r), bool)]),
            "width_m": np.concatenate(
                [
                    np.clip(tw["width_m"].to_numpy(dtype=float), 3.0, 30.0),
                    [RAIL_WIDTH[c] for c in tun_r["railway"].map(RAIL_CLASS)],
                ]
            ),
            "portal_start": False,
            "portal_end": False,
            "layer": np.concatenate([_layer(tw), _layer(tun_r)]),
        }
    )
    # short underpasses: ground lines drawn beneath the crossing road (FLAG_UNDERPASS), not tunnels
    tunnels["underpass"] = short
    tunnels.loc[short & (tunnels["kind"] == KIND_ROAD_TUNNEL).to_numpy(), "kind"] = KIND_ROAD
    tunnels.loc[short & (tunnels["kind"] == KIND_RAIL_TUNNEL).to_numpy(), "kind"] = KIND_RAIL
    roads["underpass"] = False
    rails["underpass"] = False
    out = pd.concat([roads, rails, tunnels], ignore_index=True)
    # no portal where the line end lies on or beside a bridge deck (yard tracks over a tram
    # underpass): the track continues on the bridge, there is no tunnel mouth to draw
    deck = out[out["bridge"].to_numpy(dtype=bool)]["geometry"].to_numpy()
    if len(deck):
        dtree = shapely.STRtree(deck)
        for col, k in (("portal_start", 0), ("portal_end", -1)):
            idx = np.flatnonzero(out[col].to_numpy(dtype=bool))
            if len(idx):
                pts = shapely.get_point(out["geometry"].to_numpy()[idx], k)
                near, _ = dtree.query(pts, predicate="dwithin", distance=PORTAL_DECK_M)
                out.loc[idx[np.unique(near)], col] = False
    out = out[np.isin(shapely.get_type_id(out["geometry"].to_numpy()), [1])].reset_index(drop=True)
    return out


@dataclass
class BridgeHeights:
    """Inverse-distance interpolation between the land ends of each connected bridge group."""

    group: np.ndarray  # per line row: group id or -1
    ends: dict[int, tuple[np.ndarray, np.ndarray]] = field(default_factory=dict)  # gid -> (xz, h)
    # gid -> (a, b, c): the deck is the plane h = a + b x + c z (short wide groups: a level slab)
    planes: dict[int, tuple[float, float, float]] = field(default_factory=dict)
    # gid -> (xz, metres): where a building under the deck would poke through it (pack/bridge_lift.py)
    lifts: dict[int, tuple[np.ndarray, np.ndarray]] = field(default_factory=dict)
    # gid -> (xz, metres): the deck must be at least this much higher over a building it cannot be
    # capped below, with the full amount over the crossed span and a 2.5 % ease outside it
    clear: dict[int, tuple[np.ndarray, np.ndarray]] = field(default_factory=dict)
    # row -> (geometry, s, metres): deck correction along the line from the IPR bridge model
    # (pack/deck_surface.py), zero at the group's land ends
    fit: dict[int, tuple[object, np.ndarray, np.ndarray]] = field(default_factory=dict)
    # row -> (host row, metres): a deck inside a higher deck (Metro C in the Nusle bridge girder)
    hung: dict[int, tuple[int, float]] = field(default_factory=dict)

    def heights(self, row: int, xz: np.ndarray, dem: Grid, lift: bool = True) -> np.ndarray:
        if row in self.hung:
            host, drop = self.hung[row]
            return self.heights(host, xz, dem, lift) - drop
        gid = int(self.group[row])
        pts, hs = self.ends[gid]
        if gid in self.planes:
            a, b, c = self.planes[gid]
            h = a + b * xz[:, 0] + c * xz[:, 1]
        else:
            d = np.sqrt(((xz[:, None, :] - pts[None, :, :]) ** 2).sum(axis=2))
            d = np.maximum(d, 0.01)
            w = 1.0 / d
            h = (w * hs[None, :]).sum(axis=1) / w.sum(axis=1)
        if row in self.fit:
            geom, s, d = self.fit[row]
            h = h + np.interp(shapely.line_locate_point(geom, shapely.points(xz)), s, d)
        if gid not in self.planes:  # a slab stays one plane: clamping each deck to the ground waved it
            ground = sample_dem(dem, xz[:, 0], xz[:, 1])
            h = np.maximum(h, ground + BRIDGE_CLEARANCE)
        if lift and gid in self.lifts:
            from .bridge_lift import lift_profile

            h = h + lift_profile(xz, pts, *self.lifts[gid])
        if lift and gid in self.clear:
            from .bridge_lift import clearance_profile

            h = h + clearance_profile(xz, *self.clear[gid])
        return h


DECK_LIFT_M = 0.25  # the renderer lifts road decks this far above their packed heights (ribbons.ts)


def deck_height(lines: pd.DataFrame, bh: BridgeHeights, dem: Grid):
    """(x, z) -> top of the nearest bridge deck (m Bpv), for things standing on bridges."""
    rows = np.flatnonzero(lines["bridge"].to_numpy() & (bh.group >= 0))
    rows = rows[~np.isin(rows, list(bh.hung))]  # things stand on the top deck
    geoms = lines["geometry"].to_numpy()[rows]
    tree = shapely.STRtree(geoms) if len(rows) else None

    def at(x: float, z: float) -> float:
        if tree is None:
            return float("nan")
        i = int(tree.nearest(shapely.Point(x, z)))
        return float(bh.heights(int(rows[i]), np.array([[x, z]]), dem)[0]) + DECK_LIFT_M

    return at


SLAB_MAX_SPAN_M = 300.0  # x + z extent of the ends: wider groups keep the end interpolation
SIDE_BY_SIDE_M = 2.0  # parallel decks closer than this (edge to edge) share one height group


def close_rail_deck_gaps(lines: pd.DataFrame) -> int:
    """Widen rail bridge decks that run beside another rail deck to just under the track spacing,
    so a railway bridge over a street reads as one slab, not strips with dark gaps (in place;
    returns how many decks were widened). Decks never overlap: the same heights would flicker."""
    rows = np.flatnonzero(lines["bridge"].to_numpy(dtype=bool) & (lines["kind"].to_numpy() == KIND_RAIL))
    if len(rows) < 2:
        return 0
    geoms = lines["geometry"].to_numpy()[rows]
    mids = [_mid_dir(g) for g in geoms]
    pts = shapely.points([m[0] for m in mids], [m[1] for m in mids])
    tree = shapely.STRtree(geoms)
    width = lines["width_m"].to_numpy(dtype=float).copy()
    n = 0
    for k, (row, p) in enumerate(zip(rows, pts, strict=True)):
        best = None
        for j in tree.query(p, predicate="dwithin", distance=MAX_TRACK_SPACING_M):
            if j == k or abs(mids[k][2] * mids[j][2] + mids[k][3] * mids[j][3]) < 0.9:
                continue
            d = float(shapely.distance(p, geoms[j]))
            if d > 0.5 and (best is None or d < best):
                best = d
        if best is not None and best - 0.1 > width[row]:
            width[row] = best - 0.1
            n += 1
    lines["width_m"] = width
    return n


MAX_TRACK_SPACING_M = 6.0


def bridge_heights(lines: pd.DataFrame, dem: Grid) -> BridgeHeights:
    rows = np.flatnonzero(lines["bridge"].to_numpy())
    group = np.full(len(lines), -1, dtype=np.int64)
    if not len(rows):
        return BridgeHeights(group)
    geoms = lines["geometry"].to_numpy()[rows]
    a = shapely.get_point(geoms, 0)
    b = shapely.get_point(geoms, -1)
    key = lambda p: (round(p.x, 1), round(p.y, 1))  # noqa: E731
    parent = list(range(len(rows)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    owner: dict[tuple[float, float], int] = {}
    degree: dict[tuple[float, float], int] = {}
    for i, (pa, pb) in enumerate(zip(a, b, strict=True)):
        for p in (pa, pb):
            k = key(p)
            degree[k] = degree.get(k, 0) + 1
            if k in owner:
                parent[find(i)] = find(owner[k])
            else:
                owner[k] = i
    # decks side by side (the tracks of a railway bridge over a street, mapped one way per track) are
    # one structure: one height group, or each deck interpolates its own ends and the bridge breaks
    # into steps (main station throat over Seifertova, user 2026-12-02)
    widths = lines["width_m"].to_numpy(dtype=float)[rows]
    pad = shapely.buffer(geoms, widths / 2 + SIDE_BY_SIDE_M)
    near_tree = shapely.STRtree(pad)
    ia, ib = near_tree.query(pad, predicate="intersects")
    dirs = np.array([_mid_dir(g)[2:] for g in geoms])
    # ...but only on one OSM layer: a footbridge in the valley under the Nusle bridge (layer 1 under 2)
    # joined its group, and its two ends on the valley floor pulled the deck down 30 m
    lay = lines["layer"].to_numpy()[rows] if "layer" in lines else np.zeros(len(rows), dtype=np.int64)
    for a_, b_ in zip(ia, ib, strict=True):
        if a_ < b_ and lay[a_] == lay[b_] and abs(float(np.dot(dirs[a_], dirs[b_]))) >= 0.9:
            parent[find(int(a_))] = find(int(b_))
    roots = np.array([find(i) for i in range(len(rows))])
    out = BridgeHeights(group)
    for gid, root in enumerate(np.unique(roots)):
        members = np.flatnonzero(roots == root)
        group[rows[members]] = gid
        keys = {key(p) for m in members for p in (a[m], b[m])}
        terminals = [k for k in keys if degree[k] == 1] or sorted(keys)
        pts = np.array(sorted(terminals), dtype=float)
        hs = sample_dem(dem, pts[:, 0], pts[:, 1]) + BRIDGE_CLEARANCE
        out.ends[gid] = (pts, hs)
        # a short group of several decks (a railway bridge over a street, one way per track) is one
        # flat slab: fit a plane through its ends, so neighbouring decks match and no deck waves
        span = float(np.ptp(pts[:, 0]) + np.ptp(pts[:, 1])) if len(pts) else 0.0
        if len(members) >= 3 and len(pts) >= 4 and span <= SLAB_MAX_SPAN_M and _on_a_plane(pts, hs):
            rail_only = bool((lines["kind"].to_numpy()[rows[members]] == KIND_RAIL).all())
            out.planes[gid] = fit_plane(geoms[members], pts, hs, dem, RAIL_SLAB_GRADE if rail_only else None)
    return out


SLAB_RESID_M = 1.5  # land ends further than this off one plane are no level slab


def _on_a_plane(pts: np.ndarray, hs: np.ndarray) -> bool:
    """Whether a group's land ends lie on one plane. Čechův most and its stair decks down to the quay
    (ends 10 m apart in height) made a 285 m 'slab' whose tilted plane, lifted over the ground, left
    both bridgeheads 2.5 m above their streets (user 2026-12-07)."""
    A = np.column_stack([np.ones(len(pts)), pts])
    coef = np.linalg.lstsq(A, hs, rcond=None)[0]
    return bool(np.abs(A @ coef - hs).max() <= SLAB_RESID_M)


RAIL_SLAB_GRADE = 0.02  # a railway slab tilts at most this much (tracks side by side are near level)


def fit_plane(
    member_geoms: np.ndarray, pts: np.ndarray, hs: np.ndarray, dem: Grid, max_grade: float | None = None
) -> tuple[float, ...]:
    """Least-squares plane through a slab group's land ends (its slope capped at `max_grade`, through
    the ends' mean), lifted to clear the ground under every deck of the group (DEM samples every 5 m)."""
    A = np.column_stack([np.ones(len(pts)), pts[:, 0], pts[:, 1]])
    coef, *_ = np.linalg.lstsq(A, hs, rcond=None)
    slope = float(np.hypot(coef[1], coef[2]))
    if max_grade is not None and slope > max_grade:
        coef[1:] *= max_grade / slope
        coef[0] = float(hs.mean() - coef[1] * pts[:, 0].mean() - coef[2] * pts[:, 1].mean())
    c = shapely.get_coordinates(shapely.segmentize(member_geoms, 5.0))
    under = sample_dem(dem, c[:, 0], c[:, 1]) + BRIDGE_CLEARANCE
    plane = coef[0] + coef[1] * c[:, 0] + coef[2] * c[:, 1]
    lift = float(np.nanmax(under - plane)) if len(c) else 0.0
    return (float(coef[0]) + max(lift, 0.0), float(coef[1]), float(coef[2]))


def _densify(coords: np.ndarray, step: float) -> np.ndarray:
    seg = np.diff(coords, axis=0)
    length = np.hypot(seg[:, 0], seg[:, 1])
    parts = np.maximum(np.ceil(length / step), 1).astype(int)
    t = np.concatenate([np.arange(p) / p for p in parts])
    idx = np.repeat(np.arange(len(seg)), parts)
    dense = coords[idx] + seg[idx] * t[:, None]
    return np.vstack([dense, coords[-1:]])


@dataclass
class TileLine:
    kind: int
    cls: int
    flags: int
    width_m: float
    xz: np.ndarray  # (k, 2) scene metres
    h: np.ndarray | None  # (k,) metres Bpv for bridges


def tile_lines(
    lines: pd.DataFrame,
    lod: int,
    bh: BridgeHeights,
    dem: Grid,
    th: object | None = None,
    outline: object | None = None,
) -> dict[tuple[int, int], list[TileLine]]:
    """Lines cut into tiles; `outline` (pack/deck_outline.py): blended heights of decks side by side."""
    cell = LOD_CELL[lod]
    # bridges stay at every LOD: a footbridge seen from afar is a landmark, not a minor path, and
    # dropping it at the LOD switch made Charles Bridge vanish and reappear while zooming
    keep = (
        (lines["kind"].isin([KIND_ROAD_TUNNEL, KIND_RAIL_TUNNEL]) & (lod <= 1))
        | ((lines["kind"] == KIND_ROAD) & (lines["cls"] <= LOD_MAX_ROAD[lod]))
        | ((lines["kind"] == KIND_RAIL) & lines["cls"].isin(list(LOD_RAIL[lod])))
        | lines["bridge"].astype(bool)
        # walls (pack/walls.py): all at LOD 0, the tall city walls (>= 5 m) at LOD 1 too
        | ((lines["kind"] == KIND_WALL) & ((lod == 0) | ((lod == 1) & (lines["cls"] >= 20))))
    )
    if "deck_drop" in lines:
        keep &= ~lines["deck_drop"].astype(bool)
    sub = lines[keep]
    geoms = sub["geometry"].to_numpy()
    if LOD_SIMPLIFY[lod]:
        geoms = shapely.simplify(geoms, LOD_SIMPLIFY[lod])
    out: dict[tuple[int, int], list[TileLine]] = {}
    p_start = sub["portal_start"] if "portal_start" in sub else pd.Series(False, index=sub.index)
    p_end = sub["portal_end"] if "portal_end" in sub else pd.Series(False, index=sub.index)
    deck = sub["deck_flags"] if "deck_flags" in sub else pd.Series(0, index=sub.index)
    under = sub["underpass"] if "underpass" in sub else pd.Series(False, index=sub.index)
    for row, g, kind, cls, bridge, drivable, width, ps, pe in zip(
        sub.index,
        geoms,
        sub["kind"],
        sub["cls"],
        sub["bridge"],
        sub["drivable"],
        sub["width_m"],
        p_start,
        p_end,
        strict=True,
    ):
        dflags = int(deck.at[row]) if bridge else 0
        coords = np.asarray(g.coords)[:, :2]
        if len(coords) < 2:
            continue
        dense = _densify(coords, cell)
        tunnel = int(kind) in (KIND_ROAD_TUNNEL, KIND_RAIL_TUNNEL)
        if bridge:
            heights = outline.heights(row, lines.at[row, "geometry"], dense) if outline is not None else None
            if heights is None:
                heights = bh.heights(row, dense, dem)
        elif tunnel and th is not None:
            heights = th.heights(row, dense)
        else:
            heights = None
        mid = (dense[:-1] + dense[1:]) / 2
        txs = np.floor(mid[:, 0] / TILE_SIZE).astype(int)
        tzs = np.floor(mid[:, 1] / TILE_SIZE).astype(int)
        cut = np.flatnonzero((txs[1:] != txs[:-1]) | (tzs[1:] != tzs[:-1])) + 1
        starts = np.concatenate([[0], cut])
        stops = np.concatenate([cut, [len(mid)]])
        flags = (
            (FLAG_UNDERPASS if not bridge and bool(under.at[row]) else 0)
            | (FLAG_BRIDGE | FLAG_HEIGHTS if bridge else 0)
            | (FLAG_HEIGHTS if heights is not None and not bridge else 0)
            | (FLAG_DRIVABLE if drivable else 0)
            | dflags
        )
        for s, e in zip(starts, stops, strict=True):
            t = (int(txs[s]), int(tzs[s]))
            portal = (FLAG_PORTAL_START if ps and s == 0 else 0) | (
                FLAG_PORTAL_END if pe and e == len(mid) else 0
            )
            out.setdefault(t, []).append(
                TileLine(
                    int(kind),
                    int(cls),
                    flags | portal,
                    float(width),
                    dense[s : e + 1],
                    heights[s : e + 1] if heights is not None else None,
                )
            )
    return out


# Bridge decks side by side (round 8 follow-up): OSM maps a bridge's sidewalks and tram tracks as
# their own ways, which became separate decks with walls between them and gaps or loose ends.
FLAG_NO_PARAPET_LEFT, FLAG_NO_PARAPET_RIGHT, FLAG_DECK_INSIDE = 32, 64, 128
SIDE_CLASSES = (10, 11, 12, 13)  # pedestrian, footway/sidewalk, cycleway, path
SIDE_GAP_M = 4.0  # a sidewalk deck this close to a road or rail deck is part of that deck
PARAPET_GAP_M = 3.0  # no parapet on a side where another deck runs this close
PARALLEL_COS = 0.9


def _mid_dir(g) -> tuple[float, float, float, float]:
    L = g.length
    m = g.interpolate(0.5, normalized=True)
    a = g.interpolate(max(L / 2 - 2, 0))
    b = g.interpolate(min(L / 2 + 2, L))
    dx, dz = b.x - a.x, b.y - a.y
    n = float(np.hypot(dx, dz)) or 1.0
    return m.x, m.y, dx / n, dz / n


def bridge_neighbours(lines: pd.DataFrame) -> pd.DataFrame:
    """Columns `deck_drop` (a sidewalk deck merged into its road or rail deck), `deck_flags`
    (no parapet on the left / right, deck lying inside another) and a widened `width_m`."""
    out = lines.copy()
    out["deck_drop"] = False
    out["deck_flags"] = 0
    rows = np.flatnonzero(out["bridge"].to_numpy(dtype=bool))
    if not len(rows):
        return out
    geoms = out["geometry"].to_numpy()
    width = out["width_m"].to_numpy(dtype=float).copy()
    kind = out["kind"].to_numpy()
    cls = out["cls"].to_numpy()
    side = (kind == KIND_ROAD) & np.isin(cls, SIDE_CLASSES)
    tree = shapely.STRtree(geoms[rows])
    info = {int(i): _mid_dir(geoms[i]) for i in rows}
    extra = dict.fromkeys(info, 0.0)
    flags = dict.fromkeys(info, 0)
    drop: set[int] = set()
    # wider decks first, so a sidewalk merges into the road and not the other way round
    for i in sorted(info, key=lambda r: -width[r]):
        if i in drop:
            continue
        mx, mz, dx, dz = info[i]
        hi = width[i] / 2
        near = rows[tree.query(shapely.Point(mx, mz).buffer(hi + SIDE_GAP_M + 6.0))]
        for j in near:
            j = int(j)
            if j == i or j in drop:
                continue
            p = shapely.line_interpolate_point(
                geoms[j], shapely.line_locate_point(geoms[j], shapely.Point(mx, mz))
            )
            ox, oz = p.x - mx, p.y - mz
            if abs(ox * dx + oz * dz) > 3.0:
                continue  # not beside the middle of this deck
            _, _, jx, jz = info[j]
            if abs(jx * dx + jz * dz) < PARALLEL_COS:
                continue
            lat = ox * dz - oz * dx  # + = left of travel (the renderer's left normal is (dz, -dx))
            hj = width[j] / 2
            gap = abs(lat) - hi - hj
            if abs(lat) + hj <= hi + 0.3:
                flags[j] |= FLAG_DECK_INSIDE  # tram tracks on a road deck: surface only
            elif side[j] and not side[i] and gap < SIDE_GAP_M:
                drop.add(j)
                extra[i] = max(extra[i], abs(lat) + hj - hi)
            elif gap < PARAPET_GAP_M:
                flags[i] |= FLAG_NO_PARAPET_LEFT if lat > 0 else FLAG_NO_PARAPET_RIGHT
    for i, e in extra.items():
        width[i] += 2 * e
    out["width_m"] = width
    out.loc[out.index[list(drop)], "deck_drop"] = True
    out["deck_flags"] = [flags.get(i, 0) for i in range(len(out))]
    return out


def deck_snapper(lines: pd.DataFrame, bh: BridgeHeights, dem: Grid):
    """(x, z) -> (x, z, dir x, dir z, half width, deck top) on the nearest drawn bridge deck: for things
    built along a real (curved) deck, such as the Charles Bridge piers and statues."""
    keep = lines["bridge"].to_numpy(dtype=bool) & (bh.group >= 0)
    if "deck_drop" in lines:
        keep &= ~lines["deck_drop"].to_numpy(dtype=bool)
    rows = np.flatnonzero(keep)
    rows = rows[~np.isin(rows, list(bh.hung))]
    geoms = lines["geometry"].to_numpy()[rows]
    width = lines["width_m"].to_numpy(dtype=float)[rows]
    tree = shapely.STRtree(geoms) if len(rows) else None

    def snap(x: float, z: float):
        if tree is None:
            return None
        pt = shapely.Point(x, z)
        i = int(tree.nearest(pt))
        g = geoms[i]
        s = g.project(pt)
        p = g.interpolate(s)
        a = g.interpolate(max(s - 1.5, 0.0))
        b = g.interpolate(min(s + 1.5, g.length))
        dx, dz = b.x - a.x, b.y - a.y
        n = float(np.hypot(dx, dz)) or 1.0
        y = float(bh.heights(int(rows[i]), np.array([[p.x, p.y]]), dem)[0]) + DECK_LIFT_M
        return p.x, p.y, dx / n, dz / n, width[i] / 2, y

    return snap


TUNNEL_DEPTH_M = 10.0  # below the ground where no mouth gives a height


@dataclass
class TunnelHeights:
    """Track or road heights inside tunnels: inverse-distance interpolation between the mouths of each
    connected tunnel, whose heights are the graded profiles of the lines entering it."""

    group: np.ndarray  # per line row: group id or -1
    ends: dict[int, tuple[np.ndarray, np.ndarray]]
    dem: Grid

    def heights(self, row: int, xz: np.ndarray) -> np.ndarray:
        g = int(self.group[row])
        ground = sample_dem(self.dem, xz[:, 0], xz[:, 1])
        if g < 0 or g not in self.ends:
            return ground - TUNNEL_DEPTH_M
        pts, hs = self.ends[g]
        d = np.maximum(np.sqrt(((xz[:, None, :] - pts[None, :, :]) ** 2).sum(axis=2)), 0.01)
        w = 1.0 / d**2
        return (w * hs[None, :]).sum(axis=1) / w.sum(axis=1)


def tunnel_heights(lines: pd.DataFrame, profiles, dem: Grid) -> TunnelHeights:
    """Group the tunnel lines by connection and give each group its mouth heights from the profiles.

    Groups are per kind, and per class for rail (a road or metro tunnel touching a railway tunnel is
    not one tube), and a mouth is a graded line's end flagged as a portal on the same kind. Before, every
    tunnel in the pilot was one group and any graded line ending over it counted: Legerova's street
    end 13 m behind the Vinohrady headwalls (222 m) lifted the railway tunnel 8 m within 21 m of the
    portals, into the street, and the train stalled there (user, 2026-12-04). A group with no flagged
    mouth falls back to every same-kind line end touching it."""
    from .grading import profile_height

    kind = lines["kind"].to_numpy()
    cls = lines["cls"].to_numpy()
    rows = np.flatnonzero(np.isin(kind, [KIND_ROAD_TUNNEL, KIND_RAIL_TUNNEL]))
    group = np.full(len(lines), -1, dtype=np.int64)
    ends: dict[int, tuple[np.ndarray, np.ndarray]] = {}
    if not len(rows):
        return TunnelHeights(group, ends, dem)
    geoms_all = lines["geometry"].to_numpy()
    blobs_all, blob_key = [], []
    # rail splits by class (railway, tram, metro); a road tunnel may change class along its length
    key = np.where(kind == KIND_RAIL_TUNNEL, cls, -1)
    for kc in sorted({(int(kind[r]), int(key[r])) for r in rows}):
        sub = rows[(kind[rows] == kc[0]) & (key[rows] == kc[1])]
        blobs = shapely.get_parts(shapely.union_all(shapely.buffer(geoms_all[sub], 0.3)))
        way, blob = shapely.STRtree(blobs).query(geoms_all[sub], predicate="intersects")
        group[sub[way]] = blob + len(blobs_all)
        blobs_all.extend(blobs)
        blob_key.extend([kc] * len(blobs))
    if profiles is None or not len(profiles):
        return TunnelHeights(group, ends, dem)
    p_row = profiles.row
    p_rail = profiles.rail
    for b, poly in enumerate(blobs_all):
        k, c = blob_key[b]
        cand = profiles.tree.query(poly, predicate="intersects")
        flagged: tuple[list, list] = ([], [])
        touching: tuple[list, list] = ([], [])
        for i in cand:
            if p_rail is not None and bool(p_rail[i]) != (k == KIND_RAIL_TUNNEL):
                continue
            if c >= 0 and p_row is not None and int(cls[p_row[i]]) != c:
                continue
            g = profiles.geoms[i]
            for e, along in enumerate((0.0, float(profiles.length[i]))):
                p = g.interpolate(along)
                if not shapely.intersects(poly, p):
                    continue
                h = profile_height(profiles, np.array([i]), np.array([along]))[0]
                if not np.isfinite(h):
                    continue
                is_mouth = profiles.portal is not None and bool(profiles.portal[i, e])
                for pts, hs in (flagged, touching) if is_mouth else (touching,):
                    pts.append((p.x, p.y))
                    hs.append(h)
        pts, hs = flagged if flagged[0] else touching
        if pts:
            ends[b] = (np.array(pts), np.array(hs))
    return TunnelHeights(group, ends, dem)
