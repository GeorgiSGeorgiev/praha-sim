"""Gilding of a big roof (part type `crest`): a railing round its flat top and rows of studs on its steep
sides, read off the measured IPR roof faces above `above_m`.

A side of a curved roof is many triangles. All faces that look the same way share one grid (columns along
the eave, rows at equal distances up the slope), so the pattern runs on from triangle to triangle and no
triangle is left bare (user 2026-12-23: "ornaments are not drawn on many locations").
"""

from __future__ import annotations

import numpy as np
import shapely

EDGE_M = 0.7  # studs keep this far from the edges of their side
SIDE_DEG = 25.0  # faces within this of a side's bearing belong to it
MIN_SIDE_M2 = 12.0
MIN_SLOPE = 0.25  # flatter strips round the top stay plain


def _plane(c: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(gradient x, gradient z, height) at the face's middle, and that middle."""
    o = c.mean(axis=0)
    a = np.column_stack([c[:, :2] - o[:2], np.ones(len(c))])
    k, *_ = np.linalg.lstsq(a, c[:, 2], rcond=None)
    return k, o


def sides(faces: list[np.ndarray]) -> list[list[tuple[np.ndarray, np.ndarray, np.ndarray]]]:
    """Steep faces grouped by the bearing they look to: [(corners, plane, middle)], largest side first."""
    rows = []
    for c in faces:
        k, o = _plane(c)
        rows.append((float(shapely.area(shapely.Polygon(c[:, :2]))), np.arctan2(k[1], k[0]), (c, k, o)))
    out: list[tuple[float, list]] = []
    for area, bearing, row in sorted(rows, key=lambda r: -r[0]):
        for g in out:
            if abs((bearing - g[0] + np.pi) % (2 * np.pi) - np.pi) < np.radians(SIDE_DEG):
                g[1].append(row)
                break
        else:
            if area > 0.5:
                out.append((bearing, [row]))
    return [g for _, g in out]


def levels(side: list, low: float, grid: float) -> list[float]:
    """Heights of the rows: one `grid` apart measured up the (bent) slope."""
    top = max(float(c[:, 2].max()) for c, _, _ in side)
    ys = np.arange(low, top, 0.1)
    area = np.zeros(len(ys))
    run = np.zeros(len(ys))
    for c, k, _ in side:
        m = np.hypot(k[0], k[1])
        a = shapely.area(shapely.Polygon(c[:, :2]))
        on = (ys >= c[:, 2].min()) & (ys <= c[:, 2].max())
        area[on] += a
        run[on] += a * np.hypot(1.0, m) / max(m, 1e-3)  # metres up the slope for a metre of height
    s = np.cumsum(np.where(area > 0, run / np.maximum(area, 1e-6), 1.0)) * 0.1
    n = max(1, int(round(s[-1] / grid))) if len(s) else 0
    return [float(np.interp(s[-1] * (i + 0.5) / n, s, ys)) for i in range(n)]


def studs(faces: list[np.ndarray], low: float, grid: float) -> list[list[float]]:
    """[x, z, y, nx, ny, nz] of every stud on the steep faces above `low`."""
    out: list[list[float]] = []
    for side in sides(faces):
        k0 = side[0][1]
        up = np.array(k0[:2]) / np.hypot(*k0[:2])
        along = np.array([-up[1], up[0]])
        flat = shapely.union_all([shapely.make_valid(shapely.Polygon(c[:, :2])) for c, _, _ in side])
        if shapely.area(flat) < MIN_SIDE_M2:
            continue
        slant = np.hypot(1.0, np.hypot(*k0[:2]))
        inner = shapely.buffer(shapely.buffer(flat, 0.05), -EDGE_M / slant - 0.05)
        o = side[0][2][:2]
        vs = np.concatenate([(c[:, :2] - o) @ along for c, _, _ in side])
        v0, v1 = float(vs.min()), float(vs.max())
        n = max(1, int(round((v1 - v0) / grid)))
        step = (v1 - v0) / n
        for r, y in enumerate(levels(side, low, grid)):
            taken: set[int] = set()
            for c, k, m in side:
                if not c[:, 2].min() - 0.05 <= y <= c[:, 2].max() + 0.05:
                    continue
                poly = shapely.buffer(shapely.make_valid(shapely.Polygon(c[:, :2])), 0.03)
                rise = float(k[:2] @ up)
                if rise < 1e-3:
                    continue
                for i in range(n + r % 2):
                    if i in taken:
                        continue
                    v = v0 + step * (i + (0.0 if r % 2 else 0.5))
                    at = o + along * v
                    u = (y - k[2] - float(k[:2] @ (at - m[:2]))) / rise
                    x, z = at + up * u
                    if shapely.contains_xy(poly, x, z) and shapely.contains_xy(inner, x, z):
                        nrm = np.array([-k[0], 1.0, -k[1]])
                        nrm /= np.linalg.norm(nrm)
                        out.append([round(float(t), 2) for t in (x, z, y, *nrm)])
                        taken.add(i)
    return out


def crest(p: dict, rows: list[int], roof_faces: tuple | None, base: float) -> dict | None:
    if roof_faces is None:
        return None
    f, start = roof_faces
    low = base + p["above"]
    lines, steep = [], []
    for i in rows:
        for q in f[start[i] : start[i + 1]]:
            c = shapely.get_coordinates(q, include_z=True)
            if c[:, 2].max() < low + 0.5:
                continue
            if "radius" in p and np.hypot(*(c[:, :2].mean(axis=0) - (p["x"], p["z"]))) > p["radius"]:
                continue
            if np.ptp(c[:, 2]) < 0.4:
                if shapely.area(q) > 60:
                    ring = shapely.LineString(shapely.get_exterior_ring(q)).simplify(0.4)
                    y = round(float(c[:, 2].mean()), 2)
                    k = np.asarray(ring.coords)[:, :2]
                    lines.append([[round(float(a), 2), round(float(b), 2), y] for a, b in k])
            elif shapely.area(q) > 0.3 and np.hypot(*_plane(c)[0][:2]) > MIN_SLOPE:
                steep.append(c)
    dots = studs(steep, low, p.get("grid", 2.6))
    if not lines and not dots:
        return None
    return {"type": "crest", "name": p.get("name"), "lines": lines, "studs": dots, "y0": round(base, 2),
            **({"colours": p["colours"]} if p.get("colours") else {})}  # fmt: skip
