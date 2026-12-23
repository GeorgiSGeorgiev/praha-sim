"""Trip distribution: doubly constrained gravity (Furness) with exp(-beta t), internal and cordon zones.

Three kinds of trip: residents to places inside the area or out of it, people from outside to the jobs and
places inside (Prague's centre has far more jobs than residents, so these follow the jobs), and through
traffic between two entries."""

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


def through_direction(xy: np.ndarray, centre: np.ndarray) -> np.ndarray:
    """(Ze, Ze) how much a trip between two entries leads through the area: 1 for opposite sides, near 0
    for neighbours, which are joined by roads outside."""
    a = np.arctan2(xy[:, 1] - centre[1], xy[:, 0] - centre[0])
    return np.maximum((1.0 - np.cos(a[:, None] - a[None, :])) / 2.0, K.THROUGH_MIN_DIRECTION)


def distribute(
    t_min: np.ndarray,
    p_int: np.ndarray,
    a_int: np.ndarray,
    ext_daily: np.ndarray,
    direction: np.ndarray | None = None,
) -> tuple[np.ndarray, dict]:
    """Daily trips between all zones (internal first, then cordon): a symmetric matrix (outbound legs
    plus their return legs). `ext_daily` = vehicles entering each cordon zone per day; the trips of a
    cordon zone add up to it. `direction` (Ze, Ze) weighs the through pairs (through_direction)."""
    zi, n = len(p_int), len(t_min)
    # of the vehicles entering: outsiders on their way in, residents on their way back, and through
    # traffic, which enters once on its outbound and once on its return leg
    total = float(ext_daily.sum())
    out = np.zeros(len(ext_daily))  # residents leaving the area, over the entries by their volume
    if total > 0:
        leave = min(K.RESIDENTS_LEAVING * float(p_int.sum()), (1.0 - K.CORDON_TO_AREA) * total)
        out = leave * ext_daily / total
    into = K.CORDON_TO_AREA * ext_daily
    through = (ext_daily - into - out) / 2.0
    stay = float(p_int.sum() + into.sum() - out.sum())
    f = np.exp(-K.GRAVITY_BETA * t_min)
    f[zi:, zi:] = 0.0  # cordon to cordon is the through matrix
    g = furness(f, np.concatenate([p_int, into]), np.concatenate([a_int * (stay / a_int.sum()), out]))
    if len(ext_daily) > 1 and through.sum() > 0:
        fe = np.exp(-K.THROUGH_BETA * t_min[zi:, zi:])
        fe = fe if direction is None else fe * direction
        np.fill_diagonal(fe, 0.0)
        g[zi:, zi:] += furness(fe, through, through, 3 * K.FURNESS_ITERATIONS)
    t = g + g.T
    info = {
        "through_trips_per_day": round(float(g[zi:, zi:].sum() * 2), 1),
        "trips_per_day": round(float(t.sum()), 1),
        "row_error": round(float(np.abs(g.sum(1)[:zi] - p_int).max() / max(p_int.max(), 1e-9)), 4),
    }
    assert t.shape == (n, n)
    return t, info
