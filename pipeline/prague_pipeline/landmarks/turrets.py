"""Corner turrets of a tower against the IPR model's own.

The IPR model is a roof model: the renderer hangs a wall under every outer roof edge, so a corner
turret of a gallery comes out as a shaft down to the lowest roof of the building, with an orange
cap. A landmark model that draws the same turret a metre beside it shows two (Old Town Hall, user
2026-12-22). Here the IPR turrets are found by their shape (a fan of small roof faces round one
point), the model's gallery is moved onto them, and each one is clipped down to the roof round it.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import shapely

MAX_R = 2.4  # m: a turret's roof reaches this far from its point (a wider one is a tower of its own)
MIN_R = 0.4
MIN_FAN = 5  # faces round the point: a gable or a hip has fewer
MIN_TURN = 0.7  # ... covering this share of the full circle
CORNER_REACH = 3.0  # an IPR turret this near a model corner is that corner's
MIN_CORNERS = 3  # corners matched before the gallery of four turrets moves (a pair needs both)
CLIP_EXTRA = 0.35  # clip circle beyond the IPR turret's radius (the worker adds 0.4 of its own)
CLIP_TOP = 0.5
SIGNS = {4: [(1, 1), (-1, 1), (-1, -1), (1, -1)], 2: [(1, 0), (-1, 0)]}  # a pair: at the ends


def signs(n: int) -> list[tuple[int, int]]:
    """Turret places in half gallery sizes (u across the front, v front to back)."""
    return SIGNS[2] if n == 2 else SIGNS[4][: min(n, 4)]


@dataclass
class Top:
    """One pointed IPR roof: its point (scene x, z, absolute height), radius and eave height."""

    x: float
    z: float
    y: float
    r: float
    eave: float
    row: int  # building row


def pointed_tops(roof_faces: tuple, near: list[int], area) -> list[Top]:
    """The small pointed roofs of the buildings `near` with their point inside `area`."""
    faces, start = roof_faces
    out: list[Top] = []
    for i in near:
        fans: dict[tuple[int, int, int], list[np.ndarray]] = {}
        for f in faces[start[i] : start[i + 1]]:
            c = shapely.get_coordinates(f, include_z=True)
            k = int(np.argmax(c[:, 2]))
            if np.hypot(c[:, 0] - c[k, 0], c[:, 1] - c[k, 1]).max() > 1.5 * MAX_R:
                continue
            fans.setdefault(tuple(np.round(c[k] * 5).astype(int)), []).append(c)
        for cs in fans.values():
            if len(cs) < MIN_FAN:
                continue
            allc = np.concatenate(cs)
            px, pz, py = allc[int(np.argmax(allc[:, 2]))]
            d = np.hypot(allc[:, 0] - px, allc[:, 1] - pz)
            rim = allc[d > MIN_R]
            if not len(rim) or not shapely.contains_xy(area, px, pz):
                continue
            r = float(np.percentile(np.hypot(rim[:, 0] - px, rim[:, 1] - pz), 80))
            ang = np.arctan2(rim[:, 1] - pz, rim[:, 0] - px)
            turn = len(np.unique(np.floor((ang + math.pi) / (2 * math.pi) * 12).astype(int) % 12)) / 12
            if r > MAX_R or turn < MIN_TURN * 0.8:
                continue
            out.append(Top(float(px), float(pz), float(py), r, float(rim[:, 2].min()), i))
    return out


def corners(p: dict) -> list[tuple[float, float]]:
    """The model's turret centres (web generators/tower.ts `turrets`)."""
    n = int(p.get("turrets") or 0)
    e = p.get("extra") or {}
    gw, gd = e.get("gallery_w_m") or p["w"], e.get("gallery_d_m") or p["d"]
    a = math.radians(p["az"])
    # the frame of geom.ts: u across the front (cos, sin), v along the front bearing (sin, -cos)
    return [
        (
            p["x"] + u * gw / 2 * math.cos(a) + v * gd / 2 * math.sin(a),
            p["z"] + u * gw / 2 * math.sin(a) - v * gd / 2 * math.cos(a),
        )
        for u, v in signs(n)
    ]


def fit(p: dict, tops: list[Top]) -> tuple[list | None, list[Top]]:
    """Match IPR turrets to the model's corners; with enough of them the gallery takes their centre
    and spacing, and the body fills the IPR tower between them, so the roofs that end at its walls
    meet the model. Returns (log row or None, the matched IPR turrets)."""
    used: dict[int, Top] = {}
    for k, (cx, cz) in enumerate(corners(p)):
        best = min(tops, key=lambda t: math.hypot(t.x - cx, t.z - cz), default=None)
        if best is not None and math.hypot(best.x - cx, best.z - cz) <= CORNER_REACH + 0.5:
            used[k] = best
    got = list({id(t): t for t in used.values()}.values())
    n = min(int(p.get("turrets") or 0), 4)
    if len(got) != len(used) or n not in SIGNS or len(got) < min(n, MIN_CORNERS):
        return None, got
    a = math.radians(p["az"])
    sign = signs(n)
    # least squares for the centre and the half sizes along u and v
    rows, rhs = [], []
    for k, t in used.items():
        u, v = sign[k]
        rows.append([1, 0, u * math.cos(a), v * math.sin(a)])
        rhs.append(t.x)
        rows.append([0, 1, u * math.sin(a), -v * math.cos(a)])
        rhs.append(t.z)
    sol, *_ = np.linalg.lstsq(np.array(rows), np.array(rhs), rcond=None)
    x, z, hu, hv = (float(s) for s in sol)
    e = p.setdefault("extra", {})
    old = [e.get("gallery_w_m") or p["w"], e.get("gallery_d_m") or p["d"]]
    log = [round(x - p["x"], 1), round(z - p["z"], 1), *old, round(2 * hu, 2), round(2 * hv, 2)]
    if n == 2:  # a pair at the ends of a slab: the pair moves, the slab stays
        e["gallery_w_m"] = round(2 * hu, 2)
    else:
        p["x"], p["z"] = round(x, 2), round(z, 2)
        e["gallery_w_m"], e["gallery_d_m"] = round(2 * hu, 2), round(2 * hv, 2)
        p["w"], p["d"] = round(max(p["w"], 2 * hu), 2), round(max(p["d"], 2 * hv), 2)
    p["turretD"] = max(float(p.get("turretD") or 0.0), round(2 * float(np.mean([t.r for t in got])), 2))
    return log, got


def clip(t: Top, floor: float) -> list[float]:
    """The clip row of one IPR turret: a circle round it, from `floor` up to its point."""
    r = round(t.r + CLIP_EXTRA, 2)
    return [round(t.x, 2), round(t.z, 2), r, round(floor, 2), r, r, 0.0, 0, round(t.y + CLIP_TOP, 2)]


def clipped(t: Top, rows: list[list[float]]) -> bool:
    """Is the whole roof of `t` inside one clip (placement.py clip rows), so the worker drops it?"""
    for x, z, _r, y0, hw, hd, az, sides, top in rows:
        if t.y <= y0 or t.y > top:
            continue
        a = math.radians(az)
        ok = True
        for k in range(8):
            q = 2 * math.pi * k / 8
            dx, dz = t.x + t.r * math.cos(q) - x, t.z + t.r * math.sin(q) - z
            u = dx * math.cos(a) + dz * math.sin(a)
            v = dx * math.sin(a) - dz * math.cos(a)
            if sides == 4:
                ok &= abs(u) <= hw + 0.4 and abs(v) <= hd + 0.4
            else:
                ok &= math.hypot(u, v) <= min(hw, hd) + 0.4
        if ok:
            return True
    return False
