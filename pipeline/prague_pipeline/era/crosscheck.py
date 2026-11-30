"""Cross-check of RÚIAN completion years against independent dates (Wikidata inception, OSM
start_date) for the buildings that have both.

RÚIAN's "dokončení" is the approval of the finished building, and for many old houses the record
carries the approval of a later major reconstruction instead of the original construction (a
Malá Strana house with a hipped roof and a 2005 year). This report measures how often an exact
RÚIAN year is later than an independent date of the same building, which the classifier then
uses as the chance that an exact year is a reconstruction date (era/scorer.py rebuilt_like).
"""

from __future__ import annotations

import numpy as np
import pandas as pd

TOLERANCE = 10  # years: closer than this counts as agreeing (dates of design vs. completion)
SPLIT_YEAR = 1990  # exact years from this on are mostly post-1989 reconstructions in the old core


def ruian_vs_independent(ev: pd.DataFrame) -> dict:
    """Counts for exact and census-period RÚIAN years vs. Wikidata inception and, separately, OSM
    start_date (which in Czech OSM is often copied from RÚIAN, so it is not fully independent)."""
    return {
        "wikidata": _check(ev, ev["wd_lo0"].to_numpy(dtype=float), ev["wd_hi0"].to_numpy(dtype=float)),
        "osm": _check(ev, ev["osm_lo"].to_numpy(dtype=float), ev["osm_hi"].to_numpy(dtype=float)),
    }


def _check(ev: pd.DataFrame, ind_lo: np.ndarray, ind_hi: np.ndarray) -> dict:
    out: dict = {}
    for name, lo_c, hi_c in (("exact", "rx_lo", "rx_hi"), ("period", "rp_lo", "rp_hi")):
        lo = ev[lo_c].to_numpy(dtype=float)
        hi = ev[hi_c].to_numpy(dtype=float)
        both = ~np.isnan(lo) & ~np.isnan(ind_lo)
        later = both & (lo > ind_hi + TOLERANCE)  # RÚIAN says later than the building is
        earlier = both & (hi < ind_lo - TOLERANCE)
        agree = both & ~later & ~earlier
        row = {
            "n": int(both.sum()),
            "agree": int(agree.sum()),
            "ruian_later": int(later.sum()),
            "ruian_earlier": int(earlier.sum()),
        }
        if name == "exact":
            # old buildings by the independent date, whether or not RÚIAN has an exact year
            row["independent_old"] = int((~np.isnan(ind_hi) & (ind_hi < SPLIT_YEAR - TOLERANCE)).sum())
            recent = both & (lo >= SPLIT_YEAR)
            row["recent_n"] = int(recent.sum())
            row["recent_later"] = int((recent & later).sum())
        out[name] = row
    return out


def rebuilt_share(check: dict) -> tuple[float, float]:
    """(q before SPLIT_YEAR, q from SPLIT_YEAR on): the chance that an old building (dated before
    SPLIT_YEAR by Wikidata) carries an exact RÚIAN year of that kind that is a later reconstruction
    approval. Wikidata items are mostly landmarks, rebuilt more often than ordinary houses, so this
    leans high; it is still small next to a new building's chance of carrying its own year."""
    e = check["wikidata"]["exact"]
    n_old = max(e.get("independent_old", 0), 1)
    old_later = e["ruian_later"] - e["recent_later"]
    q_new = (e["recent_later"] + 1) / (n_old + 2)
    q_old = (old_later + 1) / (n_old + 2)
    return float(q_old), float(q_new)


def osm_copies(ev: pd.DataFrame, ruian_year: pd.Series) -> np.ndarray:
    """Rows whose OSM start_date is a single year equal to the raw RÚIAN completion year (a copy
    from the Czech RÚIAN import, not a second source)."""
    y = pd.to_numeric(ruian_year, errors="coerce").to_numpy(dtype=float)
    lo = ev["osm_lo"].to_numpy(dtype=float)
    hi = ev["osm_hi"].to_numpy(dtype=float)
    return ~np.isnan(y) & (lo == hi) & (np.abs(lo - y) <= 1)
