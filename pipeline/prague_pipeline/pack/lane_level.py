"""Lanes that run beside a retaining wall or a quay: a street's line lies on the street, but a lane beside it
may lie over the wall's edge on the drawn ground, and cars fell metres down there and came up again (user
2026-12-24). Where a lane's ground differs from the street's own by more than SLIP_M, the street's vertices
get its height, so the vehicles keep to it (web: sim/traffic/link-geometry.ts)."""

from __future__ import annotations

import numpy as np

from .sim_heights import DRAPE, H_OFFSET_M, V_LEVEL, V_UNDER, to_u16

LANE_M = 3.2
SAMPLE_M = 2.0
SLIP_M = 0.9  # a cambered or sloping street differs less from lane to lane
ROOM_M = 6.0  # the heights reach this far to either side of the place
LIFT_M = 0.25  # the drawn street over the ground (web: render/surface.ts ROAD_LIFT)
EASE_M = 10.0  # from a bridge's height at one end of a piece to the street's own
STEP_M = 0.6  # ... and where the street's own line crosses a step, its height is taken from beside it


def _calm(s: np.ndarray, g: np.ndarray, cum: np.ndarray, known: np.ndarray) -> np.ndarray:
    """The street's own height: over a step in the drawn ground a line between the ground beside it.

    Where the street has heights already (`known` at `cum`, NaN: none; over the ground, as a bridge) they
    hold, also from a step on to the bridge's end: the street does not go down the quay wall just before it
    (a dip of 5 m at Palackého most, -532, 1608; 2026-12-24)."""
    jump = np.flatnonzero(np.abs(np.diff(g)) > STEP_M)
    has = np.isfinite(known)
    if not len(jump) and not has.any():
        return g
    ok = np.ones(len(g), dtype=bool)
    for j in jump:
        ok[max(j - 1, 0) : j + 3] = False
    ok[[0, -1]] = True
    a = np.clip(np.searchsorted(cum, s, side="right") - 1, 0, len(cum) - 2)
    ok &= ~(has[a] & has[a + 1])  # between two known heights
    under = np.interp(cum, s, g)
    for v in np.flatnonzero(has & (np.abs(known - under) > STEP_M)):
        c = cum[v]
        before, after = s[jump + 1], s[jump]
        # to the step beside it, else eased to the ground
        lo = max(before[before <= c][-1:].max(initial=-np.inf), c - EASE_M)
        hi = min(after[after >= c][:1].min(initial=np.inf), c + EASE_M)
        ok &= ~((s >= lo) & (s <= hi))
    t, y = np.r_[s[ok], cum[has]], np.r_[g[ok], known[has]]
    o = np.argsort(t, kind="stable")
    return np.interp(s, t[o], y[o])


def level(polys: list, ys: list, vfs: list, lanes: np.ndarray, tunnel: np.ndarray, ground) -> dict:
    """In place: heights (and vertices to carry them) on the draped edges with a lane over an edge."""
    where, xs, zs, rows = [], [], [], []
    at = 0
    for k, p in enumerate(polys):
        if tunnel[k] or not (ys[k] == DRAPE).any() or (vfs[k] & V_UNDER).any():
            continue
        cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        if cum[-1] < 1.0:
            continue
        s = np.linspace(0.0, cum[-1], max(int(np.ceil(cum[-1] / SAMPLE_M)), 1) + 1)
        x, z = np.interp(s, cum, p[:, 0]), np.interp(s, cum, p[:, 1])
        q = np.clip(np.searchsorted(cum, s, side="right") - 1, 0, len(p) - 2)
        d = np.diff(p, axis=0)[q]
        d = d / np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
        half = max(lanes[k], 1) * LANE_M / 2
        off = (np.r_[0.0, -half, -half / 2, half / 2, half])[:, None]
        xs.append((x - d[:, 1] * off).ravel())
        zs.append((z + d[:, 0] * off).ravel())
        rows.append((at, len(s)))
        at += 5 * len(s)
        where.append((k, cum, s, x, z))
    counts = {"edges": 0, "vertices": 0, "x_z_m": []}
    if not where:
        return counts
    g = np.asarray(ground(np.concatenate(xs), np.concatenate(zs)))
    for (k, cum, s, x, z), (a, n) in zip(where, rows, strict=True):
        h = g[a : a + 5 * n].reshape(5, n)
        if not np.isfinite(h[0]).all():
            continue
        known = np.where(ys[k] == DRAPE, np.nan, ys[k] / 100.0 + H_OFFSET_M)
        mid = _calm(s, h[0], cum, known - LIFT_M)
        slip = np.nan_to_num(np.abs(h - mid).max(axis=0))
        bad = np.flatnonzero(slip > SLIP_M)
        if not len(bad):
            continue
        near = np.zeros(n, dtype=bool)
        for j in bad:
            near |= np.abs(s - s[j]) <= ROOM_M
        t = np.r_[cum, s[near]]
        own = np.r_[np.ones(len(cum), dtype=bool), np.zeros(int(near.sum()), dtype=bool)]
        o = np.lexsort((~own, t))
        t, own = t[o], own[o]
        keep = own | np.r_[True, np.diff(t) > 0.3]
        t, own = t[keep], own[keep]
        src = np.clip(np.searchsorted(cum, t, side="right") - 1, 0, len(cum) - 1)
        y = np.full(len(t), DRAPE, dtype=np.uint16)
        f = vfs[k][src]
        y[own] = ys[k]
        f[own] = vfs[k]
        # inside the reach of a bad place, where the street had no height of its own
        reach = np.interp(t, s, near.astype(float)) > 0.99
        has = np.isfinite(known)
        a_ = np.clip(np.searchsorted(cum, t, side="right") - 1, 0, len(cum) - 2)
        inner = has[a_] & has[a_ + 1] & ~own  # new, between two heights
        give = (reach | inner) & (y == DRAPE)
        h_ = np.interp(t, s, mid) + LIFT_M
        if inner.any():
            h_[inner] = np.interp(t[inner], cum[has], known[has])
        y[give] = to_u16(h_[give])
        f[give] |= V_LEVEL
        polys[k] = np.column_stack([np.interp(t, cum, polys[k][:, 0]), np.interp(t, cum, polys[k][:, 1])])
        ys[k], vfs[k] = y, f
        counts["edges"] += 1
        counts["vertices"] += int(give.sum())
        counts["x_z_m"].append(
            [round(float(x[bad[0]])), round(float(z[bad[0]])), round(float(slip.max()), 1)]
        )
    counts["x_z_m"] = sorted(counts["x_z_m"], key=lambda r: -r[2])[:60]
    return counts
