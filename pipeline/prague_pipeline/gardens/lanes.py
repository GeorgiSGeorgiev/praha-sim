"""Lines painted between the lanes of the main streets. No open data says where the paint is: the lanes
are the network's (06_roads), the lines follow the usual Czech marking (V 1a, V 2a) and are estimates."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..context import Context
from ..io import read_layer
from ..pack.frame import to_scene
from .access import substring

MAIN = ("primary", "secondary", "tertiary")
LINE_W = 0.125
DASH_M, GAP_M = 3.0, 6.0
CLEAR_M = 9.0  # the lines end this far before a junction
LANE_MIN_M = 2.7  # narrower lanes have no paint between them


def offsets(fwd: int, bwd: int, width: float) -> list[tuple[float, bool]]:
    """Lines of a street seen along it, metres right of its middle: (offset, solid). Traffic keeps right."""
    n = fwd + bwd
    if n < 2 or width / n < LANE_MIN_M:
        return []
    return [(-width / 2 + width * i / n, n > 2 and i == bwd and bwd > 0) for i in range(1, n)]


def dashes(line, solid: bool, start: float, end: float) -> list:
    out = []
    if solid:
        return [line_] if (line_ := substring(line, start, line.length - end)) is not None else []
    s = start
    while s + DASH_M <= line.length - end:
        out.append(substring(line, s, s + DASH_M))
        s += DASH_M + GAP_M
    return out


def painted(ctx: Context, crossings: np.ndarray) -> np.ndarray:
    """The lines as thin polygons (scene metres); none under the zebras of `crossings` (points)."""
    f = ctx.paths.build("06_roads") / "roads.gpkg"
    e = read_layer(f, "edges").reset_index(drop=True)
    ends = pd.concat([e["u"], e["v"]]).value_counts()
    use = e["highway"].isin(MAIN) & ~e["bridge"].astype(bool) & ~e["tunnel"].astype(bool)
    e = e[use & ~e["tram"].astype(bool)]
    geom = to_scene(e.geometry.to_numpy())
    lines = []
    one = e["oneway"].to_numpy(int) == 1
    for g, fwd, bwd, w, u, v in zip(
        geom, e["lanes_fwd"], np.where(one, 0, e["lanes_bwd"]), e["width_m"], e["u"], e["v"], strict=True
    ):
        if g.geom_type != "LineString":
            continue
        a, b = (CLEAR_M if ends[k] > 2 else DASH_M / 2 + GAP_M / 2 for k in (u, v))
        for off, solid in offsets(int(fwd), int(bwd), float(w)):
            # (z runs south, so shapely's left is the driver's right)
            side = shapely.offset_curve(g, off) if abs(off) > 0.05 else g
            if side.geom_type == "LineString" and side.length > a + b + DASH_M:
                lines += dashes(side, solid, a, b)
    lines = np.array(lines, dtype=object)
    if len(crossings) and len(lines):
        keep = np.ones(len(lines), bool)
        keep[shapely.STRtree(crossings).query(lines, predicate="dwithin", distance=3.5)[0]] = False
        lines = lines[keep]
    return shapely.buffer(lines, LINE_W / 2, cap_style="flat", join_style="mitre")
