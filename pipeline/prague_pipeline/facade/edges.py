"""Edge roles of every footprint edge (EPSG:5514), for the facade shader and kits.

Roles (packed into tile section 3, docs/schemas.md):
  1 street    - faces a street or square: full facade (ground-floor type, ornament)
  2 courtyard - faces a block courtyard or a light well: plain windows
  3 open      - faces a garden, park or open lot: windows, plain ground floor
  4 party     - shared with a neighbour: blank wall. Where the neighbour is lower, the renderer
                shows the part above it as a blank fire wall (the exposed party walls of Žižkov).
A wall is a party wall when most of it lies within PARTY_TOL of another building. Otherwise a probe
PROBE_M outside the edge decides: street space (OSM ways, IPR road/pedestrian/parking land) means
street; inside another building or a hole of the block outline means courtyard; else open.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

STREET, COURTYARD, OPEN, PARTY = 1, 2, 3, 4
ROLE_NAMES = {STREET: "street", COURTYARD: "courtyard", OPEN: "open", PARTY: "party"}
PARTY_TOL = 0.35
PARTY_SHARE = 0.6
PROBE_M = 4.0
BLOCK_GAP_M = 1.5  # buildings closer than this form one block outline
SAMPLES = (0.15, 0.5, 0.85)


def segments(fp: np.ndarray) -> pd.DataFrame:
    """One row per footprint edge: building row, ring, edge index, endpoints, outward normal."""
    rows = []
    for b, geom in enumerate(fp):
        polys = getattr(geom, "geoms", [geom])
        ring_no = 0
        for poly in polys:
            poly = shapely.geometry.polygon.orient(poly, 1.0)  # exterior CCW, holes CW
            for ring in [poly.exterior, *poly.interiors]:
                c = np.asarray(ring.coords)[:-1]
                n = len(c)
                for i in range(n):
                    x0, y0 = c[i]
                    x1, y1 = c[(i + 1) % n]
                    rows.append((b, ring_no, i, x0, y0, x1, y1))
                ring_no += 1
    s = pd.DataFrame(rows, columns=["row", "ring", "edge", "x0", "y0", "x1", "y1"])
    dx, dy = s["x1"] - s["x0"], s["y1"] - s["y0"]
    s["length"] = np.hypot(dx, dy)
    ln = s["length"].where(s["length"] > 1e-6, 1.0)
    s["nx"], s["ny"] = dy / ln, -dx / ln  # right-hand normal = outward for CCW exterior / CW holes
    return s


def _covered(px: np.ndarray, py: np.ndarray, owner: np.ndarray, fp: np.ndarray, tree) -> np.ndarray:
    pts = shapely.points(px, py)
    pi, bi = tree.query(pts, predicate="dwithin", distance=PARTY_TOL)
    hit = np.zeros(len(pts), dtype=bool)
    other = bi != owner[pi]
    hit[pi[other]] = True
    return hit


def roles(seg: pd.DataFrame, fp: np.ndarray, street_space) -> np.ndarray:
    """Role per edge row of `seg` (see module docstring)."""
    tree = shapely.STRtree(fp)
    owner = seg["row"].to_numpy()
    x0, y0, x1, y1 = (seg[c].to_numpy() for c in ("x0", "y0", "x1", "y1"))
    nx, ny = seg["nx"].to_numpy(), seg["ny"].to_numpy()
    cover = np.zeros(len(seg))
    for t in SAMPLES:
        px = x0 + t * (x1 - x0) + 0.05 * nx
        py = y0 + t * (y1 - y0) + 0.05 * ny
        cover += _covered(px, py, owner, fp, tree)
    party = cover / len(SAMPLES) >= PARTY_SHARE

    mx, my = (x0 + x1) / 2 + PROBE_M * nx, (y0 + y1) / 2 + PROBE_M * ny
    probe = shapely.points(mx, my)
    in_street = (
        shapely.contains_xy(street_space, mx, my) if street_space is not None else np.zeros(len(seg), bool)
    )
    pi, bi = tree.query(probe, predicate="within")
    in_bld = np.zeros(len(seg), dtype=bool)
    in_bld[pi[bi != owner[pi]]] = True
    block = shapely.union_all(shapely.buffer(fp, BLOCK_GAP_M / 2)).buffer(-BLOCK_GAP_M / 2)
    holes = shapely.union_all(
        [shapely.Polygon(r) for g in getattr(block, "geoms", [block]) for r in g.interiors]
    )
    in_hole = shapely.contains_xy(holes, mx, my) if not holes.is_empty else np.zeros(len(seg), bool)

    out = np.full(len(seg), OPEN, dtype=np.uint8)
    out[in_hole | in_bld] = COURTYARD
    out[in_street & ~in_bld] = STREET
    out[party] = PARTY
    return out


def corner_flags(
    seg: pd.DataFrame, role: np.ndarray, min_deg: float = 45.0, max_deg: float = 135.0
) -> np.ndarray:
    """bit0: the edge starts at a street corner (the previous edge is a street edge at a 45–135° turn)."""
    out = np.zeros(len(seg), dtype=np.uint8)
    key = seg["row"].astype(str) + ":" + seg["ring"].astype(str)
    for _, idx in seg.groupby(key, sort=False).indices.items():
        n = len(idx)
        if n < 3:
            continue
        dx = (seg["x1"].to_numpy()[idx] - seg["x0"].to_numpy()[idx]) / np.maximum(
            seg["length"].to_numpy()[idx], 1e-6
        )
        dy = (seg["y1"].to_numpy()[idx] - seg["y0"].to_numpy()[idx]) / np.maximum(
            seg["length"].to_numpy()[idx], 1e-6
        )
        prev = np.roll(np.arange(n), 1)
        ang = np.degrees(np.arccos(np.clip(dx * dx[prev] + dy * dy[prev], -1, 1)))
        st = role[idx] == STREET
        corner = st & st[prev] & (ang >= min_deg) & (ang <= max_deg)
        out[idx[corner]] = 1
    return out
