"""Service-day choice: a representative weekday (Wednesday), Saturday and Sunday from the feed calendar."""

from __future__ import annotations

import datetime as dt

import pandas as pd

DAY_BITS = {"weekday": 1, "saturday": 2, "sunday": 4}
DAY_WEEKDAY = {"weekday": 2, "saturday": 5, "sunday": 6}  # Python weekday(): Monday = 0
CANDIDATE_WEEKS = 6  # dates of each kind compared before one is chosen
NORMAL_SHARE = 0.9  # a day is normal when it runs at least this share of the busiest candidate's services
_DOW = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def easter_sunday(year: int) -> dt.date:
    """Gregorian Easter (anonymous algorithm)."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = divmod(b, 4)
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    ell = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 19 * ell) // 433
    month, day = divmod(h + ell - 7 * m + 114, 31)
    return dt.date(year, month, day + 1)


def czech_holidays(year: int) -> set[dt.date]:
    fixed = [
        (1, 1),
        (5, 1),
        (5, 8),
        (7, 5),
        (7, 6),
        (9, 28),
        (10, 28),
        (11, 17),
        (12, 24),
        (12, 25),
        (12, 26),
    ]
    out = {dt.date(year, m, d) for m, d in fixed}
    easter = easter_sunday(year)
    out |= {easter - dt.timedelta(days=2), easter + dt.timedelta(days=1)}  # Good Friday, Easter Monday
    return out


def _ymd(s: pd.Series) -> pd.Series:
    return pd.to_datetime(s.astype(str), format="%Y%m%d").dt.date


def active_services(calendar: pd.DataFrame, exceptions: pd.DataFrame, day: dt.date) -> set[str]:
    """service_ids on `day`: the calendar.txt weekly rule, then calendar_dates.txt additions and removals."""
    on: set[str] = set()
    if len(calendar):
        c = calendar
        ok = (c["start"] <= day) & (c["end"] >= day) & (c[_DOW[day.weekday()]].astype(int) == 1)
        on = set(c.loc[ok, "service_id"])
    if len(exceptions):
        e = exceptions[exceptions["date"] == day]
        on |= set(e.loc[e["exception_type"] == 1, "service_id"])
        on -= set(e.loc[e["exception_type"] == 2, "service_id"])
    return on


def prepare_calendar(
    calendar: pd.DataFrame | None, dates: pd.DataFrame | None
) -> tuple[pd.DataFrame, pd.DataFrame]:
    cal = calendar.copy() if calendar is not None else pd.DataFrame(columns=["service_id", "start", "end"])
    if len(cal):
        cal["start"], cal["end"] = _ymd(cal.pop("start_date")), _ymd(cal.pop("end_date"))
    exc = (
        dates.copy() if dates is not None else pd.DataFrame(columns=["service_id", "date", "exception_type"])
    )
    if len(exc):
        exc["date"] = _ymd(exc["date"])
    return cal, exc


def feed_range(cal: pd.DataFrame, exc: pd.DataFrame) -> tuple[dt.date, dt.date]:
    starts = ([cal["start"].min()] if len(cal) else []) + ([exc["date"].min()] if len(exc) else [])
    ends = ([cal["end"].max()] if len(cal) else []) + ([exc["date"].max()] if len(exc) else [])
    if not starts:
        raise RuntimeError("GTFS feed has no calendar")
    return min(starts), max(ends)


def pick_days(
    cal: pd.DataFrame, exc: pd.DataFrame, today: dt.date
) -> tuple[dict[str, dt.date], dict[str, dict[str, int]]]:
    """For each of weekday / Saturday / Sunday: the first date on or after max(feed start, today) that is
    not a Czech public holiday and runs at least NORMAL_SHARE of the services of the busiest of the next
    CANDIDATE_WEEKS candidates (skips days with exceptional, reduced service). Also returns the service counts
    of the candidates, by ISO date, for the report."""
    first, last = feed_range(cal, exc)
    start = max(first, today)
    chosen: dict[str, dt.date] = {}
    counts: dict[str, dict[str, int]] = {}
    for kind, wd in DAY_WEEKDAY.items():
        d = start + dt.timedelta(days=(wd - start.weekday()) % 7)
        cands: list[tuple[dt.date, int]] = []
        while len(cands) < CANDIDATE_WEEKS and d <= last:
            if d not in czech_holidays(d.year):
                cands.append((d, len(active_services(cal, exc, d))))
            d += dt.timedelta(days=7)
        if not cands:
            raise RuntimeError(f"GTFS feed has no normal {kind} on or after {start}")
        best = max(n for _, n in cands)
        chosen[kind] = next(day for day, n in cands if n >= NORMAL_SHARE * best)
        counts[kind] = {day.isoformat(): n for day, n in cands}
    return chosen, counts


def service_masks(cal: pd.DataFrame, exc: pd.DataFrame, days: dict[str, dt.date]) -> dict[str, int]:
    """service_id -> day mask (bit0 weekday, bit1 Saturday, bit2 Sunday) for services on any chosen day."""
    masks: dict[str, int] = {}
    for kind, day in days.items():
        for s in active_services(cal, exc, day):
            masks[s] = masks.get(s, 0) | DAY_BITS[kind]
    return masks
