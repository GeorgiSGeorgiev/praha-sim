"""Bridge decks side by side (split out of pack/lines.py): which side of a deck has another deck
close by (no parapet there) and snapping a line onto the deck it runs on.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from .bridge_heights import DECK_LIFT_M, BridgeHeights, _mid_dir
from .lines import KIND_ROAD

# Bridge decks side by side (round 8 follow-up): OSM maps a bridge's sidewalks and tram tracks as
# their own ways, which became separate decks with walls between them and gaps or loose ends.
FLAG_NO_PARAPET_LEFT, FLAG_NO_PARAPET_RIGHT, FLAG_DECK_INSIDE = 32, 64, 128
SIDE_CLASSES = (10, 11, 12, 13)  # pedestrian, footway/sidewalk, cycleway, path
SIDE_GAP_M = 4.0  # a sidewalk deck this close to a road or rail deck is part of that deck
PARAPET_GAP_M = 3.0  # no parapet on a side where another deck runs this close
PARALLEL_COS = 0.9
COVER_M, BARE_M = 0.3, 6.0  # a merged pavement may stick out of its deck by this, for this long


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
    # merged only where the wider deck really covers it: a pavement may run on it at its middle and leave it
    # further on, and people walked there in the air (user 2026-12-28)
    kept = [i for i in info if i not in drop]
    pads = shapely.union_all(shapely.buffer(geoms[kept], width[kept] / 2 + COVER_M, cap_style="flat"))
    for j in sorted(drop):
        if shapely.length(shapely.difference(geoms[j], pads)) > BARE_M:
            drop.discard(j)
            flags[j] |= FLAG_NO_PARAPET_LEFT | FLAG_NO_PARAPET_RIGHT
    # ... and the same for a deck that lies inside another at its middle: the path that winds under Most
    # Barikádníků for 190 m got no deck, and people walked in the air (2026-12-29)
    inside = [i for i in kept if flags[i] & FLAG_DECK_INSIDE]
    outer = [i for i in kept if not flags[i] & FLAG_DECK_INSIDE]
    if inside and outer:
        pads = shapely.union_all(shapely.buffer(geoms[outer], width[outer] / 2 + COVER_M, cap_style="flat"))
        for j in inside:
            if shapely.length(shapely.difference(geoms[j], pads)) > BARE_M:
                flags[j] &= ~FLAG_DECK_INSIDE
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
