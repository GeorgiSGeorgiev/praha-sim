"""Bridge decks on the real structure: IPR's 3D bridge model ("Mosty 3D", CC BY 4.0) and decks inside decks.

DMR 4G is bare earth, so a deck's height used to come only from its land ends (lines.BridgeHeights:
inverse distance between them). IPR models every Prague bridge as 3D faces (stereophotogrammetry,
about 0.5 m), so where a deck line crosses those faces it gets their height:

- sample the line every SAMPLE_M; at each sample take the near-level IPR faces under it and keep the
  highest one within [estimate - BELOW_M, estimate + ABOVE_M] of the land-end estimate (the deck top,
  not its underside, a lower bridge or a parapet);
- the correction (IPR - estimate) is smoothed and pinned to 0 at the group's land ends, so the deck
  still meets the road graded on the ground; between and beyond samples it is interpolated.

A deck of a lower OSM layer lying inside a higher deck (Metro C inside the Nusle bridge box girder) is
"hung" from it: its height is the host deck's minus HUNG_DROP_M, as long as it is at least HUNG_MIN_LEN_M
long and its own land-end estimate is within HUNG_MAX_GAP_M of the host (a footbridge on the valley floor
under a viaduct is not hung). Hung decks get no building lifts, caps or clearance of their own.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import pyogrio
import shapely

from ..terrain import Grid
from . import lines as ln
from .frame import to_scene
from .terrain_tiles import sample_dem

SAMPLE_M = 5.0
BELOW_M = 8.0  # IPR deck this far below the land-end estimate is still this deck (a sagging estimate)
ABOVE_M = 6.0  # ...and this far above (arched decks, a hump over a building)
# Over the river the land-end estimate sags between low quays: Charles Bridge's deck (198 m) lay
# above the window mid-span and the pier footings on the water (185 m) inside it, so the deck sank
# to the river (user report 2026-12-04). Over water a deck face must stand this far above the
# water surface (the DEM there), and the window reaches up to the water + RIVER_DECK_M (river
# bridges in Prague stand 8-14 m over the water; statue pedestals and towers on them are higher).
MIN_ABOVE_WATER_M = 1.5
RIVER_DECK_M = 14.0
MAX_SLOPE = 0.25  # faces steeper than this (rise per metre) are walls or ramps, not a deck top
MIN_FACE_WIDTH_M = 1.2  # narrower level faces are parapet or kerb tops
MIN_HITS = 3
MIN_COVER = 0.2  # share of a line's samples that must hit the model for a correction
END_TAPER_M = 15.0  # the correction fades to nothing over this distance to a pinned land end
SMOOTH_N = 5  # running median over this many hit samples (a lamp post or a joint face)
HUNG_DROP_M = 6.5  # estimate: rail level under the road in the Nusle bridge (tube ~6.5 m, cs.wikipedia)
HUNG_INSIDE = 0.8  # share of the lower deck's length inside the host deck
HUNG_MAX_GAP_M = 12.0
HUNG_MIN_LEN_M = 60.0  # shorter lower-layer pieces are ramp stubs at a deck's end, not a deck inside it


class Surface:
    """Near-level IPR bridge faces in the scene frame, each with its plane y = a + b x + c z."""

    def __init__(self, polys: np.ndarray, planes: np.ndarray, typ: np.ndarray | None = None):
        self.polys = polys
        self.planes = planes
        self.typ = typ
        self.tree = shapely.STRtree(polys) if len(polys) else None

    def __len__(self) -> int:
        return len(self.polys)

    def candidates(self, xz: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """(point index, height) of every face over each point."""
        if self.tree is None or not len(xz):
            return np.zeros(0, dtype=np.int64), np.zeros(0)
        pi, fi = self.tree.query(shapely.points(xz), predicate="within")
        a, b, c = self.planes[fi].T
        return pi, a + b * xz[pi, 0] + c * xz[pi, 1]


def faces_to_surface(faces3d: np.ndarray, typ: np.ndarray | None = None) -> Surface:
    """Scene-frame PolygonZ faces -> Surface (level and wide enough faces only)."""
    if not len(faces3d):
        return Surface(np.zeros(0, dtype=object), np.zeros((0, 3)))
    coords, idx = shapely.get_coordinates(faces3d, include_z=True, return_index=True)
    keep, planes = [], []
    starts = np.searchsorted(idx, np.arange(len(faces3d)))
    ends = np.searchsorted(idx, np.arange(len(faces3d)), side="right")
    for i, (s, e) in enumerate(zip(starts, ends, strict=True)):
        c = coords[s:e]
        if len(c) < 4 or not np.isfinite(c).all():
            continue
        A = np.column_stack([np.ones(len(c)), c[:, 0], c[:, 1]])
        coef, *_ = np.linalg.lstsq(A, c[:, 2], rcond=None)
        if np.hypot(coef[1], coef[2]) > MAX_SLOPE:
            continue
        if np.abs(A @ coef - c[:, 2]).max() > 0.5:  # not one plane (a vertical wall seen edge-on)
            continue
        keep.append(i)
        planes.append(coef)
    polys = shapely.force_2d(faces3d[keep]) if keep else np.zeros(0, dtype=object)
    polys = shapely.make_valid(polys) if len(keep) else polys
    if len(keep):
        rect = shapely.minimum_rotated_rectangle(polys)
        rc = shapely.get_coordinates(rect, return_index=True)
        widths = []
        for k in range(len(polys)):
            p = rc[0][rc[1] == k]
            if len(p) < 4:
                widths.append(0.0)
                continue
            e1, e2 = np.hypot(*(p[1] - p[0])), np.hypot(*(p[2] - p[1]))
            widths.append(min(e1, e2))
        wide = np.array(widths) >= MIN_FACE_WIDTH_M
        polys = polys[wide]
        planes = np.array(planes)[wide]
        keep = np.array(keep)[wide]
    return Surface(
        polys, np.asarray(planes).reshape(-1, 3), typ[keep] if typ is not None and len(keep) else None
    )


def read_surface(path: Path, bbox_5514: tuple[float, float, float, float]) -> tuple[Surface, dict]:
    """IPR Mosty 3D faces in the bbox, in the scene frame."""
    df = pyogrio.read_dataframe(
        f"/vsizip/{path.as_posix()}/mosty.shp", bbox=bbox_5514, columns=["TYP", "ID_BUD"]
    )
    typ = df["TYP"].astype(str).to_numpy()
    counts = {
        "faces_in_area": len(df),
        "bridges_in_area": int(df["ID_BUD"].nunique()),
        "faces_by_type": {str(k): int(v) for k, v in pd.Series(typ).value_counts().items()},
    }
    surf = faces_to_surface(to_scene(df.geometry.to_numpy(), three_d=True), typ)
    counts["level_faces_used"] = len(surf)
    return surf, counts


def _running_median(v: np.ndarray, n: int) -> np.ndarray:
    if len(v) < n:
        return v
    pad = np.pad(v, n // 2, mode="edge")
    win = np.lib.stride_tricks.sliding_window_view(pad, n)
    return np.median(win, axis=1)


def river_groups(lines: pd.DataFrame, bh: ln.BridgeHeights, water: np.ndarray | None) -> set[int]:
    """Bridge groups with a member line crossing `water` (polygons, scene frame): river bridges."""
    if water is None or not len(water):
        return set()
    rows = np.flatnonzero(lines["bridge"].to_numpy(dtype=bool) & (bh.group >= 0))
    _, hit = shapely.STRtree(lines["geometry"].to_numpy()[rows]).query(water, predicate="intersects")
    return {int(g) for g in bh.group[rows[np.unique(hit)]]}


def deck_at(
    surf: Surface,
    xz: np.ndarray,
    est: np.ndarray,
    water: np.ndarray | None = None,
    dem: Grid | None = None,
    river: bool = False,
) -> np.ndarray:
    """Per point the IPR deck top nearest above the estimate's window, NaN where none. On a `river`
    bridge (needs the `dem`) the window reaches up to RIVER_DECK_M over the ground or water under
    each point (the islands and quays it crosses too); over `water` (polygons, scene frame) faces
    on the water line (pier footings, cutwaters) are not the deck."""
    out = np.full(len(xz), np.nan)
    pi, h = surf.candidates(xz)
    lo, hi = est - BELOW_M, est + ABOVE_M
    if river and dem is not None:
        level = sample_dem(dem, xz[:, 0], xz[:, 1])
        hi = np.maximum(hi, level + RIVER_DECK_M)
        if water is not None and len(water):
            wet = np.zeros(len(xz), dtype=bool)
            _, wi = shapely.STRtree(shapely.points(xz)).query(water, predicate="contains")
            wet[wi] = True
            lo = np.where(wet, np.maximum(lo, level + MIN_ABOVE_WATER_M), lo)
    ok = (h >= lo[pi]) & (h <= hi[pi])
    pi, h = pi[ok], h[ok]
    if len(pi):
        order = np.lexsort((h, pi))  # by point, highest last
        last = np.r_[pi[order][1:] != pi[order][:-1], True]
        out[pi[order][last]] = h[order][last]
    return out


def fit_decks(
    lines: pd.DataFrame, bh: ln.BridgeHeights, dem: Grid, surf: Surface, water: np.ndarray | None = None
) -> dict:
    """Fill bh.fit for bridge lines the IPR model covers (not slab groups, not hung decks)."""
    counts = {"decks_fitted": 0, "decks_without_model": 0, "fit_mean_abs_m": 0.0, "fit_max_abs_m": 0.0}
    if not len(surf):
        return counts
    geoms = lines["geometry"].to_numpy()
    rows = np.flatnonzero(lines["bridge"].to_numpy(dtype=bool) & (bh.group >= 0))
    if "deck_drop" in lines:
        rows = rows[~lines["deck_drop"].to_numpy(dtype=bool)[rows]]
    total, n_abs = 0.0, 0
    big: list[tuple[float, int, int, float]] = []
    rivers = river_groups(lines, bh, water)
    counts["river_groups"] = len(rivers)
    for row in rows.tolist():
        gid = int(bh.group[row])
        if gid in bh.planes or row in bh.hung:
            continue
        g = geoms[row]
        n = max(int(np.ceil(g.length / SAMPLE_M)), 1)
        s = np.linspace(0.0, g.length, n + 1)
        p = shapely.line_interpolate_point(g, s)
        xz = np.column_stack([shapely.get_x(p), shapely.get_y(p)])
        est = bh.heights(row, xz, dem, lift=False)
        ipr = deck_at(surf, xz, est, water, dem, gid in rivers)
        hit = np.isfinite(ipr)
        if hit.sum() < MIN_HITS or hit.mean() < MIN_COVER:
            counts["decks_without_model"] += 1
            continue
        d = _running_median(ipr[hit] - est[hit], SMOOTH_N)
        hs = s[hit]
        pins = []
        # pinned to the land ends: the deck meets the graded road there. The correction fades to 0
        # over END_TAPER_M (a sample at the end itself used to sort before the pin and win, and the
        # Čechův most deck ended 1.3 m above its junction, user 2026-12-07)
        ends = bh.ends[gid][0]
        for k, sv in ((0, 0.0), (-1, float(g.length))):
            c = np.asarray(g.coords[k])[:2]
            if len(ends) and np.hypot(*(ends - c).T).min() < 0.2:
                d = d * np.clip(np.abs(hs - sv) / END_TAPER_M, 0.0, 1.0)
                pins.append(sv)
        anchor_s, anchor_d = list(hs) + pins, list(d) + [0.0] * len(pins)
        order = np.argsort(anchor_s, kind="stable")
        bh.fit[row] = (g, np.asarray(anchor_s)[order], np.asarray(anchor_d)[order])
        counts["decks_fitted"] += 1
        total += float(np.abs(d).sum())
        n_abs += len(d)
        counts["fit_max_abs_m"] = max(counts["fit_max_abs_m"], round(float(np.abs(d).max()), 2))
        big.append(
            (
                float(np.abs(d).max()),
                round(float(xz[0, 0])),
                round(float(xz[0, 1])),
                round(float(d.mean()), 1),
            )
        )
    counts["fit_mean_abs_m"] = round(total / max(n_abs, 1), 2)
    # the largest corrections: [x, z of the line start, mean correction m]
    counts["fit_largest_x_z_mean"] = [list(b[1:]) for b in sorted(big, reverse=True)[:12]]
    return counts


def hang_decks(lines: pd.DataFrame, bh: ln.BridgeHeights, dem: Grid) -> dict:
    """Fill bh.hung: lower-layer decks lying inside a higher deck (before fit_decks)."""
    counts = {"hung_decks": 0, "hung_skipped_far_below": 0}
    if "layer" not in lines:
        return counts
    geoms = lines["geometry"].to_numpy()
    width = lines["width_m"].to_numpy(dtype=float)
    layer = lines["layer"].to_numpy()
    rows = np.flatnonzero(lines["bridge"].to_numpy(dtype=bool) & (bh.group >= 0))
    if "deck_drop" in lines:
        rows = rows[~lines["deck_drop"].to_numpy(dtype=bool)[rows]]
    if len(rows) < 2:
        return counts
    pads = shapely.buffer(geoms[rows], width[rows] / 2 + 0.5, cap_style="flat")
    tree = shapely.STRtree(pads)
    for row in rows.tolist():
        g = geoms[row]
        if g.length < HUNG_MIN_LEN_M:
            continue
        best, share = -1, 0.0
        for j in tree.query(g, predicate="intersects").tolist():
            host = int(rows[j])
            if host == row or layer[host] <= layer[row] or width[host] <= width[row]:
                continue
            inside = float(shapely.intersection(g, pads[j]).length) / max(g.length, 1e-9)
            if inside > share:
                best, share = host, inside
        if best < 0 or share < HUNG_INSIDE:
            continue
        mid = np.array([[g.interpolate(0.5, normalized=True).x, g.interpolate(0.5, normalized=True).y]])
        own = float(bh.heights(row, mid, dem, lift=False)[0])
        top = float(bh.heights(best, mid, dem, lift=False)[0])
        if abs(top - own) > HUNG_MAX_GAP_M:
            counts["hung_skipped_far_below"] += 1
            continue
        bh.hung[row] = (best, HUNG_DROP_M)
        counts["hung_decks"] += 1
        # where: [x, z, kind, own layer, host layer, length m]
        counts.setdefault("hung_x_z_kind_layers_len", []).append(
            [
                round(mid[0, 0]),
                round(mid[0, 1]),
                int(lines["kind"].iat[row]),
                int(layer[row]),
                int(layer[best]),
                round(g.length),
            ]
        )
    # a host must not itself be hung (no chains)
    for row in [r for r, (h, _) in bh.hung.items() if h in bh.hung]:
        del bh.hung[row]
    return counts
