"""Building entrances (user item 5): `entrances.json`, for the renderer (doors) and the simulation (where a
pedestrian enters a building). Everything lies on a drawn building outline (scene frame).

Sources, in priority order (a later candidate within DEDUPE_M of a kept one is dropped):
  osm     OSM `entrance=*` nodes within OSM_SNAP_M of an outline
  way     end points of footways, paths, steps and pedestrian streets that touch an outline (<= WAY_SNAP_M),
          and of service roads (vehicle entrances)
  spot    indoor activity spots of peds.bin (food, shop, school, office, church, transit stop)
          projected to the nearest outline within SPOT_SNAP_M
Kinds: 0 main, 1 shop, 2 service, 3 garage.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import shapely

from .peds_spots import CHURCH, FOOD, OFFICE, SCHOOL, SHOP, STOP

OSM_SNAP_M = 3.0
WAY_SNAP_M = 1.0
SPOT_SNAP_M = 15.0
DEDUPE_M = 2.0
CLEAR_M = 1.0  # no door where another building stands this near in front of it (it stuck out of its roof)
W_DEFAULT, W_MAIN = 1.6, 3.0
MAIN, SHOP_K, SERVICE, GARAGE = 0, 1, 2, 3
OSM_KIND = {"main": MAIN, "shop": SHOP_K, "service": SERVICE, "delivery": SERVICE, "garage": GARAGE,
            "parking": GARAGE}  # fmt: skip
SPOT_KIND = {FOOD: SHOP_K, SHOP: SHOP_K, SCHOOL: MAIN, OFFICE: MAIN, CHURCH: MAIN, STOP: MAIN}
SOURCES = ("osm", "way", "spot")
KINDS = ("main", "shop", "service", "garage")


@dataclass
class Candidates:
    xz: np.ndarray
    src: np.ndarray  # index into SOURCES
    kind: np.ndarray
    width: np.ndarray  # nan = default for the kind
    main: np.ndarray  # a main or church entrance (wide door)
    max_snap: np.ndarray


class Outlines:
    """Exterior rings of the footprints, for projecting points onto the nearest wall."""

    def __init__(self, foot: np.ndarray):
        parts, owner = shapely.get_parts(foot, return_index=True)
        ok = shapely.get_type_id(parts) == 3
        parts, owner = parts[ok], owner[ok]
        self.poly = parts
        self.owner = owner
        self.rings = shapely.get_exterior_ring(parts)
        self.tree = shapely.STRtree(self.rings)

    def built_up(self, xz: np.ndarray) -> np.ndarray:
        """Whether each point lies inside a building."""
        out = np.zeros(len(xz), dtype=bool)
        out[shapely.STRtree(self.poly).query(shapely.points(xz), predicate="within")[0]] = True
        return out

    def project(
        self, xz: np.ndarray, max_snap: np.ndarray
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        """For each point: (kept mask, foot point (n, 2), outward normal (n, 2), building row)."""
        n = len(xz)
        keep = np.zeros(n, dtype=bool)
        foot = np.zeros((n, 2))
        nrm = np.zeros((n, 2))
        row = np.full(n, -1)
        if not n:
            return keep, foot, nrm, row
        pts = shapely.points(xz)
        pi, ri = self.tree.query_nearest(pts, max_distance=float(max_snap.max()), all_matches=False)
        for i, r in zip(pi.tolist(), ri.tolist(), strict=True):
            ring = self.rings[r]
            d = float(shapely.distance(pts[i], ring))
            if d > max_snap[i]:
                continue
            s = float(shapely.line_locate_point(ring, pts[i]))
            f = shapely.line_interpolate_point(ring, s)
            a = shapely.line_interpolate_point(ring, max(s - 0.5, 0.0))
            b = shapely.line_interpolate_point(ring, min(s + 0.5, ring.length))
            tx, tz = b.x - a.x, b.y - a.y
            tl = math.hypot(tx, tz)
            if tl < 1e-6:
                continue
            nx, nz = tz / tl, -tx / tl
            if shapely.contains_xy(self.poly[r], f.x + 0.3 * nx, f.y + 0.3 * nz):
                nx, nz = -nx, -nz
            keep[i], foot[i], nrm[i], row[i] = True, (f.x, f.y), (nx, nz), self.owner[r]
        return keep, foot, nrm, row


def way_ends(geoms: np.ndarray) -> np.ndarray:
    """First and last vertex of every LineString, (2n, 2)."""
    parts = shapely.get_parts(geoms)
    parts = parts[shapely.get_type_id(parts) == 1]
    if not len(parts):
        return np.zeros((0, 2))
    first, last = shapely.get_point(parts, 0), shapely.get_point(parts, -1)
    return np.vstack(
        [
            np.column_stack([shapely.get_x(first), shapely.get_y(first)]),
            np.column_stack([shapely.get_x(last), shapely.get_y(last)]),
        ]
    )


def parse_width(v) -> float:
    try:
        w = float(str(v).replace("m", "").replace(",", ".").strip())
    except (TypeError, ValueError):
        return float("nan")
    return w if 0.4 <= w <= 12.0 else float("nan")


def dedupe(xz: np.ndarray, order: np.ndarray) -> np.ndarray:
    """Indices (in `order` order) kept so that no two kept points are within DEDUPE_M."""
    cell: dict[tuple[int, int], list[int]] = {}
    kept = []
    for i in order.tolist():
        cx, cz = int(xz[i, 0] // DEDUPE_M), int(xz[i, 1] // DEDUPE_M)
        close = False
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for j in cell.get((cx + dx, cz + dz), ()):
                    if math.hypot(xz[i, 0] - xz[j, 0], xz[i, 1] - xz[j, 1]) < DEDUPE_M:
                        close = True
                        break
                if close:
                    break
            if close:
                break
        if not close:
            kept.append(i)
            cell.setdefault((cx, cz), []).append(i)
    return np.array(kept, dtype=int)


def build(
    outlines: Outlines,
    osm_xz: np.ndarray,
    osm_tag: list[str],
    osm_width: list,
    osm_shop: np.ndarray,
    way_xz: np.ndarray,
    way_service: np.ndarray,
    spot_xz: np.ndarray,
    spot_kind: np.ndarray,
    ground,
) -> tuple[list[list[float]], dict]:
    """Entrances as [x, z, y, a, w, k] rows plus counters. `ground(xz)` gives the terrain height."""
    kinds, widths, mains = [], [], []
    for tag, w, shop in zip(osm_tag, osm_width, osm_shop.tolist(), strict=True):
        k = OSM_KIND.get(tag, SHOP_K if shop else MAIN)
        kinds.append(k)
        widths.append(parse_width(w))
        mains.append(tag == "main")
    wk = np.where(way_service, SERVICE, MAIN)
    sk = np.array([SPOT_KIND[int(k)] for k in spot_kind], dtype=int)
    xz = np.vstack([osm_xz.reshape(-1, 2), way_xz.reshape(-1, 2), spot_xz.reshape(-1, 2)])
    src = np.concatenate([np.zeros(len(osm_xz), int), np.ones(len(way_xz), int), np.full(len(spot_xz), 2)])
    kind = np.concatenate([np.array(kinds, dtype=int), wk, sk])
    width = np.concatenate([np.array(widths, dtype=float), np.full(len(way_xz) + len(spot_xz), np.nan)])
    main = np.concatenate([np.array(mains, dtype=bool), np.zeros(len(way_xz), bool), spot_kind == CHURCH])
    snap = np.concatenate(
        [
            np.full(len(osm_xz), OSM_SNAP_M),
            np.full(len(way_xz), WAY_SNAP_M),
            np.full(len(spot_xz), SPOT_SNAP_M),
        ]
    )
    keep, foot, nrm, _ = outlines.project(xz, snap)
    keep &= ~outlines.built_up(foot + CLEAR_M * nrm)
    idx = np.flatnonzero(keep)
    idx = idx[np.lexsort((np.arange(len(idx)), src[idx]))]  # priority by source, then input order
    sel = dedupe(foot, idx)
    gy = ground(foot[sel]) if len(sel) else np.zeros(0)
    w = np.where(np.isfinite(width[sel]), width[sel], np.where(main[sel], W_MAIN, W_DEFAULT))
    rows = [
        [
            round(float(foot[i, 0]), 2),
            round(float(foot[i, 1]), 2),
            round(float(y), 2),
            round(math.atan2(nrm[i, 1], nrm[i, 0]), 4),
            round(float(ww), 2),
            int(kind[i]),
        ]
        for i, y, ww in zip(sel.tolist(), gy.tolist(), w.tolist(), strict=True)
    ]
    counts = {
        "candidates": {SOURCES[s]: int((src == s).sum()) for s in range(3)},
        "entrances": len(rows),
        "by_source": {SOURCES[s]: int((src[sel] == s).sum()) for s in range(3)},
        "by_kind": {KINDS[k]: int((kind[sel] == k).sum()) for k in range(4)},
    }
    return rows, counts


def outside(rows: list[list[float]], openings: np.ndarray | None) -> tuple[list[list[float]], int]:
    """The rows whose door (centre x, z and width w) does not reach into an opening polygon."""
    if not rows or openings is None or not len(openings):
        return rows, 0
    R = np.asarray(rows, dtype=float)
    pts = shapely.points(R[:, 0], R[:, 1])
    hit, _ = shapely.STRtree(openings).query(pts, predicate="dwithin", distance=float(R[:, 4].max()) / 2)
    bad = np.zeros(len(rows), dtype=bool)
    for i in np.unique(hit).tolist():
        bad[i] = bool(shapely.dwithin(openings, pts[i], R[i, 4] / 2).any())
    return [r for r, b in zip(rows, bad.tolist(), strict=True) if not b], int(bad.sum())
