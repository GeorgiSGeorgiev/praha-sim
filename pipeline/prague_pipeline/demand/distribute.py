"""Trip distribution: doubly constrained gravity (Furness) with exp(-beta t), internal and cordon zones."""

from __future__ import annotations

import numpy as np

from . import constants as K


def furness(
    f: np.ndarray, p: np.ndarray, a: np.ndarray, iterations: int = K.FURNESS_ITERATIONS
) -> np.ndarray:
    """Matrix with row sums p and column sums a (a is rescaled to p's total), shape of f."""
    a = a * (p.sum() / a.sum()) if a.sum() > 0 else a
    r = np.ones(len(p))
    c = np.ones(len(a))
    for _ in range(iterations):
        rs = f @ c
        r = np.divide(p, rs, out=np.zeros_like(p), where=rs > 0)
        cs = f.T @ r
        c = np.divide(a, cs, out=np.zeros_like(a), where=cs > 0)
    return f * r[:, None] * c[None, :]


def distribute(
    t_min: np.ndarray, p_int: np.ndarray, a_int: np.ndarray, ext_daily: np.ndarray
) -> tuple[np.ndarray, dict]:
    """Daily trips between all zones (internal first, then cordon): a symmetric matrix (outbound legs
    plus their return legs). `ext_daily` = vehicles entering each cordon zone per day.

    Cordon trips split into through traffic (cordon to cordon, THROUGH_SHARE, less time-sensitive) and
    trips to internal zones; the latter are capped at CORDON_INTERNAL_CAP x the internal productions
    (the rest becomes through traffic), which keeps the doubly constrained problem feasible.
    """
    zi, n = len(p_int), len(t_min)
    pe = ext_daily / 2.0  # outbound legs; the transpose adds the return legs
    inner_total = float(pe.sum())
    share = 1.0 - K.THROUGH_SHARE
    if inner_total * share > K.CORDON_INTERNAL_CAP * p_int.sum():
        share = K.CORDON_INTERNAL_CAP * p_int.sum() / inner_total
    p_main = np.concatenate([p_int, pe * share])
    a_main = np.concatenate([a_int * (p_int.sum() / a_int.sum()), pe * share])
    f = np.exp(-K.GRAVITY_BETA * t_min)
    f[zi:, zi:] = 0.0  # cordon to cordon is the through matrix
    g = furness(f, p_main, a_main)
    if pe.size > 1 and share < 1.0:
        fe = np.exp(-K.THROUGH_BETA * t_min[zi:, zi:])
        np.fill_diagonal(fe, 0.0)
        g[zi:, zi:] += furness(fe, pe * (1 - share), pe * (1 - share))
    t = g + g.T
    info = {
        "internal_share_of_cordon": round(share, 4),
        "through_trips_per_day": round(float(g[zi:, zi:].sum() * 2), 1),
        "trips_per_day": round(float(t.sum()), 1),
        "row_error": round(float(np.abs(g.sum(1)[:zi] - p_int).max() / max(p_int.max(), 1e-9)), 4),
    }
    assert t.shape == (n, n)
    return t, info
