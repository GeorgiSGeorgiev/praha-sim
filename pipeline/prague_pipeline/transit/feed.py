"""Reading the PID GTFS zip: small tables whole, stop_times and shapes in chunks (the feed covers all of
Central Bohemia)."""

from __future__ import annotations

import zipfile
from collections.abc import Iterator

import numpy as np
import pandas as pd

CHUNK = 2_000_000
MODES = (0, 1, 2, 3, 4, 7, 11)  # tram, metro, rail, bus, ferry, funicular, trolleybus
MODE_NAME = {0: "tram", 1: "metro", 2: "rail", 3: "bus", 4: "ferry", 7: "funicular", 11: "trolleybus"}
MODE_COLOR = {  # display defaults when GTFS has no route_color
    0: 0x7A0603, 1: 0x808080, 2: 0x1F4E9C, 3: 0x007DA8, 4: 0x0095DA, 7: 0x7A0603, 11: 0xCC1F2D,
}  # fmt: skip


def map_route_type(t: int) -> int | None:
    """GTFS basic and extended (HVT) route types to the seven modes; None for types we do not draw."""
    if t in MODES:
        return int(t)
    if 100 <= t < 200:
        return 2
    if 200 <= t < 400 or 700 <= t < 800 or 1500 <= t < 1600:
        return 3
    if 400 <= t < 500:
        return 1
    if t == 800:
        return 11
    if 900 <= t < 1000:
        return 0
    if 1000 <= t < 1100:
        return 4
    if t == 1400:
        return 7
    return None


def table(zf: zipfile.ZipFile, name: str, usecols=None, dtype=None) -> pd.DataFrame | None:
    if name not in zf.namelist():
        return None
    with zf.open(name) as f:
        return pd.read_csv(f, usecols=usecols, dtype=dtype, encoding="utf-8-sig", low_memory=False)


def chunks(zf: zipfile.ZipFile, name: str, usecols: list[str], dtype=None) -> Iterator[pd.DataFrame]:
    cols = set(usecols)
    with zf.open(name) as f:
        yield from pd.read_csv(
            f,
            usecols=lambda c: c in cols,
            dtype=dtype,
            chunksize=CHUNK,
            encoding="utf-8-sig",
            low_memory=False,
        )


def seconds(col: pd.Series) -> np.ndarray:
    """H:MM:SS (hours may exceed 23) to int32 seconds; blank -> -1."""
    s = col.fillna("").astype(str).str.strip()
    parts = s.str.split(":", expand=True)
    if parts.shape[1] < 3:
        return np.full(len(s), -1, dtype=np.int32)
    p = parts.iloc[:, :3].apply(pd.to_numeric, errors="coerce")
    v = p.iloc[:, 0] * 3600 + p.iloc[:, 1] * 60 + p.iloc[:, 2]
    return v.fillna(-1).to_numpy(dtype=np.int32)


def read_stop_times(
    zf: zipfile.ZipFile, trip_index: pd.Index, stop_index: pd.Index, near_stop: np.ndarray
) -> pd.DataFrame:
    """Rows of `stop_times.txt` for trips that call at a stop where `near_stop` (per stop code) is true.

    Two passes so memory stays small: the first finds the trips, the second keeps all their rows (the cut
    needs the stop outside the area on each side). Columns: trip (code in `trip_index`), stop (code in
    `stop_index`), seq, arr, dep (s, -1 blank), dist (shape_dist_traveled, NaN blank); sorted by trip, seq."""
    touch = np.zeros(len(trip_index), dtype=bool)
    for ch in chunks(zf, "stop_times.txt", ["trip_id", "stop_id"], dtype=str):
        t = trip_index.get_indexer(ch["trip_id"])
        s = stop_index.get_indexer(ch["stop_id"])
        ok = (t >= 0) & (s >= 0)
        ok[ok] = near_stop[s[ok]]
        touch[t[ok]] = True
    cols = ["trip_id", "stop_id", "stop_sequence", "arrival_time", "departure_time", "shape_dist_traveled"]
    out = []
    for ch in chunks(zf, "stop_times.txt", cols, dtype={"trip_id": str, "stop_id": str}):
        t = trip_index.get_indexer(ch["trip_id"])
        keep = (t >= 0) & touch[np.maximum(t, 0)]
        ch, t = ch[keep], t[keep]
        if not len(ch):
            continue
        dist = ch["shape_dist_traveled"] if "shape_dist_traveled" in ch else pd.Series(np.nan, index=ch.index)
        out.append(
            pd.DataFrame(
                {
                    "trip": t.astype(np.int32),
                    "stop": stop_index.get_indexer(ch["stop_id"]).astype(np.int32),
                    "seq": ch["stop_sequence"].to_numpy(dtype=np.int32),
                    "arr": seconds(ch["arrival_time"]),
                    "dep": seconds(ch["departure_time"]),
                    "dist": pd.to_numeric(dist, errors="coerce").to_numpy(dtype=np.float32),
                }
            )
        )
    if not out:
        return pd.DataFrame({k: np.empty(0, np.int32) for k in ("trip", "stop", "seq", "arr", "dep")})
    st = pd.concat(out, ignore_index=True)
    return st.sort_values(["trip", "seq"], kind="stable", ignore_index=True)
