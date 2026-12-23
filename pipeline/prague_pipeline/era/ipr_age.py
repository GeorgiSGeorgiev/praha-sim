"""Building period from IPR Praha "Stáří zástavby" (CC BY 4.0): the oldest of twelve map states
(1842 ... 2020) on which a building's footprint appears, one polygon per footprint of 2020.

It dates the structure, by old maps, independently of RÚIAN, Wikidata and OSM; IPR states that about
5 % of the buildings are in the wrong period. A refaced house keeps its old period.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from .dates import EARLIEST

STATES = (1842, 1875, 1889, 1914, 1924, 1938, 1953, 1975, 1989, 2001, 2010, 2020)
# domain code -> index of the state the footprint first appears on ("11" = 1842, "0" = 2020)
_INDEX = {str(11 - i): i for i in range(12)}
MIN_COVER = 0.4  # the period's polygons must cover this share of a footprint
OLDEST = "11"  # only here is the free-text year finer than the period in a way eras can use


def interval(code: object, year: object = None) -> tuple[int, int] | None:
    """(lo, hi) for a domain code ("8" = 1890-1914, "8+" = any time to 1914); a noted year of a
    house from before 1842 narrows it to that year."""
    if not isinstance(code, str) or not code.strip():
        return None
    c = code.strip()
    i = _INDEX.get(c.rstrip("+"))
    if i is None:
        return None
    hi = STATES[i]
    lo = EARLIEST if i == 0 or c.endswith("+") else STATES[i - 1] + 1
    if c == OLDEST and isinstance(year, str) and year.strip().isdigit() and EARLIEST < int(year) < hi:
        return int(year), int(year)
    return lo, hi


def join(fp: np.ndarray, polys: np.ndarray, codes: np.ndarray, years: np.ndarray) -> pd.DataFrame:
    """Per footprint the interval that covers most of it (`ia_lo`, `ia_hi`; NaN without one) and the
    covered share. Parts of one house can have different periods: the areas are summed per interval."""
    n = len(fp)
    out = pd.DataFrame({"ia_lo": np.full(n, np.nan), "ia_hi": np.full(n, np.nan), "ia_cover": np.zeros(n)})
    iv = [interval(c, y) for c, y in zip(codes, years, strict=True)]
    ok = np.array([x is not None for x in iv], dtype=bool)
    if not ok.any():
        return out
    polys = shapely.make_valid(polys[ok])
    iv = np.array([x for x in iv if x is not None], dtype=float)
    fi, pi = shapely.STRtree(polys).query(fp, predicate="intersects")
    area = shapely.area(shapely.intersection(fp[fi], polys[pi]))
    t = pd.DataFrame({"i": fi, "lo": iv[pi, 0], "hi": iv[pi, 1], "a": area})
    t = t.groupby(["i", "lo", "hi"], as_index=False)["a"].sum()
    t["share"] = t["a"] / np.maximum(shapely.area(fp)[t["i"].to_numpy()], 1e-6)
    t = t.sort_values(["i", "share", "hi"], ascending=[True, False, True]).drop_duplicates("i")
    t = t[t["share"] >= MIN_COVER]
    rows = t["i"].to_numpy()
    out.loc[rows, "ia_lo"], out.loc[rows, "ia_hi"] = t["lo"].to_numpy(), t["hi"].to_numpy()
    out.loc[rows, "ia_cover"] = t["share"].clip(upper=1.0).round(3).to_numpy()
    return out
