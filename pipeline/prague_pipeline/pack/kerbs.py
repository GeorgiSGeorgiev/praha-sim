"""kerbs.json: what stands beside the kerbs where cars park: house walls, garden and retaining walls, tree
trunks. A parking space whose car would stand in one is not used (web: sim/traffic/kerb-clear.ts; user
2026-12-24: cars parked inside a church and inside trees)."""

from __future__ import annotations

import json

import numpy as np
import shapely

LANE_M = 3.2  # web: sim/traffic/link-geometry.ts LANE_W
REACH_M = 3.4  # from the edge of the lanes: the parked car's far side, a trunk and a margin
SIMPLE_M = 0.1
VERSION = 1


def bands(geoms: np.ndarray, lanes_f: np.ndarray, lanes_b: np.ndarray, skip: np.ndarray) -> np.ndarray:
    """The street with its parking strips, per edge kept."""
    side = np.where(lanes_b == 0, lanes_f * LANE_M / 2, np.maximum(lanes_f, lanes_b) * LANE_M)
    return shapely.buffer(geoms[~skip], side[~skip] + REACH_M, cap_style="flat")


def _near(things: np.ndarray, strip: np.ndarray) -> list[np.ndarray]:
    """The pieces of lines `things` inside the strips."""
    if not len(things) or not len(strip):
        return []
    i, j = shapely.STRtree(strip).query(things, predicate="intersects")
    out = []
    for k in np.unique(i):
        part = shapely.intersection(things[k], shapely.union_all(strip[j[i == k]]))
        for g in shapely.get_parts(shapely.line_merge(part)):
            if g.geom_type == "LineString" and g.length > 0.05:
                out.append(shapely.get_coordinates(shapely.simplify(g, SIMPLE_M)))
    return out


def build(strip: np.ndarray, foot: np.ndarray, walls: np.ndarray, trees: np.ndarray) -> tuple[bytes, dict]:
    """`foot`: house outlines; `walls`: (n, 4) segments; `trees`: (n, 2) trunks; scene metres."""
    ring = shapely.boundary(foot) if len(foot) else np.empty(0, dtype=object)
    own = shapely.linestrings(walls.reshape(-1, 2, 2)) if len(walls) else np.empty(0, dtype=object)
    lines = _near(np.asarray(ring, dtype=object), strip)
    n_house = len(lines)
    lines += _near(np.asarray(own, dtype=object), strip)
    rows = []
    for c in lines:
        q = np.rint(c * 10).astype(int)
        rows.append([*q[0].tolist(), *np.diff(q, axis=0).ravel().tolist()])
    keep = np.empty((0, 2))
    if len(trees) and len(strip):
        pts = shapely.points(trees)
        keep = trees[np.unique(shapely.STRtree(strip).query(pts, predicate="intersects")[0])]
    doc = {"version": VERSION, "walls": rows, "trees": np.rint(keep * 10).astype(int).ravel().tolist()}
    data = json.dumps(doc, separators=(",", ":")).encode()
    return data, {"houses": n_house, "walls": len(lines) - n_house, "trees": len(keep), "bytes": len(data)}
