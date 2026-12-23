"""Composed fronts on every outer wall of a landmark's own building (part type `fronts`).

One curated entry describes how the walls look (`tiers`, docs/landmark-models.md); the walls come from
the building's outline and their height from the measured IPR roof standing on them, so a front never
stands beside its wall, sticks out over the roof or leaves a strip bare. Party walls and slivers are
left out. The tiers are written for the entry's own `eave_m`: on a wall of nearly that height they are
stretched to it, on a clearly lower one (an aisle, a porch) the upper tiers are dropped.
"""

from __future__ import annotations

import math

import numpy as np
import shapely

from .walls import PROUD_M

MIN_LEN_M = 4.0
SAMPLE_M = 1.0  # wall tops are read this often along the wall ...
INSIDE_M = 0.35  # ... this far inside it
PARTY_M = 1.0  # a wall with another building this close outside is a party wall
PARTY_LOW = 0.6  # ... unless that building is lower than this share of the wall
STRETCH = (0.8, 1.3)  # tiers follow the wall's height within this
MIN_TOP_M = 3.0
LAID_FLAT_M = 1.0  # a wall's front may stand this much over the roof drawn behind it (an attic)
SIMPLIFY_M = 0.35  # small steps of the outline are one wall (within PROUD_M + a hand)


def _roof_at(faces: np.ndarray, x: float, z: float) -> float | None:
    """The lowest IPR roof surface over a point (the eave of the wall below, not a tower above it)."""
    p = shapely.Point(x, z)
    best = None
    for f in faces:
        if not shapely.intersects(f, p):
            continue
        c = shapely.get_coordinates(f, include_z=True)
        a = np.column_stack([c[:, 0] - x, c[:, 1] - z, np.ones(len(c))])
        k, *_ = np.linalg.lstsq(a, c[:, 2], rcond=None)
        y = float(k[2])
        best = y if best is None else min(best, y)
    return best


def _walls(poly, min_len: float, courts: bool) -> list[tuple[np.ndarray, np.ndarray, np.ndarray]]:
    """(start, end, outward normal) of the walls, seen from outside from left to right."""
    out = []
    for part in shapely.get_parts(poly):
        if part.geom_type != "Polygon":
            continue
        part = shapely.geometry.polygon.orient(part, 1.0)
        for ring in [part.exterior, *(part.interiors if courts else [])]:
            c = np.asarray(shapely.LineString(ring.coords).simplify(SIMPLIFY_M).coords)[:, :2]
            for a, b in zip(c[:-1], c[1:], strict=True):
                d = b - a
                length = float(np.hypot(*d))
                if length >= min_len:
                    out.append((a, b, np.array([d[1], -d[0]]) / length))
    return out


def _fit_tiers(tiers: list[dict], eave: float, top: float, stretch: bool = False) -> list[dict]:
    """The tiers for a wall of height `top`, written for one of height `eave`."""
    k = top / eave
    if not stretch and not STRETCH[0] <= k <= STRETCH[1]:
        tiers = [t for t in tiers if t["to"] <= top + 0.3 * (t["to"] - t["from"])] if k < 1 else tiers
        if not tiers:
            return []
        k = min(top / max(t["to"] for t in tiers), STRETCH[1])
    out = []
    for t in tiers:
        q = dict(t)
        for key in ("from", "to", "h", "sill"):
            if key in q:
                q[key] = round(q[key] * k, 2)
        out.append(q)
    return out


