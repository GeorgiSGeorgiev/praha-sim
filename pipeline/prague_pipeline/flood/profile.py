"""Water-surface elevation (WSE) of the Vltava along its chainage, per discharge.

Method (docs/schemas.md, "12_flood"): the official Q5, Q20, Q50 and Q100 flood lines (IPR, 2009 maps) end
where the water meets dry ground, so the terrain height along such an edge is the water-surface height
there. The edges are sampled every 5 m, the ones that run along a bank wall, an embankment or a barrier
are dropped (the terrain steps up beside them), and the median per station gives a profile that is
filled, smoothed and made monotone (falling downstream, rising with discharge). Between the four
scenario discharges the stage follows the Chuchle gauge's shape, beyond them its slope (an estimate).
"""

from __future__ import annotations

import numpy as np
import shapely

STATION_M = 100.0
SAMPLE_M = 5.0
NORMAL_OFFSET_M = 6.0  # the terrain is read this far to each side of the line
MAX_RISE_M = (-0.2, 1.0)  # terrain rise from the wet side to the dry side over 2 x offset
BANK_CLEARANCE_M = 15.0  # no edge point this close to the river's water polygon
BARRIER_CLEARANCE_M = 25.0
WINDOW_STATIONS = 1  # a point serves its own station and this many each side
MIN_POINTS = 4
SMOOTH_STATIONS = 7
MIN_STEP_M = 0.10  # least rise of the water surface from one scenario to the next

# ČHMÚ Praha-Chuchle: (discharge m3/s, stage cm). Flood-activity levels 1-4 (SPA, 2026 metadata) and
# the 2002 peak (782 cm at 5160 m3/s). Linear in between, last / first slope beyond (an estimate).
GAUGE = ((450.0, 128.0), (1000.0, 224.0), (1500.0, 306.0), (3150.0, 561.0), (5160.0, 782.0))


def gauge_stage_m(q: np.ndarray | float) -> np.ndarray:
    qs = np.array([g[0] for g in GAUGE])
    hs = np.array([g[1] for g in GAUGE]) / 100.0
    q = np.asarray(q, dtype=float)
    out = np.interp(q, qs, hs)
    lo = (hs[1] - hs[0]) / (qs[1] - qs[0])
    hi = (hs[-1] - hs[-2]) / (qs[-1] - qs[-2])
    out = np.where(q < qs[0], hs[0] + (q - qs[0]) * lo, out)
    return np.where(q > qs[-1], hs[-1] + (q - qs[-1]) * hi, out)


def stations(centreline: shapely.LineString, step: float = STATION_M) -> tuple[np.ndarray, np.ndarray]:
    """(chainage m, xy) of the stations every `step` metres from the line's start (upstream) end."""
    s = np.arange(0.0, centreline.length + 1e-6, step)
    return s, shapely.get_coordinates(shapely.line_interpolate_point(centreline, s))


def boundary_points(
    zone, dem, bank: shapely.Geometry | None, barriers: shapely.Geometry | None
) -> tuple[np.ndarray, np.ndarray]:
    """Terrain heights along a flood zone's edge where it meets dry ground: (xy (n, 2), height (n,)).

    `dem` has `sample(e, n)`. Edge points are dropped where the terrain is missing, where it rises more
    than MAX_RISE_M from the wet to the dry side (a wall or an embankment holds the water, the edge is
    not a shoreline of the flood), near the river's own water polygon and near barrier lines."""
    zone = shapely.make_valid(zone)
    pts, tang = [], []
    for poly in shapely.get_parts(zone):
        if poly.geom_type != "Polygon":
            continue
        poly = shapely.geometry.polygon.orient(poly, 1.0)  # exterior counter-clockwise: wet side on the left
        for ring in [poly.exterior, *poly.interiors]:
            ring = shapely.segmentize(ring, SAMPLE_M)
            xy = shapely.get_coordinates(ring)[:-1]
            if len(xy) < 3:
                continue
            nxt = np.roll(xy, -1, axis=0)
            prv = np.roll(xy, 1, axis=0)
            pts.append(xy)
            tang.append(nxt - prv)
    if not pts:
        return np.empty((0, 2)), np.empty(0)
    xy, t = np.vstack(pts), np.vstack(tang)
    t /= np.maximum(np.hypot(t[:, 0], t[:, 1]), 1e-9)[:, None]
    left = np.column_stack([-t[:, 1], t[:, 0]])
    h0 = dem.sample(xy[:, 0], xy[:, 1])
    wet = xy + NORMAL_OFFSET_M * left
    dry = xy - NORMAL_OFFSET_M * left
    h_wet, h_dry = dem.sample(wet[:, 0], wet[:, 1]), dem.sample(dry[:, 0], dry[:, 1])
    rise = h_dry - h_wet
    keep = np.isfinite(h0) & np.isfinite(rise) & (rise >= MAX_RISE_M[0]) & (rise <= MAX_RISE_M[1])
    keep &= ~_near(xy, bank, BANK_CLEARANCE_M)
    keep &= ~_near(xy, barriers, BARRIER_CLEARANCE_M)
    return xy[keep], h0[keep]


