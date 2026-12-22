"""Depth of the flood per discharge step and the discharge at which each cell first gets wet.

Per step the water surface of a cell is the profile value of its station (the river station nearest to
the cell's closest channel cell); a cell is wet when that is above the ground and the cell is joined to
the channel through wet cells. With barriers, the barrier cells are walls that hold until the water
surface passes their crest. Everything here is monotone in discharge, so first-wet discharges describe
the whole ladder.
"""

from __future__ import annotations

import numpy as np

from .grid import FloodGrid, connected_to_seeds

NEVER = np.inf
THRESHOLDS_M = (0.0, 0.10, 0.15)  # wet; a person's, a car's depth of trouble (walks, roads)


def first_exceedance(heads: list[np.ndarray], q: np.ndarray, threshold: float) -> np.ndarray:
    """Discharge at which each cell's level (`heads[k]`, -inf for a dry or cut-off cell) first rises
    above `threshold`: linear in the level between two steps; a cell that appears at a step from -inf
    takes that step's discharge; a cell above the threshold at the first step extrapolates down on the
    slope to the second (not below 0). np.inf = never."""
    out = np.full(len(heads[0]), NEVER)
    done = np.zeros(len(heads[0]), dtype=bool)
    pending = None
    prev = None
    for k, level in enumerate(heads):
        new = (level > threshold) & ~done
        if k == 0:
            pending = new
            done |= new
        else:
            both = new & np.isfinite(prev)
            f = (threshold - prev[both]) / (level[both] - prev[both])
            out[both] = q[k - 1] + (q[k] - q[k - 1]) * f
            out[new & ~both] = q[k]
            done |= new
            if k == 1 and pending is not None:
                slope = (level[pending] - heads[0][pending]) / (q[1] - q[0])
                with np.errstate(all="ignore"):
                    est = q[0] - (heads[0][pending] - threshold) / slope
                est = np.where(np.isfinite(est) & (slope > 1e-9), np.clip(est, 0.0, q[0]), q[0])
                out[pending] = est
                done |= pending
        prev = level
    if pending is not None and len(heads) == 1:
        out[pending] = q[0]
    return out


def run_variant(
    grid: FloodGrid,
    ground: np.ndarray,
    channel: np.ndarray,
    label: np.ndarray,
    wse: np.ndarray,
    q: np.ndarray,
    walls: np.ndarray | None = None,
    crest: np.ndarray | None = None,
    shut: np.ndarray | None = None,
    shut_q: np.ndarray | None = None,
) -> dict[float, np.ndarray]:
    """First-exceedance discharge per threshold of THRESHOLDS_M, for the grid (flat arrays).

    `ground` m (NaN: no terrain), `channel` bool (the river: always wet), `label` station per cell (-1:
    none), `wse` (steps, stations), `walls`/`crest`: barrier cells and their crest elevation, `shut`: the
    ground behind them, dry up to the discharges `shut_q` (barriers.py); then as without barriers."""
    if shut is not None:
        free = run_variant(grid, ground, channel, label, wse, q)
    lab = np.where(label >= 0, label, 0)
    heads: list[np.ndarray] = []
    for k in range(len(q)):
        level = wse[k][lab]
        head = level - ground
        head[label < 0] = np.nan
        cand = np.nan_to_num(head, nan=-1.0) > 0
        seeds = channel.copy()
        if walls is not None:
            held = walls & (level <= crest)
            cand &= ~held
            seeds &= ~held
        if shut is not None:
            dry = shut & (q[k] <= shut_q)
            cand &= ~dry
            seeds &= ~dry
        wet = connected_to_seeds(grid, cand, seeds)
        lv = np.where(wet | (np.nan_to_num(head, nan=1.0) <= 0), head, -np.inf)
        heads.append(np.nan_to_num(lv, nan=-np.inf))
    out = {t: first_exceedance(heads, q, t) for t in THRESHOLDS_M}
    out[0.0][channel] = 0.0
    if shut is not None:
        for t in THRESHOLDS_M:
            out[t][shut] = np.maximum(free[t][shut], shut_q[shut])
    return out


def extent_at(first_wet: np.ndarray, q: float) -> np.ndarray:
    return first_wet <= q


def iou(a: np.ndarray, b: np.ndarray, within: np.ndarray | None = None) -> dict:
    if within is not None:
        a, b = a & within, b & within
    inter, union = int((a & b).sum()), int((a | b).sum())
    return {
        "iou": round(inter / union, 3) if union else None,
        "model_cells": int(a.sum()),
        "official_cells": int(b.sum()),
        "recall": round(inter / b.sum(), 3) if b.sum() else None,
        "precision": round(inter / a.sum(), 3) if a.sum() else None,
    }