def _stretches(a: np.ndarray, b: np.ndarray, taken: list, towers: list) -> list[tuple]:
    """(from, to, height limit or None) along a wall: without the stretches another front of the record
    stands on, and cut where a tower model stands: under it the wall ends at the model's foot (absolute
    height), and there is none where the model starts at the ground."""
    length = float(np.hypot(*(b - a)))
    u = (b - a) / length
    n = np.array([u[1], -u[0]])
    cuts: list[tuple[float, float, float | None]] = []
    for t in taken:
        q = np.asarray(t, dtype=float) - a
        along = np.clip(q @ u, 0, length)
        off = np.interp(
            along, *zip(*sorted(zip((q @ u).tolist(), (q @ n).tolist(), strict=True)), strict=True)
        )
        if np.abs(off).max() <= 1.0 and np.ptp(along) > 0.2:
            lo, hi = sorted((q @ u).tolist())
            cuts.append((lo, hi, None))
    line = shapely.LineString([a - n * 0.5, b - n * 0.5])
    for poly, foot in towers:
        inside = shapely.intersection(line, poly)
        if shapely.length(inside) > 0.5:
            along = (shapely.get_coordinates(inside) - a) @ u
            cuts.append((float(along.min()), float(along.max()), foot))
    out, at = [], 0.0
    for lo, hi, foot in sorted(cuts, key=lambda c: c[0]):
        lo, hi = max(lo, at), min(hi, length)
        if hi <= lo:
            continue
        out.append((at, lo, None))
        if foot is not None:
            out.append((lo, hi, foot))
        at = hi
    out.append((at, length, None))
    return [r for r in out if r[1] - r[0] > 0.01]


STEP_M = 2.2  # a jump of the roof along the wall between two samples ...
STEP_AT_M = 0.5  # ... this far apart


def drawn_roof(parts: list[dict]) -> np.ndarray:
    """The roofs of the record's own bodies as they are drawn: laid flat round its towers (body.py)."""
    tris = [
        t
        for p in parts
        if p.get("type") == "body"
        for q in (p, *(p.get("areas") or []))
        for t in q["roofTris"]
    ]
    if not tris:
        return np.array([], dtype=object)
    v = np.asarray(tris, dtype=float).reshape(-1, 3, 3)[:, :, [0, 2, 1]]
    return shapely.polygons(np.concatenate([v, v[:, :1]], axis=1))


def _drawn_top(drawn: np.ndarray, pts: np.ndarray) -> float:
    """Height of the drawn roof over the points just inside a wall (inf without one)."""
    near = drawn[shapely.dwithin(drawn, shapely.MultiPoint(pts), 0.01)] if len(drawn) else drawn
    got = [y for x, z in pts if (y := _roof_at(near, x, z)) is not None]
    return float(np.median(got)) if len(got) > len(pts) / 2 else math.inf


def _level_runs(faces, a, b, n, s0: float, s1: float) -> list[tuple[float, float]]:
    """The stretch s0 .. s1 cut where the roof over the wall jumps: one front as high as the taller part
    stood free in the air over the lower one (dispatch centre, 2026-12-23)."""
    if not len(faces) or s1 - s0 < 2 * STEP_AT_M:
        return [(s0, s1)]
    u = (b - a) / float(np.hypot(*(b - a)))
    s = np.arange(s0 + STEP_AT_M / 2, s1, STEP_AT_M)
    h = np.array([np.nan if (y := _roof_at(faces, *(a + u * t - n * INSIDE_M))) is None else y for t in s])
    ok = np.isfinite(h)
    s, h = s[ok], h[ok]
    cuts = [float((s[k] + s[k + 1]) / 2) for k in np.flatnonzero(np.abs(np.diff(h)) > STEP_M)]
    ends = [s0, *cuts, s1]
    return list(zip(ends[:-1], ends[1:], strict=True))


def expand(
    p: dict,
    rows: list[int],
    fp: np.ndarray,
    tree: shapely.STRtree,
    base_abs: np.ndarray,
    eave_abs: np.ndarray,
    roof_faces: tuple | None,
    drawn: np.ndarray | None = None,
) -> list[dict]:
    """The facade parts of a `fronts` part on the walls of the buildings `rows`; `drawn`: `drawn_roof`."""
    out = []
    drawn = np.array([], dtype=object) if drawn is None else drawn
    want, spread = p.get("faces"), p.get("facesSpread", 40.0)
    taken, towers = p.get("_taken") or [], p.get("_towers") or []
    for i in rows:
        faces = np.array([], dtype=object)
        if roof_faces is not None:
            f, start = roof_faces
            faces = np.asarray(f[start[i] : start[i + 1]], dtype=object)
        for a, b, n in _walls(fp[i], p.get("minLen", MIN_LEN_M), bool(p.get("courts"))):
            az = math.degrees(math.atan2(n[0], -n[1])) % 360
            if want is not None and abs((az - want + 180) % 360 - 180) > spread:
                continue
            runs = [
                (c0, c1, cap)
                for s0, s1, cap in _stretches(a, b, taken, towers)
                for c0, c1 in _level_runs(faces, a, b, n, s0, s1)
            ]
            for s0, s1, cap in runs:
                if s1 - s0 < p.get("minLen", MIN_LEN_M):
                    continue
                out += _front(p, i, a, b, n, s0, s1, cap, faces, fp, tree, base_abs, eave_abs, drawn)
    return out


