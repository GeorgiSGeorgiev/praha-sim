"""RÚIAN year cross-check, reconstruction-aware year likelihood and per-block era draws."""

from __future__ import annotations

import numpy as np
import pandas as pd

from prague_pipeline.era import crosscheck as C
from prague_pipeline.era import scorer as S


def _ev(**cols) -> pd.DataFrame:
    n = len(next(iter(cols.values())))
    base = {
        k: np.full(n, np.nan)
        for k in ("rx_lo", "rx_hi", "rp_lo", "rp_hi", "wd_lo0", "wd_hi0", "osm_lo", "osm_hi")
    }
    base.update({k: np.asarray(v, dtype=float) for k, v in cols.items()})
    return pd.DataFrame(base)


def test_recent_ruian_years_later_than_wikidata_count_as_reconstructions():
    ev = _ev(
        rx_lo=[1998, 2005, 1897, 2010], rx_hi=[1998, 2005, 1897, 2010],
        wd_lo0=[1550, 2004, 1895, 1700], wd_hi0=[1550, 2004, 1897, 1700],
    )  # fmt: skip
    chk = C.ruian_vs_independent(ev)["wikidata"]["exact"]
    assert chk == {
        "n": 4,
        "agree": 2,
        "ruian_later": 2,
        "ruian_earlier": 0,
        "independent_old": 3,
        "recent_n": 3,
        "recent_later": 2,
    }
    old, new = C.rebuilt_share({"wikidata": {"exact": chk}})
    assert new > old


def test_osm_start_dates_equal_to_the_ruian_year_are_copies():
    ev = _ev(osm_lo=[1998, 1890, np.nan], osm_hi=[1998, 1899, np.nan])
    assert C.osm_copies(ev, pd.Series([1998, 1890, 1919])).tolist() == [True, False, False]


def test_a_recent_exact_year_no_longer_rules_out_old_eras():
    t = S.EraTable(
        years=np.array([[1300, 1550], [1890, 1914], [1990, 2026]]),
        floors=np.zeros((3, 2)), storey=np.zeros((3, 2)), roofs=[set()] * 3, block=np.zeros(3, bool),
    )  # fmt: skip
    lo = np.array([1998.0])
    plain = S.date_like(lo, lo, t)
    rebuilt = S.rebuilt_like(lo, lo, t, np.array([0.08]))
    assert rebuilt[0, 0] > 10 * plain[0, 0]  # a medieval house rebuilt in 1998 stays plausible
    assert rebuilt[0, 2] > rebuilt[0, 0]  # a new building still fits best


def test_ambiguous_houses_of_one_block_draw_the_same_era():
    post = np.tile([0.45, 0.4, 0.15], (6, 1))
    drawn = S.ambiguous_draw(post, np.arange(6), np.zeros(6, dtype=int))
    assert len(set(drawn.tolist())) == 1
