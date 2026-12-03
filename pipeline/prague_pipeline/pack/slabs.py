"""One slab under a multi-track railway bridge (tile line kind 5).

OSM maps a railway bridge over a street one way per track, and each became its own deck ribbon with
its own side walls. In a fanning throat (the main station over Seifertova) the tracks diverge, so
between the strips one looked down 1.2 m deck walls into the street cutting: a dozen narrow bridges
instead of one (user 2026-12-03). A slab group (lines.BridgeHeights.planes: one plane through its land
ends) of rail decks gets one outline, the union of its track pads with the gaps between tracks closed
(CLOSE_M), at the group's deck height. The renderer (web ribbon-slab.ts) draws it as a deck: a top
just under the track ribbons, side walls and an underside, so the strips read as one bridge.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..areas import TILE_SIZE
from . import lines as ln

KIND_SLAB = 5
CLOSE_M = 3.5  # gaps between tracks up to twice this (7 m) are closed (track spacing is 4-6 m)
MIN_AREA_M2 = 60.0
SIMPLIFY_M = 0.3
MAX_VERTS = 2000  # u16 vertCount, and earcut stays cheap


def slab_outlines(lines: pd.DataFrame, bh: ln.BridgeHeights, dem) -> list[tuple[int, np.ndarray, np.ndarray]]:
    """[(group id, ring xz (k, 2) without the closing point, deck heights (k,))] per rail slab group."""
    out: list[tuple[int, np.ndarray, np.ndarray]] = []
    if not bh.planes:
        return out
    kind = lines["kind"].to_numpy()
    geoms = lines["geometry"].to_numpy()
    width = lines["width_m"].to_numpy(dtype=float)
    drop = lines["deck_drop"].to_numpy(dtype=bool) if "deck_drop" in lines else np.zeros(len(lines), bool)
    for gid in sorted(bh.planes):
        rows = np.flatnonzero((bh.group == gid) & ~drop)
        if len(rows) < 2 or not (kind[rows] == ln.KIND_RAIL).all():
            continue
        pads = shapely.buffer(geoms[rows], width[rows] / 2, cap_style="flat", join_style="mitre")
        shape = shapely.buffer(shapely.buffer(shapely.union_all(pads), CLOSE_M, join_style="mitre"), -CLOSE_M)
        shape = shapely.simplify(shape, SIMPLIFY_M)
        for poly in shapely.get_parts(shape):
            if poly.geom_type != "Polygon" or poly.area < MIN_AREA_M2:
                continue
            ring = np.asarray(poly.exterior.coords)[:-1, :2]
            if not 3 <= len(ring) <= MAX_VERTS:
                continue
            h = bh.heights(int(rows[0]), ring, dem)
            if np.isfinite(h).all():
                out.append((int(gid), ring, h))
    return out


def add_to_tiles(tiles: dict, slabs: list[tuple[int, np.ndarray, np.ndarray]], lod: int) -> int:
    """Each slab goes whole into the tile of its centroid (an outline cannot be cut at tile edges);
    LOD 0 and 1 only, like the track ribbons' detail."""
    if lod > 1:
        return 0
    for _, ring, h in slabs:
        c = ring.mean(axis=0)
        t = (int(np.floor(c[0] / TILE_SIZE)), int(np.floor(c[1] / TILE_SIZE)))
        tiles.setdefault(t, []).append(
            ln.TileLine(KIND_SLAB, 0, ln.FLAG_BRIDGE | ln.FLAG_HEIGHTS, 0.0, ring, h)
        )
    return len(slabs)


INNER_PROBE_M = 1.5  # beyond a deck edge: on the slab here means another track runs beside it
PROBE_AT = (0.2, 0.35, 0.5, 0.65, 0.8)


def clear_inner_railings(
    lines: pd.DataFrame, bh: ln.BridgeHeights, slabs: list[tuple[int, np.ndarray, np.ndarray]]
) -> int:
    """No railing on a track deck's side that faces the inside of its slab (in place on `deck_flags`):
    tracks fanning apart are not parallel neighbours (lines.bridge_neighbours), so each kept a 1 m
    railing on both sides, standing up across the middle of the bridge. Returns how many sides."""
    if not slabs or "deck_flags" not in lines:
        return 0
    geoms = lines["geometry"].to_numpy()
    width = lines["width_m"].to_numpy(dtype=float)
    flags = lines["deck_flags"].to_numpy().copy()
    n = 0
    for gid, ring, _ in slabs:
        poly = shapely.Polygon(ring)
        shapely.prepare(poly)
        for r in np.flatnonzero(bh.group == gid):
            g = geoms[r]
            for sign, bit in ((1.0, ln.FLAG_NO_PARAPET_LEFT), (-1.0, ln.FLAG_NO_PARAPET_RIGHT)):
                inside = 0
                for f in PROBE_AT:
                    a = g.interpolate(max(f * g.length - 1.0, 0.0))
                    b = g.interpolate(min(f * g.length + 1.0, g.length))
                    dx, dz = b.x - a.x, b.y - a.y
                    d = float(np.hypot(dx, dz)) or 1.0
                    m = g.interpolate(f * g.length)
                    off = width[r] / 2 + INNER_PROBE_M
                    # the renderer's left normal is (dz, -dx) (lines.bridge_neighbours)
                    q = shapely.Point(m.x + sign * dz / d * off, m.y - sign * dx / d * off)
                    inside += bool(shapely.contains(poly, q))
                if inside * 2 > len(PROBE_AT) and not flags[r] & bit:
                    flags[r] |= bit
                    n += 1
    lines["deck_flags"] = flags
    return n
