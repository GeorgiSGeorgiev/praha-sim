"""Close the gaps between drawn tram track ways (user item 2).

OSM maps tram tracks as many short ways; at switches and where mappers split a track a few
decimetres to metres of rail are missing, which showed as breaks in the drawn track. A track end
that touches no other tram way is extended to the nearest other tram way within JOIN_M that lies
ahead of it (inside a cone around the end's direction), so a terminus beside a parallel track is
not bent sideways into it. Scene frame (metres).
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

KIND_RAIL, KIND_RAIL_TUNNEL = 1, 3
TRAM_CLASS = 2
JOIN_M = 3.0
PROBE_M = 8.0  # also counted (not joined): gaps up to this wide
TOUCH_M = 0.25  # an end this close to another way already joins it
CONE_DEG = 60.0
BACK_M = 0.3  # direction of an end: from the vertex at least this far back
END_SNAP_M = 0.6  # the target is another way's end point when its foot point is this close to one


def _out_dir(c: np.ndarray, end: int) -> np.ndarray | None:
    """Unit direction leaving the line at its first (0) or last (-1) vertex."""
    p = c[0] if end == 0 else c[-1]
    rest = c[1:] if end == 0 else c[-2::-1]
    for q in rest:
        d = p - q
        n = float(np.hypot(*d))
        if n >= BACK_M:
            return d / n
    return None


def join_gaps(lines: pd.DataFrame) -> tuple[pd.DataFrame, dict[str, int]]:
    """Returns the lines with gap-closing vertices added, and counters: tram ways, free ends before /
    after, gap ends (a free end with another tram way ahead within JOIN_M) before / after, joined."""
    kind, cls = lines["kind"].to_numpy(), lines["cls"].to_numpy()
    rows = np.flatnonzero(np.isin(kind, [KIND_RAIL, KIND_RAIL_TUNNEL]))  # targets: any track
    geoms = list(lines["geometry"].to_numpy()[rows])
    modifiable = (kind[rows] == KIND_RAIL) & (cls[rows] == TRAM_CLASS)  # ends moved: drawn tram ways
    n_tram = int(modifiable.sum())
    if len(rows) < 2:
        return lines, {"tram_ways": n_tram, "free_ends_before": 0, "free_ends_after": 0}
    tree = shapely.STRtree(np.array(geoms, dtype=object))
    cone = np.cos(np.radians(CONE_DEG))

    def survey(apply: bool) -> tuple[list[tuple[float, float]], int, int, int]:
        free: list[tuple[float, float]] = []
        gaps = far = joined = 0
        for i in np.flatnonzero(modifiable).tolist():
            for end in (0, -1):
                c = np.asarray(geoms[i].coords)
                pt = shapely.Point(c[0] if end == 0 else c[-1])
                near = [j for j in tree.query(pt, predicate="dwithin", distance=PROBE_M) if j != i]
                if any(shapely.distance(pt, geoms[j]) <= TOUCH_M for j in near):
                    continue
                free.append((round(pt.x, 1), round(pt.y, 1)))
                u = _out_dir(c, end)
                best: tuple[float, np.ndarray] | None = None
                for j in near:
                    other = geoms[j]
                    q = shapely.line_interpolate_point(other, shapely.line_locate_point(other, pt))
                    for e in (shapely.get_point(other, 0), shapely.get_point(other, -1)):
                        if shapely.distance(q, e) <= END_SNAP_M:
                            q = e
                            break
                    v = np.array([q.x - pt.x, q.y - pt.y])
                    n = float(np.hypot(*v))
                    if n <= TOUCH_M or u is None or float(u @ v) / n < cone:
                        continue
                    if best is None or n < best[0]:
                        best = (n, np.array([q.x, q.y]))
                if best is None:
                    continue
                if best[0] > JOIN_M:
                    far += 1
                    continue
                gaps += 1
                if apply:
                    new = np.vstack([best[1], c]) if end == 0 else np.vstack([c, best[1]])
                    geoms[i] = shapely.linestrings(new)
                    joined += 1
        return free, gaps, far, joined

    free0, g0, far0, _ = survey(False)
    _, _, _, joined = survey(True)
    free1, g1, _, _ = survey(False)
    out = lines.copy()
    arr = out["geometry"].to_numpy().copy()
    arr[rows] = np.array(geoms, dtype=object)
    out["geometry"] = arr
    return out, {
        "tram_ways": n_tram,
        "free_ends_before": len(free0),
        "free_ends_after": len(free1),
        "gap_ends_before": g0,
        "gap_ends_after": g1,
        "gap_ends_3_to_8m": far0,
        "joined": joined,
        "free_ends_after_xz": sorted(free1)[:40],
    }
