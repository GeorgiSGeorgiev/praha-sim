"""10_transit: service-day choice, cutting, pattern and profile dedup, day-mask merge (synthetic GTFS)."""

from __future__ import annotations

import datetime as dt
import io
import zipfile

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.transit import build as tb
from prague_pipeline.transit import calendar as cal
from prague_pipeline.transit import cut, feed

TODAY = dt.date(2026, 12, 2)  # a Wednesday
AREA = shapely.box(-50, -50, 250, 50)  # stops A, B, C are inside


def _identity(lon, lat):
    return np.asarray(lon, dtype=float), np.asarray(lat, dtype=float)


def _csv(rows: list[dict]) -> str:
    return pd.DataFrame(rows).to_csv(index=False)


def make_zip(
    trips: list[dict], stop_times: list[dict], calendar_dates: list[dict] | None = None
) -> zipfile.ZipFile:
    stops = {"X": -1000, "A": 0, "B": 100, "C": 200, "D": 1000, "E": -5000}
    files = {
        "stops.txt": _csv(
            [
                {"stop_id": k, "stop_name": f"Stop {k}", "stop_lat": 0, "stop_lon": x, "location_type": 0}
                for k, x in stops.items()
            ]
        ),
        "routes.txt": _csv(
            [
                {"route_id": "T1", "route_short_name": "1", "route_long_name": "Tram", "route_type": 0},
                {
                    "route_id": "B1",
                    "route_short_name": "100",
                    "route_long_name": "Bus",
                    "route_type": 700,
                    "route_color": "0A0B0C",
                },
            ]
        ),
        "trips.txt": _csv(trips),
        "stop_times.txt": _csv(stop_times),
        "calendar.txt": _csv(
            [
                {"service_id": "W1", "monday": 1, "tuesday": 1, "wednesday": 1, "thursday": 1, "friday": 1,
                 "saturday": 0, "sunday": 0, "start_date": 20261101, "end_date": 20270131},
                {"service_id": "W2", "monday": 1, "tuesday": 1, "wednesday": 1, "thursday": 1, "friday": 1,
                 "saturday": 0, "sunday": 0, "start_date": 20261101, "end_date": 20270131},
                {"service_id": "S", "monday": 0, "tuesday": 0, "wednesday": 0, "thursday": 0, "friday": 0,
                 "saturday": 1, "sunday": 1, "start_date": 20261101, "end_date": 20270131},
            ]
        ),
        "shapes.txt": _csv(
            [
                {"shape_id": "s1", "shape_pt_lat": 0, "shape_pt_lon": x, "shape_pt_sequence": i,
                 "shape_dist_traveled": (x + 1000) / 1000}
                for i, x in enumerate([-1000, -500, 0, 500, 1000])
            ]
        ),
    }  # fmt: skip
    if calendar_dates:
        files["calendar_dates.txt"] = _csv(calendar_dates)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for k, v in files.items():
            z.writestr(k, v)
    return zipfile.ZipFile(io.BytesIO(buf.getvalue()))


def _times(trip: str, stops: list[str], start: int, dwell: int = 0) -> list[dict]:
    rows, t = [], start
    xs = {"X": -1000, "A": 0, "B": 100, "C": 200, "D": 1000, "E": -5000}
    for i, s in enumerate(stops):
        h = lambda v: f"{v // 3600}:{v % 3600 // 60:02d}:{v % 60:02d}"  # noqa: E731
        rows.append(
            {
                "trip_id": trip,
                "stop_id": s,
                "stop_sequence": i + 1,
                "arrival_time": h(t),
                "departure_time": h(t + dwell),
                "shape_dist_traveled": (xs[s] + 1000) / 1000,
            }
        )
        t += dwell + 60
    return rows


def _trip(tid: str, svc: str, route: str = "T1", shape: str = "s1") -> dict:
    return {"trip_id": tid, "route_id": route, "service_id": svc, "shape_id": shape}


