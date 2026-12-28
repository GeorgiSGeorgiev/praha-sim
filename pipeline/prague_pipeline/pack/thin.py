"""The timetable as it is published (docs/schemas.md, transit.bin version 2).

The lines' vertices, one every few metres, were nine tenths of the file: most lie on straight track, and lines
that share a track had its vertices once each. Only those stay that say something, each place once; the web
puts the even ones back in between (web/src/sim/data/transit.ts), within a few centimetres."""

from __future__ import annotations

from pathlib import Path

import numpy as np

from .binfmt import KIND_TRANSIT, Arr, decode_container, encode_container, gzip_bytes

VERSION = 2
TOL_CM = 3.0
"""An even vertex put back lies at most this far from where it was (cm, each way; heights too)."""
DRAPE = 0xFFFF
FILL_MAX = 255


def _off(v: np.ndarray, a: int, b: int) -> float:
    """How far (at most) the values between a and b are from an even course from one to the other."""
    n = b - a
    return float(np.abs(v[a] + (v[b] - v[a]) * np.arange(1, n) / n - v[a + 1 : b]).max()) if n > 1 else 0.0


def keep(start: np.ndarray, xz: np.ndarray, y: np.ndarray, flags: np.ndarray) -> np.ndarray:
    """The vertices to keep (indices): both ends of every shape, and between two of them only even ones."""
    n = len(y)
    x, z, h = xz[0::2].astype(float), xz[1::2].astype(float), y.astype(float)
    drape = y == DRAPE
    need = np.ones(n, bool)
    if n > 2:
        bend = np.zeros(n - 2, bool)
        for v in (x, z, h):
            bend |= np.abs(v[:-2] - 2 * v[1:-1] + v[2:]) > 2
        for v in (drape, flags):
            bend |= (v[1:-1] != v[:-2]) | (v[1:-1] != v[2:])
        need[1:-1] = bend
    ends = np.concatenate([start[:-1], start[1:] - 1]).astype(np.int64)
    need[ends[(ends >= 0) & (ends < n)]] = True
    kept = np.nonzero(need)[0]
    out: list[int] = []
    first = {int(s) for s in start[:-1]}
    for a, b in zip(kept[:-1].tolist(), kept[1:].tolist(), strict=True):
        out.append(a)
        if b - a < 2 or b in first:
            continue
        todo = [(a, b)]
        while todo:
            i, j = todo.pop()
            if j - i > 1 and (
                j - i - 1 > FILL_MAX or max(_off(x, i, j), _off(z, i, j), _off(h, i, j)) > TOL_CM
            ):
                m = (i + j) // 2
                todo += [(m, j), (i, m)]
            elif i != a:
                out.append(i)
    out.extend(kept[-1:].tolist())
    return np.array(out, np.int64)


def thin(blob: bytes) -> bytes:
    """transit.bin version 1 to version 2: section 3 holds the different vertices, how many even ones follow
    each, and which of them every shape runs through; `vertStart` still counts all of them."""
    kind, s = decode_container(blob)
    if kind != KIND_TRANSIT or s[0][0][0] != 1:
        raise ValueError("not a transit.bin of version 1")
    start, xz, y, flags = s[3]
    k = keep(start, xz, y, flags)
    fill = np.diff(k, append=k[-1:] + 1) - 1
    row = np.stack([xz[2 * k], xz[2 * k + 1], y[k], flags[k], fill], 1).astype(np.int64)
    _, at, of = np.unique(row, axis=0, return_index=True, return_inverse=True)
    # numbered in the order in which they are first met: a line runs from one to the next
    order = np.argsort(at, kind="stable")
    no = np.empty(len(at), np.int32)
    no[order] = np.arange(len(at))
    place = row[at[order]]
    meta = s[0][0].copy()
    meta[0] = VERSION
    out: dict[int, list] = {i: list(v) for i, v in s.items()}
    out[0] = [meta]
    out[2] = [Arr(s[2][0], delta=2), s[2][1]]
    out[3] = [
        Arr(start, delta=1),
        Arr(place[:, :2].astype(np.int32).reshape(-1), delta=2),
        Arr(place[:, 2].astype(np.uint16), delta=1),
        place[:, 3].astype(np.uint8),
        place[:, 4].astype(np.uint8),
        Arr(no[of.reshape(-1)].astype(np.int32), delta=1),
    ]
    out[4] = [s[4][0], Arr(s[4][1], delta=1), s[4][2], Arr(s[4][3], delta=1)]
    route, profile, begin, days = s[6]
    out[6] = [route, profile, Arr(begin, delta=1), days]
    return gzip_bytes(encode_container(out, KIND_TRANSIT))


def publish(path: Path) -> tuple[int, int]:
    """Rewrites a published transit.bin.gz; its bytes before and after."""
    blob = path.read_bytes()
    small = thin(blob)
    path.write_bytes(small)
    return len(blob), len(small)
