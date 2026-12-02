"""Keep the pedestrian walking band inside what is walkable (user item 6): between the parapets of a
bridge deck and off the building walls beside a sidewalk. Only `width` changes; lines are untouched."""

from __future__ import annotations

import numpy as np
import shapely

PARAPET_INSET_M = 0.6  # the deck's parapet takes this much of each side; the band stays 0.4 m inside it
BUILDING_GAP_M = 0.5
MIN_BAND_M = 0.6
JUNCTION_M = 4.0  # building corners at a junction do not narrow the whole sidewalk
SAMPLE_M = 5.0


def parapet_limits(hm, polys: list[np.ndarray], bridge: np.ndarray, is_sidewalk: np.ndarray) -> np.ndarray:
    """Widest band (m) per edge between its deck's parapets; inf where the edge is not on a drawn deck.
    Sidewalks of roads ride the road deck beside the carriageway and are not limited here."""
    out = np.full(len(polys), np.inf)
    for k in np.flatnonzero(bridge & ~is_sidewalk):
        w = hm.deck_width(polys[k])
        w = w[np.isfinite(w)]
        if len(w):
            out[k] = max(float(np.median(w)) - 2 * PARAPET_INSET_M, MIN_BAND_M)
    return out


def building_limits(
    polys: list[np.ndarray], is_sidewalk: np.ndarray, side: np.ndarray, band: np.ndarray, foot: np.ndarray
) -> np.ndarray:
    """Widest band (m) per sidewalk edge that stays BUILDING_GAP_M off the nearest building wall: the
    walking line lies `side` from the centreline, the band reaches `side + band / 2`."""
    out = np.full(len(polys), np.inf)
    if not len(foot):
        return out
    tree = shapely.STRtree(foot)
    for k in np.flatnonzero(is_sidewalk):
        p = polys[k]
        line = shapely.linestrings(p)
        length = float(shapely.length(line))
        n = max(int(np.ceil(length / SAMPLE_M)), 1)
        s = np.linspace(0.0, length, n + 1)
        if length > 3 * JUNCTION_M:
            s = s[(s >= JUNCTION_M) & (s <= length - JUNCTION_M)]
        pts = shapely.line_interpolate_point(line, s)
        reach = float(side[k]) + float(band[k]) / 2 + BUILDING_GAP_M + 1.0
        i, j = tree.query(pts, predicate="dwithin", distance=reach)
        if not len(i):
            continue
        d = shapely.distance(pts[i], foot[j])
        room = float(d.min()) - float(side[k]) - BUILDING_GAP_M
        out[k] = max(2 * room, MIN_BAND_M)
    return out