# calendar ----------------------------------------------------------------------------------------
def test_easter_and_holidays():
    assert cal.easter_sunday(2026) == dt.date(2026, 4, 5)
    assert cal.easter_sunday(2027) == dt.date(2027, 3, 28)
    h = cal.czech_holidays(2027)
    assert dt.date(2027, 3, 29) in h and dt.date(2027, 3, 26) in h and dt.date(2027, 12, 24) in h


def test_service_days_skip_exceptional_and_holiday_dates():
    z = make_zip(
        [_trip("t1", "W1")],
        _times("t1", ["A", "B"], 3600),
        # on Wed 2 Dec one weekday service is withdrawn: half service, so the next Wednesday is the normal one
        [{"service_id": "W2", "date": 20261202, "exception_type": 2}],
    )
    c, e = cal.prepare_calendar(feed.table(z, "calendar.txt"), feed.table(z, "calendar_dates.txt"))
    days, counts = cal.pick_days(c, e, TODAY)
    assert days["weekday"] == dt.date(2026, 12, 9)
    assert days["saturday"] == dt.date(2026, 12, 5) and days["sunday"] == dt.date(2026, 12, 6)
    assert counts["weekday"]["2026-12-02"] == 1 and counts["weekday"]["2026-12-09"] == 2
    # Saturday 26 Dec is a public holiday: the next Saturday is chosen
    days2, _ = cal.pick_days(c, e, dt.date(2026, 12, 26))
    assert days2["saturday"] == dt.date(2027, 1, 2) and days2["weekday"] == dt.date(2026, 12, 30)
    masks = cal.service_masks(c, e, days)
    assert masks["W1"] == 1 and masks["S"] == 6


# cutting ------------------------------------------------------------------------------------------
def test_kept_runs_longest_run_plus_one_each_side():
    trip = np.array([0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 2])
    inside = np.array([0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 1, 1], dtype=bool)
    # trip 0: the run of two (rows 4-5) wins, plus rows 3 and 6; trip 1 never enters; trip 2 is all inside
    assert cut.kept_runs(trip, inside) == [(3, 7), (9, 12)]


def test_cut_trip_keeps_inside_run_and_neighbours():
    z = make_zip(
        [_trip("t1", "W1"), _trip("t2", "W1"), _trip("t3", "W1")],
        _times("t1", ["E", "X", "A", "B", "C", "D"], 3600)
        + _times("t2", ["E", "X"], 3600)  # never inside: dropped
        + _times("t3", ["B"], 4000),  # one stop: dropped
    )
    t = tb.build(z, AREA, TODAY, _identity)
    assert len(t.patterns) == 1 and len(t.trips) == 1
    _, stops, dist = t.patterns[0]
    assert [t.stops.loc[s, "stop_id"] for s in stops] == ["X", "A", "B", "C", "D"]
    assert (
        dist == sorted(dist) and dist[0] == 0 and dist[-1] == 200000
    )  # 2 km of shape between X and D, in cm
    shape = t.shapes[0][1]
    assert shape[0, 0] == -1000 and shape[-1, 0] == 1000 and (np.diff(shape[:, 0]) > 0).all()


def test_shape_cut_between_first_and_last_kept_stop():
    z = make_zip([_trip("t1", "W1")], _times("t1", ["A", "B", "C"], 3600))
    t = tb.build(z, AREA, TODAY, _identity)
    shape = t.shapes[0][1]
    assert shape[0, 0] == 0 and shape[-1, 0] == 200 and len(shape) == 2
    assert t.patterns[0][2] == [0, 10000, 20000]


def test_trip_without_shape_joins_stops():
    z = make_zip([_trip("t1", "W1", shape="")], _times("t1", ["A", "B", "C"], 3600))
    t = tb.build(z, AREA, TODAY, _identity)
    assert t.meta["patterns_without_shape"] == 1
    assert t.shapes[0][1].tolist() == [[0, 0], [100, 0], [200, 0]]
    assert any("no GTFS shape" in w for w in t.warnings)


