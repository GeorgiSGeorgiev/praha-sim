"""Tunnel heights (split out of pack/lines.py): the path vehicles follow under the ground, from the
mouths' heights, the metro profiles and a default depth.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from .lines import KIND_RAIL_TUNNEL, KIND_ROAD, KIND_ROAD_TUNNEL
from .terrain_tiles import sample_dem
from .tunnel_graph import solve

TUNNEL_DEPTH_M = 10.0  # below the ground where no mouth gives a height


@dataclass
class TunnelHeights:
    """Track or road heights inside tunnels: inverse-distance interpolation between the mouths of each
    connected tunnel, whose heights are the graded profiles of the lines entering it; road tunnels along
    their tubes instead."""

    group: np.ndarray  # per line row: group id or -1
    ends: dict[int, tuple[np.ndarray, np.ndarray]]
    dem: Grid
    # road tunnels: per line row, heights along the line (tunnel_graph.py), and mouths taken from the ground
    tubes: dict[int, tuple[object, np.ndarray, np.ndarray]] = field(default_factory=dict)
    loose: int = 0

    def heights(self, row: int, xz: np.ndarray) -> np.ndarray:
        if row in self.tubes:
            line, s, h = self.tubes[row]
            return np.interp(shapely.line_locate_point(line, shapely.points(xz)), s, h)
        g = int(self.group[row])
        ground = sample_dem(self.dem, xz[:, 0], xz[:, 1])
        if g < 0 or g not in self.ends:
            return ground - TUNNEL_DEPTH_M
        pts, hs = self.ends[g]
        d = np.maximum(np.sqrt(((xz[:, None, :] - pts[None, :, :]) ** 2).sum(axis=2)), 0.01)
        w = 1.0 / d**2
        return (w * hs[None, :]).sum(axis=1) / w.sum(axis=1)


MOUTH_JOIN_M = 1.0  # a tunnel's end this near an open road's end meets it
NEAR_ROAD_M = 15.0
MOUTH_KNOWN_M = 12.0  # ... unless a mouth this near is known already (carriageways side by side)


def _road_ends(lines: pd.DataFrame, P, dem: Grid, bh) -> tuple[shapely.STRtree, np.ndarray] | None:
    """Ends of the open roads and the road decks, with their heights."""
    from .grading import profile_height

    xz: list[np.ndarray] = []
    hs: list[float] = []
    rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
    for i in np.flatnonzero(~rail):
        for along in (0.0, float(P.length[i])):
            p = P.geoms[i].interpolate(along)
            xz.append(np.array([p.x, p.y]))
            hs.append(float(profile_height(P, np.array([i]), np.array([along]))[0]))
    if bh is not None:
        deck = lines["bridge"].to_numpy(dtype=bool) & (lines["kind"].to_numpy() == KIND_ROAD)
        for r in np.flatnonzero(deck & (bh.group >= 0)):
            c = shapely.get_coordinates(lines["geometry"].iat[r])[[0, -1]]
            y = bh.heights(int(r), c, dem)
            xz.extend(c)
            hs.extend(float(v) for v in y)
    if not xz:
        return None
    return shapely.STRtree(shapely.points(np.array(xz))), np.array(hs)


def _street(xz: np.ndarray, P, dem: Grid) -> np.ndarray:
    """The street's height by a tunnel end with no known mouth: the graded road nearest to it within
    NEAR_ROAD_M (at Malovanka the ground beside the mouth is 9 m over the road), else the ground's."""
    from .grading import profile_height

    y = sample_dem(dem, xz[:, 0], xz[:, 1]).astype(float)
    rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
    for k, p in enumerate(shapely.points(xz)):
        near = P.tree.query(p, predicate="dwithin", distance=NEAR_ROAD_M)
        near = near[~rail[near]]
        if not len(near):
            continue
        i = near[np.argmin(shapely.distance(P.geoms[near], p))]
        h = profile_height(P, np.array([i]), np.array([shapely.line_locate_point(P.geoms[i], p)]))[0]
        if np.isfinite(h):
            y[k] = float(h)
    return y


def _open_ends(geoms: np.ndarray, pts: list, hs: list, opened) -> None:
    """Adds to (pts, hs) the ends of these tunnel lines that meet an open road and are not known yet."""
    if opened is None:
        return
    tree, level = opened
    for g in geoms:
        for e in (0, -1):
            p = shapely.get_point(g, e)
            if any(np.hypot(p.x - x, p.y - z) < MOUTH_KNOWN_M for x, z in pts):
                continue
            i = tree.query(p, predicate="dwithin", distance=MOUTH_JOIN_M)
            i = i[np.isfinite(level[i])]
            if len(i):
                pts.append((p.x, p.y))
                hs.append(float(np.mean(level[i])))


def tunnel_heights(lines: pd.DataFrame, profiles, dem: Grid, bh=None) -> TunnelHeights:
    """Group the tunnel lines by connection and give each group its mouth heights from the profiles.

    Groups are per kind, and per class for rail (a road or metro tunnel touching a railway tunnel is
    not one tube), and a mouth is a graded line's end flagged as a portal on the same kind. Before, every
    tunnel in the pilot was one group and any graded line ending over it counted: Legerova's street
    end 13 m behind the Vinohrady headwalls (222 m) lifted the railway tunnel 8 m within 21 m of the
    portals, into the street, and the train stalled there (user, 2026-12-04). A group with no flagged
    mouth falls back to every same-kind line end touching it. A road tunnel's own end on the end of an
    open road or of a bridge deck (`bh`) is a mouth too: with only one of its mouths known the Strahov
    tunnel ran level from Smíchov and ended 71 m under the street at its other end (user 2026-12-22)."""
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
    opened = _road_ends(lines, profiles, dem, bh)
    p_rail = profiles.rail
    tubes: dict[int, tuple[object, np.ndarray, np.ndarray]] = {}
    loose = 0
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
        if k == KIND_ROAD_TUNNEL:
            mine = rows[group[rows] == b]
            _open_ends(geoms_all[mine], pts, hs, opened)
            way, n = solve(
                list(geoms_all[mine]),
                np.array(pts).reshape(-1, 2),
                np.array(hs, dtype=float),
                lambda q: _street(q, profiles, dem),
            )
            loose += n
            for r, (s, h) in zip(mine, way, strict=True):
                tubes[int(r)] = (geoms_all[r], s, h)
        if pts:
            ends[b] = (np.array(pts), np.array(hs))
    return TunnelHeights(group, ends, dem, tubes, loose)
