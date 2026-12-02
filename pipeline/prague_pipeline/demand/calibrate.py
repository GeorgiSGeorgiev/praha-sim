"""Calibration to the TSK 2025 counts: a few global factors (internal demand, cordon demand by road
class group) fitted in log space, then the model is re-run. Nothing is tuned per record."""

from __future__ import annotations

import logging

import numpy as np

from . import constants as K
from . import model
from .sections import Matcher, Section, group_values

LOG = logging.getLogger("pp")


def edge_daily(run: model.Run) -> np.ndarray:
    """(G, E) two-way daily flow per edge by demand group."""
    d = run.daily
    return d[:, 0::2] + d[:, 1::2]


def fit(contrib: np.ndarray, counts: np.ndarray, ridge: float = K.RIDGE, lo_hi=K.FACTOR_BOUNDS) -> np.ndarray:
    """Multipliers m (G,): least squares of log(sum_g m_g c_rg) - log y_r, ridge on log m."""
    ok = (contrib.sum(axis=1) > 0) & (counts > 0)
    c, y = contrib[ok], np.log(counts[ok])
    n_groups = contrib.shape[1]
    x = np.zeros(n_groups)
    if not len(y):
        return np.ones(n_groups)
    lam = ridge * len(y)
    for _ in range(60):
        m = np.exp(x)
        s = c @ m
        r = np.log(s) - y
        jac = (c * m[None, :]) / s[:, None]
        h = jac.T @ jac + (lam + 1e-6) * np.eye(n_groups)
        step = np.linalg.solve(h, -(jac.T @ r + lam * x))
        x = np.clip(x + 0.8 * step, np.log(lo_hi[0]), np.log(lo_hi[1]))
        if np.abs(step).max() < 1e-6:
            break
    return np.exp(x)


def match_records(matcher: Matcher, records: list[dict]) -> tuple[list[tuple[dict, Section]], list[dict]]:
    ok, bad = [], []
    for rec in records:
        sec, note = matcher.match(rec)
        if sec is None:
            bad.append({"id": rec["id"], "street": rec["street"], "between": rec["between"], "reason": note})
        else:
            ok.append((rec, sec))
    return ok, bad


def evaluate(run: model.Run, matched: list[tuple[dict, Section]]) -> tuple[np.ndarray, np.ndarray]:
    """Model value per matched record (R,) and its split by demand group (R, G)."""
    eg = edge_daily(run)
    by = np.zeros((len(matched), eg.shape[0]))
    tot = np.zeros(len(matched))
    for i, (_, sec) in enumerate(matched):
        tot[i], by[i] = group_values(sec, eg)
    return tot, by


def report_rows(matched: list[tuple[dict, Section]], tot: np.ndarray) -> tuple[list[dict], dict]:
    rows = []
    for (rec, sec), m in zip(matched, tot, strict=True):
        y = float(rec["vehicles_per_day"])
        ratio = float(m) / y
        rows.append(
            {
                "id": rec["id"],
                "street": rec["street"],
                "between": rec["between"],
                "edges": len(sec.edges),
                "match": sec.note,
                "model": round(float(m)),
                "count": int(y),
                "ratio": round(ratio, 3),
                "within": bool(abs(ratio - 1) <= K.TOLERANCE),
            }
        )
    within = sum(r["within"] for r in rows)
    summary = {
        "matched": len(rows),
        "within_25pct": within,
        "share_within_25pct": round(within / len(rows), 3) if rows else None,
        "target": K.TARGET_SHARE,
        "median_ratio": round(float(np.median([r["ratio"] for r in rows])), 3) if rows else None,
    }
    return rows, summary


def _score(tot: np.ndarray, counts: np.ndarray) -> tuple[float, float]:
    """Higher is better: share within the tolerance, then closeness of the log ratios to 0."""
    r = np.log(np.maximum(tot, 1.0) / counts)
    return float(np.mean(np.abs(tot / counts - 1) <= K.TOLERANCE)), -float(np.mean(r * r))


def calibrate(
    prep: model.Prepared, matched: list[tuple[dict, Section]]
) -> tuple[np.ndarray, model.Run, list[dict]]:
    """Fit the group factors over CALIBRATION_ROUNDS re-assignments. Returns the factors and the run of
    the best round (by share within +-25 %; the model is not monotone in the factors) and the history."""
    factors = np.ones(len(K.GROUPS))
    counts = np.array([float(r["vehicles_per_day"]) for r, _ in matched])
    history, tried = [], []
    for rnd in range(K.CALIBRATION_ROUNDS + 1):
        run = model.run(prep, factors)
        tot, by = evaluate(run, matched)
        score = _score(tot, counts)
        tried.append((score, factors.copy(), run))
        mult = fit(by, counts) ** K.DAMPING
        history.append(
            {
                "round": rnd,
                "factors": [round(float(f), 4) for f in factors],
                "share_within_25pct": round(score[0], 3),
                "median_ratio": round(float(np.median(tot / counts)), 3),
                "next_multipliers": [round(float(m), 4) for m in mult],
                **run.info,
            }
        )
        LOG.info(
            "calibration round %d: share within 25%% %.2f, factors %s", rnd, score[0], history[-1]["factors"]
        )
        factors = np.clip(factors * mult, *K.TOTAL_BOUNDS)
    best = max(range(len(tried)), key=lambda i: tried[i][0])
    for i, h in enumerate(history):
        h["chosen"] = i == best
    return tried[best][1], tried[best][2], history