def test_projection_is_monotone_and_hints_disambiguate_an_out_and_back_shape():
    out_and_back = np.array([[0.0, 0.0], [1000.0, 0.0], [1000.0, 5.0], [0.0, 5.0]])
    pts = np.array([[500.0, 2.0], [900.0, 2.0], [500.0, 3.0]])
    pos, _ = cut.project_monotone(out_and_back, pts, None)
    assert (np.diff(pos) >= 0).all()
    hinted, _ = cut.project_monotone(out_and_back, pts[[0, 2]], np.array([500.0, 1505.0]))
    assert hinted[0] < 600 and hinted[1] > 1400  # the same place, on the way out and on the way back
    assert cut.shape_unit(2000.0, 2.0) == 1000.0 and cut.shape_unit(2000.0, 2000.0) == 1.0
    assert cut.shape_unit(2000.0, 7.0) is None


# dedup ---------------------------------------------------------------------------------------------
def test_patterns_profiles_and_day_masks_merge():
    st = (
        _times("w1", ["A", "B", "C"], 3600)
        + _times("w2", ["A", "B", "C"], 7200)  # same offsets, later: shares the profile
        + _times("w3", ["A", "B", "C"], 9000, dwell=20)  # different dwell: new profile, same pattern
        + _times("s1", ["A", "B", "C"], 3600)  # Saturday trip at the same time as w1: one trip, two days
        + _times("b1", ["A", "C"], 3600)  # a bus on the same shape: its own pattern and shape (mode differs)
    )
    z = make_zip(
        [_trip("w1", "W1"), _trip("w2", "W1"), _trip("w3", "W1"), _trip("s1", "S"), _trip("b1", "W1", "B1")],
        st,
    )
    t = tb.build(z, AREA, TODAY, _identity)
    assert len(t.patterns) == 2 and len(t.profiles) == 3 and len(t.shapes) == 2
    tr = t.trips
    assert tr["start"].is_monotonic_increasing
    at_3600 = tr[(tr["start"] == 3600) & (tr["route"] == t.routes.index[t.routes["short"] == "1"][0])]
    assert len(at_3600) == 1 and int(at_3600["days"].iloc[0]) == 1 | 2 | 4  # weekday + Saturday + Sunday
    assert len(tr) == 4 and set(tr["days"]) == {7, 1}  # w1/s1 merged (7), w2, w3, b1 weekday only (1)
    bus = t.routes[t.routes["short"] == "100"].iloc[0]
    assert bus["mode"] == 3 and bus["color"] == 0x0A0B0C  # extended type 700 -> bus; route_color parsed
    assert t.routes[t.routes["short"] == "1"].iloc[0]["color"] == feed.MODE_COLOR[0]
    for _, arr, dep in t.profiles:
        assert len(arr) == len(dep) and all(d >= a for a, d in zip(arr, dep, strict=True))
        assert arr == sorted(arr) and arr[0] == 0
    by_mode = tb.counts_by_mode(t)
    assert by_mode["tram"]["trips"] == 3 and by_mode["bus"]["trips"] == 1


def test_route_type_mapping():
    assert [feed.map_route_type(t) for t in (0, 1, 2, 3, 4, 7, 11, 800, 700, 109, 1400, 1000, 400, 1200)] == [
        0, 1, 2, 3, 4, 7, 11, 11, 3, 2, 7, 4, 1, None,
    ]  # fmt: skip


def test_time_fixes_blank_and_decreasing_times():
    a, d = tb._fix_times(np.array([100, -1, 400]), np.array([110, -1, 400]))
    assert a.tolist() == [100, 250, 400] and (d >= a).all()
    a, d = tb._fix_times(np.array([100, 90, 400]), np.array([100, 95, 400]))
    assert a.tolist() == [100, 100, 400]  # a time that goes backwards is held
    assert feed.seconds(pd.Series(["25:10:05", "", "0:00:09"])).tolist() == [90605, -1, 9]
