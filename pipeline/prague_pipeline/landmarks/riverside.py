"""The river walls and the stairs of a bridge: walls that the ground model only has as a steep slope.

`embankment`: an ashlar wall along a line at its foot (docs/film-shoots.md: the round windows in the vaults of
Rašínovo nábřeží). The terrain gives where the slope begins and ends every few metres; the web draws the
wall at its foot and closes the top back to the street. `stairs`: from Kampa to Charles Bridge.
"""

from __future__ import annotations

import math
from collections.abc import Callable

import numpy as np

from ..pack.frame import wgs84_to_scene
from .parts import CONVERTERS, num

STEP_M = 3.0
OUT_M = 22.0  # the line is drawn near the foot; the slope is looked for this far to the river ...
IN_M = 30.0  # ... and to the street
PROBE_M = 0.5
RISE_M = 0.45  # over the quay here the slope has begun
LEVEL_GRADE = 0.35  # less than this per metre is the street above
MIN_WALL_M = 2.5
SMOOTH = 9
PROUD_M = 0.35  # the wall stands a little before the slope, so nothing of it shows

Sample = Callable[[np.ndarray, np.ndarray], np.ndarray]


def _xz(q: dict) -> tuple[float, float]:
    x, z = wgs84_to_scene(float(q["lon"]), float(q["lat"]))
    return float(x), float(z)


