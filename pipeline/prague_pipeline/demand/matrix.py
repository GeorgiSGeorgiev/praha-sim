"""Trip table estimation from counts: the prior table scaled, pair by pair, by a product of one factor
per count section its trips drive (maximum entropy form), so that the sections meet their counts.

A factor is shared by every pair that uses the section, a penalty keeps factors near 1, and no pair
changes by more than PAIR_BOUND. How well it carries over to streets without a count is measured on the
sections left out of the fit (calibrate.py)."""

from __future__ import annotations

import numpy as np

from . import constants as K
from .assign import Use

BLOCK = 20_000  # pairs at a time in the normal equations


def section_flow(trips: np.ndarray, use: Use, n: int) -> np.ndarray:
    """(R,) vehicles on each section for the trip table (Z, Z), on the routes of `use`."""
    return np.bincount(use.sect, weights=trips.ravel()[use.pair] * use.part, minlength=n)


def estimate(
    prior: np.ndarray, use: Use, counts: np.ndarray, fit: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """(trip table, log factor per section): damped Gauss-Newton on the log ratios of the sections in
    `fit` (mask) to their counts, with the penalty K.MATRIX_RIDGE on the log factors."""
    n = len(counts)
    keep = fit[use.sect] & (use.part > 0)
    pairs, row = np.unique(use.pair[keep], return_inverse=True)
    sect, part = use.sect[keep], use.part[keep]
    col = np.flatnonzero(fit)
    back = np.full(n, -1)
    back[col] = np.arange(len(col))
    sect = back[sect]
    order = np.argsort(row, kind="stable")
    row, sect, part = row[order], sect[order], part[order]
    t0, y, x = prior.ravel()[pairs], np.log(counts[col]), np.zeros(len(col))
    starts = np.searchsorted(row, np.arange(0, len(pairs) + BLOCK, BLOCK))
    bound = np.log(K.PAIR_BOUND)
    for _ in range(K.MATRIX_STEPS):
        t = t0 * np.exp(np.clip(np.bincount(row, part * x[sect], len(pairs)), -bound, bound))
        s = np.maximum(np.bincount(sect, part * t[row], len(col)), 1.0)
        cross = np.zeros((len(col), len(col)))
        for b, (i, j) in enumerate(zip(starts[:-1], starts[1:], strict=True)):
            if i == j:
                continue
            p = np.zeros((min(BLOCK, len(pairs) - b * BLOCK), len(col)), dtype=np.float32)
            p[row[i:j] - b * BLOCK, sect[i:j]] = part[i:j]
            cross += (p * t[b * BLOCK : (b + 1) * BLOCK, None].astype(np.float32)).T @ p
        jac = cross / s[:, None]
        r = np.log(s) - y
        step = np.linalg.solve(
            jac.T @ jac + K.MATRIX_RIDGE * np.eye(len(col)), -(jac.T @ r + K.MATRIX_RIDGE * x)
        )
        x += np.clip(step, -0.7, 0.7)
        if np.abs(step).max() < 1e-3:
            break
    out = prior.copy().ravel()
    out[pairs] = t0 * np.exp(np.clip(np.bincount(row, part * x[sect], len(pairs)), -bound, bound))
    full = np.zeros(n)
    full[col] = x
    return out.reshape(prior.shape), full
