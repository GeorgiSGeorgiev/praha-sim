"""Date evidence as year intervals: RÚIAN census-period bins, Wikidata inception with precision, OSM
`start_date` strings. Every parser returns (lo, hi) or None; lo == hi is an exact year.

RÚIAN completion years in Prague cluster on the census-period ends 1919, 1945, 1960, 1970, 1980,
1990, 2000 and 2011 (measured in the pilot: 4,578 buildings say 1919, 2,186 say 1945). Such a year
means "built (or rebuilt) within the period that ends then", not that exact year.
"""

from __future__ import annotations

import math
import re

EARLIEST = 900  # older than any standing building fabric in Prague worth modelling
CENSUS_PERIOD_ENDS = (1919, 1945, 1960, 1970, 1980, 1990, 2000, 2011)


def ruian_interval(year: float | None) -> tuple[int, int, bool] | None:
    """(lo, hi, is_period) for a RÚIAN completion year; None when missing."""
    if year is None or (isinstance(year, float) and math.isnan(year)):
        return None
    y = int(year)
    if y in CENSUS_PERIOD_ENDS:
        i = CENSUS_PERIOD_ENDS.index(y)
        lo = EARLIEST if i == 0 else CENSUS_PERIOD_ENDS[i - 1] + 1
        return lo, y, True
    return y, y, False


def wikidata_interval(iso: str, precision: int) -> tuple[int, int] | None:
    """Wikidata time value -> years. Precision 9 = year, 8 = decade, 7 = century, 6 = millennium."""
    m = re.match(r"^([+-]?\d{1,4})-", iso.lstrip("+"))
    if not m:
        return None
    y = int(m.group(1))
    if y <= 0:
        return None
    if precision >= 9:
        return y, y
    if precision == 8:
        d = y // 10 * 10
        return d, d + 9
    if precision == 7:
        # Wikidata stores the 14th century as 1301 (or 1300); either way it is 1301-1400
        c = (y - 1) // 100
        return c * 100 + 1, c * 100 + 100
    return None  # millennium or coarser: useless for eras


_YEAR = r"(\d{4})"


def osm_interval(value: str | None) -> tuple[int, int] | None:
    """Parse OSM start_date forms: 1890, 1890-05-12, ~1890, 1890s, 1890..1895, C19, early C19,
    before 1900 (unbounded below, clamped to EARLIEST). Returns None for anything else."""
    if not value or not isinstance(value, str):
        return None
    v = value.strip().lower().lstrip("~").replace("–", "..").strip()
    if m := re.fullmatch(_YEAR + r"(?:-\d\d(?:-\d\d)?)?", v):
        y = int(m.group(1))
        return y, y
    if m := re.fullmatch(r"(\d{3})0s", v):
        d = int(m.group(1)) * 10
        return d, d + 9
    if m := re.fullmatch(_YEAR + r"(?:-\d\d(?:-\d\d)?)?\s*\.\.\s*" + _YEAR + r"(?:-\d\d(?:-\d\d)?)?", v):
        a, b = int(m.group(1)), int(m.group(2))
        return (a, b) if a <= b else (b, a)
    if m := re.fullmatch(r"(early |mid |late )?c(\d{1,2})", v):
        c = int(m.group(2))
        lo, hi = (c - 1) * 100 + 1, c * 100
        part = (m.group(1) or "").strip()
        if part == "early":
            hi = lo + 32
        elif part == "mid":
            lo, hi = lo + 33, lo + 66
        elif part == "late":
            lo = lo + 67
        return lo, hi
    if m := re.fullmatch(r"before " + _YEAR, v):
        return EARLIEST, int(m.group(1))
    return None


def overlap_share(lo: int, hi: int, a: int, b: int) -> float:
    """Share of the interval [lo, hi] that falls inside [a, b] (1 when an exact year is inside)."""
    if hi < a or lo > b:
        return 0.0
    if lo == hi:
        return 1.0
    return (min(hi, b) - max(lo, a)) / (hi - lo)