def _front(p, i, a, b, n, s0, s1, cap, faces, fp, tree, base_abs, eave_abs, drawn) -> list[dict]:
    """The facade part on the stretch s0 .. s1 of a wall, or none (too low, a party wall)."""
    u = (b - a) / float(np.hypot(*(b - a)))
    a, b, length = a + u * s0, a + u * s1, s1 - s0
    s = np.linspace(0, 1, max(3, int(length / SAMPLE_M)))[1:-1]
    pts = a + (b - a) * s[:, None] - n * INSIDE_M
    tops = [y for x, z in pts if (y := _roof_at(faces, x, z)) is not None] if len(faces) else []
    top = (float(np.percentile(tops, 6)) if tops else float(eave_abs[i])) - float(base_abs[i])
    if p.get("eaveFixed"):
        top = float(p["eave"])
    if cap is not None:
        top = min(top, cap - float(base_abs[i]))  # a tower model stands on this stretch from there up
    # a strip of the measured tower beside the model is laid flat: no parapet stands on over it
    if (low := _drawn_top(drawn, pts) - float(base_abs[i])) < top - LAID_FLAT_M:
        top = low
    if top < MIN_TOP_M:
        return []
    probe = shapely.points(a + (b - a) * np.array([[0.2], [0.5], [0.8]]) + n * PARTY_M)
    _, hit = tree.query(probe, predicate="intersects")
    if sum(eave_abs[j] - base_abs[i] > PARTY_LOW * top for j in hit if j != i) >= 2:
        return []
    tiers = _fit_tiers(p["tiers"], p["eave"], top, bool(p.get("stretch")))
    if not tiers:
        return []
    for t in tiers:
        if t.get("kind") != "none" and "span" not in t:
            t["bays"] = max(1, round(length / p["bay"] * (t.get("bays") or 1)))
    q0, q1 = a + n * PROUD_M, b + n * PROUD_M
    out = {
        "type": "facade",
        "name": p.get("name"),
        "x0": round(float(q0[0]), 2),
        "z0": round(float(q0[1]), 2),
        "x1": round(float(q1[0]), 2),
        "z1": round(float(q1[1]), 2),
        "nx": round(float(n[0]), 4),
        "nz": round(float(n[1]), 4),
        "base": 0.0,
        "eave": round(top, 2),
        "tiers": tiers,
        "_row": i,
    }
    out |= {k: p[k] for k in ("cap", "colours") if p.get(k)}
    return [out]


FRONT_M = 0.4  # two parallel fronts nearer than this are on one wall


def shared(a: dict, b: dict) -> tuple[float, float]:
    """Metres along and up that two facade parts share on one wall (0, 0: different walls)."""
    p, q = np.array([a["x0"], a["z0"]]), np.array([a["x1"], a["z1"]])
    length = max(float(np.hypot(*(q - p))), 1e-6)
    u = (q - p) / length
    d = np.array([[b[f"x{k}"], b[f"z{k}"]] for k in (0, 1)]) - p
    v = d[1] - d[0]
    if abs(v @ u) < 0.98 * np.hypot(*v) or np.abs(d @ [-u[1], u[0]]).max() > FRONT_M:
        return 0.0, 0.0
    s = np.sort(d @ u)
    along = min(s[1], length) - max(s[0], 0.0)
    up = min(a.get("eave") or 0, b.get("eave") or 0) - max(a.get("base") or 0, b.get("base") or 0)
    return float(along), float(up)
