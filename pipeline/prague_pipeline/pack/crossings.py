"""Walls and terrain steps that reach across a ground road, track or path (user report 2026-12-07).

A wall or retaining-wall step may stand beside a road (along its edge) but never across its drawn
width: only a bridge deck above may cross it. Gates (wall_gates.py) and step cuts (steps.py) used to
test the centreline only, so a wall ending 1 m short of it, or a gate narrower than the drawn road,
still blocked the carriageway. Here a barrier `reaches across` a line when its part inside the
line's corridor (half width minus EDGE_M, so a kerb-side wall stays) runs mostly across it, not along
it. Such barriers are cut back to the corridor plus a clearance.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

EDGE_M = 0.3  # a barrier this far inside the drawn edge still stands beside the line
ALONG_SHARE = 0.85  # inside part running this much along the line: an edge wall, not a crossing
MIN_INSIDE_M = 0.5


class Ground:
    """Ground lines (kind 0 road/path, 1 track; not bridge decks) and their drawn corridors."""

    def __init__(self, lines: pd.DataFrame):
        kind = lines["kind"].to_numpy()
        sel = np.isin(kind, (0, 1)) & ~lines["bridge"].to_numpy(dtype=bool)
        self.geoms = lines["geometry"].to_numpy()[sel]
        self.half = lines["width_m"].to_numpy(dtype=float)[sel] / 2
        self.kind = kind[sel]
        self.cls = lines["cls"].to_numpy()[sel]
        self.corr = shapely.buffer(self.geoms, np.maximum(self.half - EDGE_M, 0.5), cap_style="flat")
        self.tree = shapely.STRtree(self.corr)

    def across(self, g) -> np.ndarray:
        """Indices of the lines whose drawn width the barrier line `g` reaches across."""
        hit = self.tree.query(g, predicate="intersects")
        keep = []
        for i in hit:
            inside = shapely.intersection(g, self.corr[i])
            if shapely.length(inside) < MIN_INSIDE_M:
                continue
            for part in shapely.get_parts(inside):
                c = shapely.get_coordinates(part)
                if len(c) < 2:
                    continue
                span = float(np.hypot(*(c[-1] - c[0])))
                along = abs(
                    self.geoms[i].project(shapely.Point(c[-1])) - self.geoms[i].project(shapely.Point(c[0]))
                )
                if span >= MIN_INSIDE_M and along < ALONG_SHARE * span:
                    keep.append(i)
                    break
        return np.array(keep, dtype=np.int64)

    def hole(self, idx: np.ndarray, clear: float):
        """The area a barrier must leave free for these lines: their width plus `clear`."""
        return shapely.union_all(shapely.buffer(self.geoms[idx], self.half[idx] + clear))


def cut_walls(
    wl: pd.DataFrame, lines: pd.DataFrame, clear: float, min_piece: float
) -> tuple[pd.DataFrame, int]:
    """Wall lines (kind 4 rows of the packed lines) cut back where they reach across a ground line."""
    if not len(wl):
        return wl, 0
    gr = Ground(lines)
    rows, geoms, cuts = [], [], 0
    for i, g in enumerate(wl["geometry"].to_numpy()):
        hit = gr.across(g)
        if not len(hit):
            rows.append(i)
            geoms.append(g)
            continue
        cuts += len(hit)
        for part in shapely.get_parts(shapely.difference(g, gr.hole(hit, clear))):
            if part.geom_type == "LineString" and part.length >= min_piece:
                rows.append(i)
                geoms.append(part)
    out = wl.iloc[rows].copy()
    out["geometry"] = geoms
    return out.reset_index(drop=True), cuts
