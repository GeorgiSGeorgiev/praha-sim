"""Transparent era scorer: log prior (district) + weighted log-likelihood terms per evidence family.

score[b, e] = log prior[b, e] + sum_k weight_k * log like_k[b, e]

Every term is an (n, 15) matrix over the eras E01–E15; a building without that evidence gets 0
(neutral). `hide` masks whole families per building, which is how held-out labels are scored with
their own source removed. The era ranges come from data/curated/era_params.yaml (never from code).
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from .codes import ERAS

CODES = list(ERAS)
N = len(CODES)
EPS = 1e-4

# Tuned on the training split only with era/tune.py (2026-12-23, pilot); all >= 0. storey = 0: the
# researched storey-height ranges did not separate eras on the training labels.
WEIGHTS: dict[str, float] = {
    "override": 8.0,
    "curated": 8.0,
    "wd_style": 2.0,
    "wd_date": 4.0,
    "osm_date": 1.0,
    "ruian_exact": 4.0,
    "ruian_period": 2.0,
    "construction": 2.0,
    "storey": 0.25,
    "floors": 4.0,
    "roof": 3.0,
    "party": 1.0,
    "context": 0.25,
    "definition": 1.0,
    "model_new": 1.5,
    "ipr_age": 3.0,
}
DATE_MARGIN = 5  # years of tolerance around an era's range
LEAK_BEFORE = 0.02  # chance a dated structure carries a later facade (refaced older house)
LEAK_AFTER = 0.01  # chance of an older-looking facade on a newer structure (historicising copy)
IPR_AGE_NOISE = 0.05  # chance that IPR's map period is wrong (its own stated error rate)
PERIOD_NOISE = 0.05  # chance a RÚIAN census-period year is wrong (placeholder entered for an old house)


@dataclass
class EraTable:
    years: np.ndarray  # (15, 2)
    floors: np.ndarray
    storey: np.ndarray
    roofs: list[set[str]]
    block: np.ndarray  # (15,) bool: typically built in perimeter blocks or rows (shares walls)
    missing: list[str] = field(default_factory=list)

    @property
    def start(self) -> dict[str, int]:
        return {c: int(self.years[i, 0]) for i, c in enumerate(CODES)}


BLOCK_ERAS = {"E01", "E02", "E03", "E04", "E05", "E06", "E07", "E10"}


def era_table(params: list[dict]) -> EraTable:
    by = {p["code"]: p for p in params if p.get("code") in ERAS}
    years = np.zeros((N, 2))
    floors = np.zeros((N, 2))
    storey = np.zeros((N, 2))
    roofs: list[set[str]] = []
    missing = []
    for i, c in enumerate(CODES):
        p = by.get(c)
        if p is None:
            missing.append(c)
            p = {"years": [900, 2030], "floors": [1, 30], "storey_h": [2.5, 5.0], "roof": {"shapes": []}}
        years[i] = p["years"]
        floors[i] = p["floors"]
        storey[i] = p["storey_h"]
        roofs.append(set((p.get("roof") or {}).get("shapes") or []))
    block = np.array([c in BLOCK_ERAS for c in CODES])
    return EraTable(years, floors, storey, roofs, block, missing)


def prior_matrix(ku: np.ndarray, priors: dict[str, dict[str, float]], floor: float = 0.003) -> np.ndarray:
    """Per-building era prior from its cadastral area (uniform where the KÚ has no record)."""
    out = np.full((len(ku), N), 1.0 / N)
    for k, shares in priors.items():
        row = np.array([shares.get(c, 0.0) for c in CODES]) + floor
        out[ku == k] = row / row.sum()
    return out


FIRST_YEAR, LAST_YEAR = 900, 2027


def date_like(lo: np.ndarray, hi: np.ndarray, t: EraTable, leak_before=LEAK_BEFORE, leak_after=LEAK_AFTER):
    """P(the building's date lies in [lo, hi] | era), NaN rows = no evidence -> 1.

    Under era e = [a, b] (± DATE_MARGIN) a date is uniform inside the era with probability
    1 - leak_before - leak_after, and uniform over the years before (after) it with probability
    leak_before (leak_after). Exact years are the interval [y, y + 1). Short eras therefore gain
    more from an exact date than long ones, as they should; a period that contains the whole era
    gives 1 - leaks for every era it contains, so the district prior decides between them.
    """
    lo = lo[:, None]
    hi1 = hi[:, None] + 1
    a = t.years[None, :, 0] - DATE_MARGIN
    b = t.years[None, :, 1] + DATE_MARGIN + 1

    def part(x0, x1):
        span = np.maximum(x1 - x0, 0)
        hit = np.clip(np.minimum(hi1, x1) - np.maximum(lo, x0), 0, None)
        return np.where(span > 0, hit / np.where(span > 0, span, 1), 0.0)

    lb = np.where(a > FIRST_YEAR, leak_before, 0.0)
    la = np.where(b < LAST_YEAR, leak_after, 0.0)
    like = (1 - lb - la) * part(a, b) + lb * part(FIRST_YEAR, a) + la * part(b, LAST_YEAR)
    return np.where(np.isnan(like), 1.0, np.maximum(like, EPS))


REBUILT_SPAN = 35  # years over which reconstruction approvals of older houses spread (1990-2025)


def rebuilt_like(lo: np.ndarray, hi: np.ndarray, t: EraTable, q: np.ndarray, **kw) -> np.ndarray:
    """P(RÚIAN exact year | era). For an era that began well before the year, the year may be the
    approval of a later reconstruction: probability `q` (per row, era/crosscheck.py rebuilt_share)
    spread over REBUILT_SPAN years; otherwise it is the construction year (date_like)."""
    built = date_like(lo, hi, t, **kw)
    earlier = (t.years[None, :, 0] < lo[:, None] - 10).astype(float)
    qq = np.nan_to_num(q, nan=0.0)[:, None] * earlier
    like = (1 - qq) * built + qq / REBUILT_SPAN
    return np.where(np.isnan(lo)[:, None], 1.0, np.maximum(like, EPS))


def range_like(x: np.ndarray, rng: np.ndarray, sigma: float, floor: float) -> np.ndarray:
    """1 inside [min, max], Gaussian fall-off outside; NaN x -> 1."""
    d = np.maximum(rng[None, :, 0] - x[:, None], 0) + np.maximum(x[:, None] - rng[None, :, 1], 0)
    like = np.maximum(np.exp(-((d / sigma) ** 2)), floor)
    return np.where(np.isnan(x)[:, None], 1.0, like)


def roof_like(shape: np.ndarray, t: EraTable) -> np.ndarray:
    """Roof shape not typical for the era: 0.35; a flat roof on an era without flat roofs: 0.12."""
    out = np.ones((len(shape), N))
    shape = np.asarray(shape, dtype=object)
    known = pd.notna(shape) & (shape != "unknown") & (shape != "")
    for e, allowed in enumerate(t.roofs):
        if not allowed:
            continue
        miss = known & ~np.isin(shape, list(allowed))
        out[miss, e] = 0.35
        out[miss & (shape == "flat"), e] = 0.12
    return out


def party_like(share: np.ndarray, area: np.ndarray, t: EraTable) -> np.ndarray:
    out = np.ones((len(share), N))
    joined = share >= 0.2
    alone = (share < 0.05) & (area > 60)
    out[np.ix_(joined, ~t.block)] = 0.6
    out[np.ix_(alone, t.block)] = 0.5
    return out


FAMILY_HOUSE_MAX_M2 = 300.0
FAMILY_HOUSE_MAX_FLOORS = 3


def definition_like(residential: np.ndarray, area: np.ndarray, floors: np.ndarray) -> np.ndarray:
    """Class definitions, not style rules: E09 (village core / family house) means a small
    residential building, so anything else is very unlikely to be E09."""
    out = np.ones((len(area), N))
    f = np.nan_to_num(floors, nan=1.0)
    house = residential & (area <= FAMILY_HOUSE_MAX_M2) & (f <= FAMILY_HOUSE_MAX_FLOORS)
    out[~house, CODES.index("E09")] = 0.05
    return out


def construction_like(cls: np.ndarray) -> np.ndarray:
    out = np.ones((len(cls), N))
    idx = {c: i for i, c in enumerate(CODES)}
    panel = np.full(N, 0.01)
    panel[[idx["E11"], idx["E12"]]] = 1.0
    panel[[idx["E13"], idx["E14"]]] = 0.2
    mono = np.full(N, 0.03)
    mono[[idx["E13"], idx["E14"]]] = 1.0
    mono[[idx["E10"], idx["E12"]]] = 0.3
    timber = np.full(N, 0.1)
    timber[idx["E09"]] = 1.0
    out[cls == "panel"] = panel
    out[cls == "monolith"] = mono
    out[cls == "timber"] = timber
    return out


def onehot_like(codes_: np.ndarray, strength: float = 0.9) -> np.ndarray:
    """Decisive-style evidence: the named era gets `strength`, the others share the rest."""
    out = np.ones((len(codes_), N))
    for i, c in enumerate(codes_):
        if isinstance(c, str) and c in ERAS:
            out[i] = (1 - strength) / (N - 1)
            out[i, CODES.index(c)] = strength
    return out


def score(
    prior: np.ndarray,
    terms: dict[str, np.ndarray],
    hide: dict[str, np.ndarray] | None = None,
    weights: dict[str, float] | None = None,
) -> np.ndarray:
    w = weights or WEIGHTS
    s = np.log(prior)
    for k, like in terms.items():
        lg = np.log(like) * w.get(k, 1.0)
        if hide and k in hide:
            lg = np.where(hide[k][:, None], 0.0, lg)
        s = s + lg
    return s


def decide(s: np.ndarray, terms: dict[str, np.ndarray], prior: np.ndarray, weights=None):
    """(era index, confidence 0..1, evidence codes: the 3 terms that most favour the winner)."""
    w = weights or WEIGHTS
    p = np.exp(s - s.max(axis=1, keepdims=True))
    p /= p.sum(axis=1, keepdims=True)
    order = np.argsort(-p, axis=1)
    win, run = order[:, 0], order[:, 1]
    rows = np.arange(len(s))
    contrib = {"prior": np.log(prior[rows, win]) - np.log(prior[rows, run])}
    for k, like in terms.items():
        contrib[k] = w.get(k, 1.0) * (np.log(like[rows, win]) - np.log(like[rows, run]))
    names = list(contrib)
    mat = np.column_stack([contrib[k] for k in names])
    top = np.argsort(-mat, axis=1)[:, :3]
    evidence = [";".join(names[j] for j in top[i] if mat[i, j] > 0.05) for i in rows]
    return win, p[rows, win], evidence


AMBIGUOUS_MAX_P = 0.6  # below this winning probability, the rendered era is drawn among the candidates
CANDIDATE_MIN_P = 0.15


def ambiguous_draw(post: np.ndarray, building_id: np.ndarray, block: np.ndarray | None = None) -> np.ndarray:
    """Era index to render: the winner, or (when the evidence cannot separate eras) a seeded draw
    among the eras with p >= CANDIDATE_MIN_P, so minority eras keep their share in a district.
    With `block` (shared-wall component ids) the draw is seeded per block, so houses of one block
    with similar evidence agree instead of alternating eras house by house."""
    import zlib

    win = post.argmax(axis=1)
    out = win.copy()
    for r in np.flatnonzero(post.max(axis=1) < AMBIGUOUS_MAX_P):
        cand = np.flatnonzero(post[r] >= CANDIDATE_MIN_P)
        if len(cand) < 2:
            continue
        w = post[r, cand] / post[r, cand].sum()
        key = int(block[r]) if block is not None else int(building_id[r])
        u = (zlib.crc32(f"era-draw:{key}".encode()) % 10000) / 10000.0
        out[r] = cand[min(int(np.searchsorted(np.cumsum(w), u, side="right")), len(cand) - 1)]
    return out