def _median(v: np.ndarray, n: int) -> np.ndarray:
    pad = np.pad(v, n // 2, mode="edge")
    return np.median(np.lib.stride_tricks.sliding_window_view(pad, n), axis=1)


def _smooth(v: np.ndarray) -> np.ndarray:
    pad = np.pad(_median(v, SMOOTH), SMOOTH // 2, mode="edge")
    return np.convolve(pad, np.full(SMOOTH, 1 / SMOOTH), mode="valid")


def trace(sample: Sample, a: tuple[float, float], b: tuple[float, float]) -> list[list[list[float]]]:
    """Stretches of wall [x, z, foot, top, depth of the slope] along a-b; the street is to the left of the way
    (a river that runs beside the way from a to b lies to its right)."""
    length = math.hypot(b[0] - a[0], b[1] - a[1])
    n = max(2, int(length / STEP_M) + 1)
    t = np.linspace(0, 1, n)
    px, pz = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
    ux, uz = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    ix, iz = uz, -ux  # to the street (left of the way, scene z is south)
    d = np.arange(-OUT_M, IN_M + 0.01, PROBE_M)
    x = px[:, None] + ix * d[None, :]
    z = pz[:, None] + iz * d[None, :]
    lev = sample(x.ravel(), z.ravel()).reshape(x.shape)
    foot, top, back = (np.full(n, np.nan) for _ in range(3))
    k2 = int(2 / PROBE_M)
    for i in range(n):
        row = lev[i]
        steep = np.flatnonzero(row[k2:] - row[:-k2] > 1.6)  # the slope climbs 1.6 m in 2 m
        if not len(steep):
            continue
        s = int(steep[0])
        low = float(np.median(row[max(0, s - k2) : s + 1]))
        up = np.flatnonzero(row[s:] > low + RISE_M)
        if not len(up):
            continue
        j = s + int(up[0])
        e = j
        while e + k2 < len(row) and row[e + k2] - row[e] > LEVEL_GRADE * 2:
            e += 1
        if row[e] - low < MIN_WALL_M:
            continue
        foot[i], top[i], back[i] = d[j], row[e], d[e]
        lev[i, 0] = low
    out: list[list[list[float]]] = []
    good = np.isfinite(foot)
    i = 0
    while i < n:
        if not good[i]:
            i += 1
            continue
        j = i
        while j < n and good[j]:
            j += 1
        if j - i >= 4:
            f, y = _smooth(foot[i:j]) - PROUD_M, _smooth(top[i:j])
            low, e = _smooth(lev[i:j, 0]), np.maximum(back[i:j], _median(back[i:j], SMOOTH))
            rows = np.column_stack([px[i:j] + ix * f, pz[i:j] + iz * f, low, y, e - f + 0.8])
            out.append(rows.round(2).tolist())
        i = j
    return out


def on_wall(runs: list[list[list[float]]], x: float, z: float) -> dict | None:
    """The point of the wall nearest to (x, z): where it is, the way it looks (nx, nz), its foot and top."""
    best = None
    for r in runs:
        for p, q in zip(r[:-1], r[1:], strict=True):
            vx, vz = q[0] - p[0], q[1] - p[1]
            m = math.hypot(vx, vz)
            u = min(max(((x - p[0]) * vx + (z - p[1]) * vz) / m**2, 0.0), 1.0)
            sx, sz = p[0] + u * vx, p[1] + u * vz
            d = math.hypot(sx - x, sz - z)
            if best is None or d < best["d"]:
                w = [p[k] + u * (q[k] - p[k]) for k in (2, 3)]
                best = {"d": d, "x": sx, "z": sz, "nx": -vz / m, "nz": vx / m, "foot": w[0], "top": w[1]}
    return best


def embankment(p: dict, x0: float, z0: float, t: str = "embankment") -> dict:
    a, b = _xz(p["from"]), _xz(p["to"])
    return {
        "type": t,
        "name": p.get("name"),
        "x": round((a[0] + b[0]) / 2, 2),
        "z": round((a[1] + b[1]) / 2, 2),
        "plan": "rect",
        "w": 4.0,
        "d": round(math.hypot(b[0] - a[0], b[1] - a[1]), 1),
        "az": 0.0,
        "_line": (a, b),
        "_vaults": [
            (*_xz(v), num(v.get("w_m")) or 5.0, num(v.get("h_m")) or 4.4) for v in p.get("vaults") or []
        ],
    }


def stairs(p: dict, x0: float, z0: float, t: str = "stairs") -> dict:
    x, z = _xz(p)
    return {
        "type": t,
        "name": p.get("name"),
        "x": round(x, 2),
        "z": round(z, 2),
        "plan": "rect",
        "w": num(p["width_m"]),
        "d": num(p["depth_m"]),
        "az": num(p["azimuth_deg"]),
        "steps": int(num(p["steps"])),
        "bodyTop": num(p["height_m"]),
    }


def place(
    p: dict, ground_at: Callable[[float, float], float], deck_snap: Callable | None, ground: float
) -> None:
    """Heights and positions on the ground and, for the stairs, on the drawn side of the bridge."""
    if p["type"] == "embankment":
        at = np.vectorize(ground_at, otypes=[float])
        runs = trace(at, *p.pop("_line"))
        p["runs"] = runs
        p["vaults"] = []
        for x, z, w, h in p.pop("_vaults"):
            q = on_wall(runs, x, z)
            if q is None or q["d"] > 12:
                continue
            p["vaults"].append([round(q[k], 3) for k in ("x", "z", "nx", "nz", "foot")] + [w, h])
        p["y0"] = round(min((q[2] for r in runs for q in r), default=ground), 2)
        return
    p["y0"] = round(float(ground_at(p["x"], p["z"])), 2)
    if deck_snap is None:
        return
    r = deck_snap(p["x"], p["z"])
    if r is None:
        return
    x, z, dx, dz, half, y = r
    nx, nz = -dz, dx
    side = 1.0 if (p["x"] - x) * nx + (p["z"] - z) * nz >= 0 else -1.0
    p["x"], p["z"] = round(x + side * nx * (half + 0.1), 2), round(z + side * nz * (half + 0.1), 2)
    p["az"] = round(math.degrees(math.atan2(side * nx, -side * nz)) % 360, 2)
    # (the foot is where the lowest step ends)
    f = float(ground_at(p["x"] + side * nx * p["d"], p["z"] + side * nz * p["d"]))
    p["y0"] = round(f, 2)
    p["bodyTop"] = round(y - f, 2)


CONVERTERS |= {"embankment": embankment, "stairs": stairs}
