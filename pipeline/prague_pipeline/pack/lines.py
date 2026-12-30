"""Roads and rail as per-tile polylines (scene frame), with render classes, widths and bridge heights.

Lines are simplified per LOD and densified to that LOD's terrain cell. Each segment belongs to
the tile holding its midpoint, so a run can reach at most one cell past the tile edge, which the
bordered terrain grid still covers. Ground-level lines carry no heights: the renderer drapes them
on the tile's own terrain triangles. Bridge lines carry explicit heights, interpolated (inverse
distance) between the land ends of their connected bridge group, corrected towards the IPR bridge
model where it covers the deck (pack/deck_surface.py) and kept above the DEM.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
import shapely
import shapely.ops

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
PORTAL_MAX_HILL_CLASS = (
    7  # … or down to a residential street that goes under another (Divadelní under Národní)
)
PORTAL_MAX_ROAD_CLASS = 5  # trunk … tertiary (a service road through a courtyard gate gets none)
PORTAL_SNAP_M = 0.5

ROAD_CLASS = {
    "motorway": 1, "trunk": 2, "primary": 3, "secondary": 4, "tertiary": 5,
    "unclassified": 6, "road": 6, "residential": 7, "living_street": 8, "service": 9, "busway": 9,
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
ON_RAILS_M = 2.0
RAIL_WIDTH = {1: 3.2, 2: 2.6, 3: 3.2, 4: 2.6, 5: 2.2, 6: 2.0, 7: 2.0}
LOD_SIMPLIFY = {0: 0.0, 1: 1.0, 2: 4.0}
LOD_MAX_ROAD = {0: 99, 1: 8, 2: 4}  # highest road class kept per LOD
LOD_RAIL = {0: set(RAIL_CLASS.values()), 1: set(RAIL_CLASS.values()), 2: {1}}
BRIDGE_CLEARANCE = 0.5  # m above the DEM at least, and above the land ends


def road_class(highway: str) -> int:
    base = highway[:-5] if isinstance(highway, str) and highway.endswith("_link") else highway
    return ROAD_CLASS.get(base, OTHER_ROAD)


HILL_RISE_M = 3.0  # a short tunnel whose ground rises this much over its ends goes through a hill
# ... the ground before a mouth, not on the slope over it: the road under the head of Štefánikův most (5.5 m
# under the junction) counted as a passage at street level and its cars drove over it (user 2026-12-22)
HILL_OUT_M = (6.0, 12.0)
# ... and this much is enough where the way is mapped below the ground (layer < 0; a building passage has
# none): the embankment road under the head of Čechův most
BELOW_RISE_M = 1.5


def hill_rise(geoms: np.ndarray, dem) -> np.ndarray:
    """Per way: how far the ground over its middle rises above that before the higher of its two ends (m)."""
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
        c = shapely.get_coordinates(g)
        ends = []
        for end, inner, k in ((c[0], c[1], 0), (c[-1], c[-2], -1)):
            u = (end - inner) / max(float(np.hypot(*(end - inner))), 1e-6)
            q = np.array([end + u * d for d in HILL_OUT_M])
            ends.append(np.nanmin([h[k], *sample_dem(dem, q[:, 0], q[:, 1])]))
        out[i] = float(np.nanmax(h[1:-1]) - max(ends))
    return out


def through_hill(ways: pd.DataFrame, dem) -> np.ndarray:
    """Per tunnel way: the ground rises over it, so it is a real tunnel, however short. (06_roads keeps the
    OSM layer without its sign, roads/attrs.py `_num`: of a tunnel any layer but 0 is below the ground.)"""
    rise = hill_rise(ways.geometry.to_numpy(), dem)
    return (rise > HILL_RISE_M) | ((rise > BELOW_RISE_M) & (_layer(ways) != 0))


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


LANDING_M = 1.2  # a deck that runs straight into a tunnel stands on the ground for this last piece


def land_at_mouths(roads: pd.DataFrame, mouths: shapely.STRtree | None) -> tuple[pd.DataFrame, int]:
    """A ramp whose deck meets the tunnel at one point gets a short ground piece there, and with it a
    portal. OSM maps such a piece on two of the three ramps at the Mrázovka tunnel; the third ended in
    the air before a closed slope (-1634, 1822; user 2026-12-23)."""
    if mouths is None or not len(roads):
        return roads, 0
    geoms = roads["geometry"].to_numpy()
    brg = roads["bridge"].to_numpy(dtype=bool)
    ok = (roads["cls"].to_numpy() <= PORTAL_MAX_ROAD_CLASS) & (shapely.length(geoms) > 4 * LANDING_M)
    start, end = _portal_flags(geoms, mouths, ok & brg)
    ground = geoms[~brg]
    gtree = shapely.STRtree(np.concatenate([shapely.get_point(ground, 0), shapely.get_point(ground, -1)]))
    out = roads.copy()
    col = out.columns.get_loc("geometry")
    new = []
    for i, at_start in [(int(i), True) for i in np.flatnonzero(start)] + [
        (int(i), False) for i in np.flatnonzero(end)
    ]:
        g = out.iat[i, col]
        if len(gtree.query(shapely.get_point(g, 0 if at_start else -1), predicate="dwithin", distance=1.0)):
            continue  # a ground road goes on from here
        cut = LANDING_M if at_start else g.length - LANDING_M
        a, b = shapely.ops.substring(g, 0, cut), shapely.ops.substring(g, cut, g.length)
        out.iat[i, col] = b if at_start else a
        row = out.iloc[i].copy()
        row["geometry"], row["bridge"], row["layer"] = (a if at_start else b), False, 0
        new.append(row)
    if not new:
        return roads, 0
    out = pd.concat([out, pd.DataFrame(new)], ignore_index=True)
    return out.astype({c: roads[c].dtype for c in roads.columns}), len(new)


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


def beside_rails(lines: np.ndarray, rails: np.ndarray) -> np.ndarray:
    """Lines that lie on a track for most of their way: a bus lane there is the track's bed, which has the
    level already (a street of its own tore the ground at the new bridge at -849, 4177; 2026-12-30)."""
    if not len(lines) or not len(rails):
        return np.zeros(len(lines), dtype=bool)
    at = shapely.line_interpolate_point(lines[:, None], np.linspace(0.1, 0.9, 5)[None, :], normalized=True)
    near = np.zeros(at.size, dtype=bool)
    near[shapely.STRtree(rails).query(at.ravel(), predicate="dwithin", distance=ON_RAILS_M)[0]] = True
    return near.reshape(at.shape).sum(axis=1) >= 3


def prepare(ways: pd.DataFrame, rail: pd.DataFrame, dem=None) -> pd.DataFrame:
    """Unified table: geometry (scene LineString), kind, cls, flags, width_m, bridge, portal_start,
    portal_end (the line meets a long tunnel there), underpass (a short tunnel drawn at ground level).

    With `dem`, a short tunnel whose ground rises HILL_RISE_M over its ends (the Vyšehrad rock) stays
    a tunnel with portals; without it, every short tunnel is an underpass."""
    rail, _ = bury_subway_gaps(rail)
    tun_w = ways[ways["tunnel"].astype(bool) & ~ways["area"].astype(bool)]
    tun_r = rail[rail["tunnel"].astype(bool) & rail["railway"].isin(list(RAIL_CLASS))]
    hill_w = through_hill(tun_w, dem)
    hill_r = hill_rise(tun_r.geometry.to_numpy(), dem) > HILL_RISE_M
    tcls = tun_w["highway"].map(road_class).to_numpy()
    portal_roads = tcls <= PORTAL_MAX_ROAD_CLASS
    minor_hill = hill_w & (tcls > PORTAL_MAX_ROAD_CLASS) & (tcls <= PORTAL_MAX_HILL_CLASS)
    minor_mouths = _tunnel_mouths(tun_w.geometry.to_numpy()[minor_hill], hill_w[minor_hill])
    road_mouths = _tunnel_mouths(tun_w.geometry.to_numpy()[portal_roads], hill_w[portal_roads])
    rail_mouths = _tunnel_mouths(tun_r.geometry.to_numpy(), hill_r)
    w = ways[~ways["tunnel"].astype(bool) & ~ways["area"].astype(bool)]
    w = w[~w["highway"].isin(SKIP_HIGHWAY)]
    cls = w["highway"].map(road_class).to_numpy()
    tagged = ~w["width_estimate"].astype(bool).to_numpy()
    drivable = w["drivable"].astype(bool).to_numpy()
    width = w["width_m"].to_numpy(dtype=float)
    fallback = np.array([DEFAULT_WIDTH.get(c, 2.0) for c in cls])
    bus = (w["highway"] == "busway").to_numpy()
    on_rails = bus & beside_rails(
        w.geometry.to_numpy(), rail[~rail["tunnel"].astype(bool)].geometry.to_numpy()
    )
    cls = np.where(on_rails, OTHER_ROAD, cls)
    width = np.where(tagged | drivable | (bus & ~on_rails), width, fallback)
    roads = pd.DataFrame(
        {
            "geometry": w.geometry.to_numpy(),
            "kind": KIND_ROAD,
            "cls": cls,
            "bridge": w["bridge"].astype(bool).to_numpy(),
            "drivable": drivable,
            "width_m": np.clip(width, 1.0, 40.0),
            "layer": _layer(w),
            "wood": w["wood"].to_numpy(dtype=int) if "wood" in w else 0,  # pack/footbridges.py
        }
    )
    roads, _ = land_at_mouths(roads, road_mouths)
    cls = roads["cls"].to_numpy()
    roads["portal_start"], roads["portal_end"] = _portal_flags(
        roads["geometry"].to_numpy(),
        road_mouths,
        (cls <= PORTAL_MAX_ROAD_CLASS) & ~roads["bridge"].to_numpy(),
    )
    minor = (cls > PORTAL_MAX_ROAD_CLASS) & (cls <= PORTAL_MAX_HILL_CLASS) & ~roads["bridge"].to_numpy()
    for col, flags in zip(
        ("portal_start", "portal_end"),
        _portal_flags(roads["geometry"].to_numpy(), minor_mouths, minor),
        strict=True,
    ):
        roads[col] |= flags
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
    out["wood"] = out["wood"].fillna(0).astype(int)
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
                # (a road goes on under the deck beside its end, unless that deck is its own: no portal
                # stood where the embankment road goes under the head of Štefánikův most, user 2026-12-22)
                own, _ = dtree.query(pts, predicate="dwithin", distance=1.0)
                road = out["kind"].to_numpy()[idx] == KIND_ROAD
                near = np.unique(near)
                out.loc[idx[near[~road[near] | np.isin(near, own)]], col] = False
    out = out[np.isin(shapely.get_type_id(out["geometry"].to_numpy()), [1])].reset_index(drop=True)
    from .portals import reach_walls

    reach_walls(out)
    return out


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
        np.where(sub["wood"] > 0, sub["wood"], sub["cls"]) if "wood" in sub else sub["cls"],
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


# re-exported: these lived here before the split (callers use ln.<name>)
from .bridge_heights import (  # noqa: E402, F401
    DECK_LIFT_M,
    RAIL_SLAB_GRADE,
    BridgeHeights,
    bridge_heights,
    close_rail_deck_gaps,
    deck_height,
    fit_plane,
)
from .bridge_sides import (  # noqa: E402, F401
    FLAG_DECK_INSIDE,
    FLAG_NO_PARAPET_LEFT,
    FLAG_NO_PARAPET_RIGHT,
    bridge_neighbours,
    deck_snapper,
)
from .tunnel_heights import TUNNEL_DEPTH_M, TunnelHeights, tunnel_heights  # noqa: E402, F401
