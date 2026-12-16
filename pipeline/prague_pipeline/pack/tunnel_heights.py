"""Tunnel heights (split out of pack/lines.py): the path vehicles follow under the ground, from the
mouths' heights, the metro profiles and a default depth.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from .lines import KIND_RAIL_TUNNEL, KIND_ROAD_TUNNEL
from .terrain_tiles import sample_dem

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