def _near(xy: np.ndarray, geom, dist: float) -> np.ndarray:
    if geom is None or geom.is_empty or not len(xy):
        return np.zeros(len(xy), dtype=bool)
    return shapely.dwithin(shapely.points(xy), geom, dist)


def station_medians(
    chain: np.ndarray,
    height: np.ndarray,
    count: int,
    window: int = WINDOW_STATIONS,
    min_points: int = MIN_POINTS,
) -> tuple[np.ndarray, np.ndarray]:
    """Median height per station from the points whose chainage falls within `window` stations of it;
    NaN where fewer than `min_points` points. Returns (values, point counts). `chain` is in stations."""
    out = np.full(count, np.nan)
    n = np.zeros(count, dtype=int)
    idx = np.rint(chain).astype(int)
    for c in range(count):
        sel = np.abs(idx - c) <= window
        n[c] = int(sel.sum())
        if n[c] >= min_points:
            out[c] = float(np.median(height[sel]))
    return out, n


def fill_gaps(wse: np.ndarray) -> np.ndarray:
    """(scenarios, stations) -> NaN stations estimated from the other scenarios (their median offset to
    this one, over stations both have), then the remaining gaps linearly along the chainage."""
    k_n, c_n = wse.shape
    out = wse.copy()
    for k in range(k_n):
        miss = np.isnan(wse[k])
        if not miss.any():
            continue
        est = []
        for j in range(k_n):
            both = ~np.isnan(wse[k]) & ~np.isnan(wse[j])
            if j == k or both.sum() < 3:
                continue
            est.append(wse[j] + float(np.median(wse[k][both] - wse[j][both])))
        if est:
            with np.errstate(all="ignore"):
                mean = np.nanmean(np.vstack(est), axis=0)
            out[k, miss] = mean[miss]
    for k in range(k_n):
        ok = ~np.isnan(out[k])
        if ok.any() and not ok.all():
            out[k] = np.interp(np.arange(c_n), np.flatnonzero(ok), out[k][ok])
    return out


def smooth(v: np.ndarray, width: int = SMOOTH_STATIONS) -> np.ndarray:
    """Moving average over `width` stations (shrinking at the ends)."""
    half = width // 2
    out = np.empty_like(v)
    for i in range(len(v)):
        out[i] = v[max(0, i - half) : i + half + 1].mean()
    return out


def non_increasing(v: np.ndarray) -> np.ndarray:
    """Least-squares fit that never rises along the array (pool adjacent violators)."""
    blocks: list[list[float]] = []  # [mean, count]
    for x in v:
        blocks.append([float(x), 1])
        while len(blocks) > 1 and blocks[-2][0] < blocks[-1][0]:
            m2, n2 = blocks.pop()
            m1, n1 = blocks.pop()
            blocks.append([(m1 * n1 + m2 * n2) / (n1 + n2), n1 + n2])
    return np.repeat([b[0] for b in blocks], [b[1] for b in blocks])


def profile(wse: np.ndarray, min_step: float = MIN_STEP_M) -> np.ndarray:
    """Scenario profiles (ascending discharge, (K, C)) -> filled, smoothed, falling downstream and
    rising by at least `min_step` from one scenario to the next at every station."""
    out = fill_gaps(wse)
    for k in range(len(out)):
        out[k] = non_increasing(smooth(out[k]))
    for k in range(1, len(out)):
        out[k] = np.maximum(out[k], out[k - 1] + min_step)  # the max of two falling profiles still falls
    return out


def wse_at(q: float, anchor_q: np.ndarray, anchor_wse: np.ndarray) -> np.ndarray:
    """Water surface per station at discharge `q`. Between anchors the gauge's stage curve sets the
    shape (the fraction of the rise), beyond the first and last anchor the gauge's rise is added."""
    r = gauge_stage_m
    if q <= anchor_q[0]:
        return anchor_wse[0] + (r(q) - r(anchor_q[0]))
    if q >= anchor_q[-1]:
        return anchor_wse[-1] + (r(q) - r(anchor_q[-1]))
    k = int(np.searchsorted(anchor_q, q, side="right") - 1)
    f = (r(q) - r(anchor_q[k])) / (r(anchor_q[k + 1]) - r(anchor_q[k]))
    return anchor_wse[k] + f * (anchor_wse[k + 1] - anchor_wse[k])


def ladder(steps: list[float], anchor_q: np.ndarray, anchor_wse: np.ndarray) -> np.ndarray:
    """(S, C) water surface for the discharge ladder."""
    return np.vstack([wse_at(q, anchor_q, anchor_wse) for q in steps])
