"""Mapped walls that come through a composed front (National Theatre, user 2026-12-24: "two facades are
clipping through each other").

A composed front (a `facade` part) stands on one straight line, a hand in front of the wall. Where the real
outline bows or steps out further than that hand, the wall behind, with the windows the city layer paints on
it, showed in front of the composed one in strips. `depths` measures how far the walls stand out in front of
a front; `move_out` moves the front out over them, and the report lists the fronts still behind a wall
(tests/test_data_landmarks.py).
"""

from __future__ import annotations

import numpy as np
import shapely

from .fronts import _roof_at
from .walls import PROUD_M

STEP_M = 0.5
PROBE_M = 0.02
MAX_M = 3.0  # a wall further out than this is another part of the building, not this front's wall
STEP_OUT_M = 1.6  # a pier or a bow this deep is covered by the front moved out as a whole
WHOLE = 0.9  # a front with a wall before nearly all of it cannot be seen: it belongs on that wall
TALL = (
    0.6  # a wall further out than NEAR_M comes through when it covers this share of the height, else an annex
)
NEAR_M = 0.5
TAKEN = 0.6  # composed fronts over this share of a plain one replace it
MOST = 0.5  # more than this share of the wall stands out: the front was on the wrong line, up to MAX_M
SHOWS_M = 1.0  # a wall in front over less than this length is a corner, hidden by the mouldings
LOW_M = 1.5  # a building this little above the front's foot (a step, a terrace) hides nothing
UPPER_M = 3.0  # a front starting this high stands over a lower part, whose roof may cover its foot


def depths(p: dict, fp: np.ndarray, tree: shapely.STRtree, tops, base: float) -> np.ndarray:
    """Per STEP_M along the front: how far (m) a mapped wall stands out in front of it, 0 where none does.
    `tops(j, x, z)`: height of building j's roof there; `base`: the landmark's ground."""
    a, b = np.array([p["x0"], p["z0"]]), np.array([p["x1"], p["z1"]])
    n = np.array([p["nx"], p["nz"]])
    length = float(np.hypot(*(b - a)))
    s = np.arange(STEP_M / 2, length, STEP_M)
    out = np.zeros(len(s))
    q = a + (b - a) * (s / max(length, 1e-9))[:, None] + n * PROBE_M
    low = p.get("base") or 0.0
    foot = base + low + LOW_M
    if low > UPPER_M:
        foot = base + (low + (p.get("eave") or low)) / 2
    for k, j in zip(*tree.query(shapely.points(q), predicate="within"), strict=True):
        ray = shapely.LineString([q[k], q[k] + n * (MAX_M + 1)])
        inside = shapely.intersection(ray, fp[j])
        first = min(shapely.get_parts(inside), key=lambda g: shapely.distance(g, shapely.Point(q[k])))
        d = float(shapely.length(first)) + PROBE_M
        if d > MAX_M:
            continue
        top = tops(int(j), *(q[k] + n * min(d / 2, 0.3)))
        low_top = max(foot, base + low + TALL * ((p.get("eave") or low) - low)) if d > NEAR_M else foot
        if top is not None and top > low_top:
            out[k] = max(out[k], d)
    return out


def _fronted(p: dict, others: list[dict], d: np.ndarray) -> np.ndarray:
    """`d` without the stretches where the wall in front has a composed front of its own: there this one is
    simply inside the building (a nave behind its aisle)."""
    a, n = np.array([p["x0"], p["z0"]]), np.array([p["nx"], p["nz"]])
    u = np.array([p["x1"], p["z1"]]) - a
    u /= max(float(np.hypot(*u)), 1e-9)
    s = np.arange(len(d)) * STEP_M + STEP_M / 2
    d = d.copy()
    for q in others:
        if q is p or q["type"] != "facade" or "nx" not in q or q["nx"] * n[0] + q["nz"] * n[1] < 0.98:
            continue
        e = np.array([[q["x0"], q["z0"]], [q["x1"], q["z1"]]]) - a
        along, off = np.sort(e @ u), float((e @ n).mean())
        if off > 0.05:
            d[(s > along[0]) & (s < along[1]) & (d <= off + 2 * PROUD_M)] = 0.0
    return d


def _shift(d: np.ndarray) -> float:
    """How far a front has to move out so that no wall stands in front of it."""
    over = d > 0
    if over.sum() * STEP_M < SHOWS_M:
        return 0.0
    if over.mean() > MOST:
        return float(d.max())
    near = d[over & (d <= STEP_OUT_M)]
    return float(near.max()) if len(near) else 0.0


def _keep_statues(p: dict, parts: list[dict]) -> None:
    """The statues of a plain front left out go on to the composed ones (`fronts`) that take its wall."""
    n = (p.get("attic") or {}).get("statues") or 0
    if n:
        a, b = np.array([p["x0"], p["z0"]]), np.array([p["x1"], p["z1"]])
        row = {"line": [a, b], "n": [p["nx"], p["nz"]], "every": float(np.hypot(*(b - a))) / n}
        for q in parts:
            if q["type"] == "fronts":
                q.setdefault("_statues", []).append(row)


def set_statues(rows: list[dict], fronts: list[dict]) -> None:
    """Statues on the balustrade of the fronts standing where a plain one with statues was."""
    for r in rows:
        line = shapely.LineString(r["line"])
        for q in fronts:
            m = shapely.Point((q["x0"] + q["x1"]) / 2, (q["z0"] + q["z1"]) / 2)
            if q["nx"] * r["n"][0] + q["nz"] * r["n"][1] < 0.9 or not shapely.dwithin(line, m, 6.0):
                continue
            n = round(float(np.hypot(q["x1"] - q["x0"], q["z1"] - q["z0"])) / r["every"])
            tiers = [dict(t) for t in q.get("tiers") or []]
            if n and tiers and tiers[-1].get("balustrade"):
                tiers[-1].setdefault("statues", n)
                q["tiers"] = tiers


def _out(p: dict, by: float) -> None:
    for x, z in (("x0", "z0"), ("x1", "z1")):
        p[x] = round(p[x] + p["nx"] * (by + PROUD_M), 2)
        p[z] = round(p[z] + p["nz"] * (by + PROUD_M), 2)
    p["cap"] = round(max(p.get("cap") or 0.0, by + 2 * PROUD_M + 0.05), 2)  # a little into the wall


def _stands_there(p: dict, fronts: list[dict]) -> float:
    """The share of plain front `p` that fronts facing the same way cover."""
    a, b = np.array([p["x0"], p["z0"]]), np.array([p["x1"], p["z1"]])
    u = (b - a) / float(np.hypot(*(b - a)))
    line, got = shapely.LineString([a, b]), []
    for q in fronts:
        if q["type"] != "facade" or "nx" not in q or q["nx"] * p["nx"] + q["nz"] * p["nz"] < 0.9:
            continue
        e = np.array([[q["x0"], q["z0"]], [q["x1"], q["z1"]]])
        if shapely.dwithin(line, shapely.LineString(e), 2 * MAX_M):
            s = np.sort((e - a) @ u)
            got.append(shapely.LineString([(s[0], 0), (s[1], 0)]))
    whole = shapely.LineString([(0, 0), (line.length, 0)])
    return shapely.intersection(shapely.union_all(got), whole).length / line.length if got else 0.0


def give_back(lm: str, plain: list[tuple[dict, float]], parts: list[dict]) -> tuple[list, list]:
    """(fronts to add again, rows for the report): a plain front left out comes back, moved out over the wall,
    where the composed fronts did not take its wall after all (Archbishop's Palace)."""
    back, rows = [], []
    for p, by in plain:
        if _stands_there(p, parts) >= TAKEN:
            rows.append([lm, p.get("name"), "left out, the composed fronts stand there"])
        else:
            _out(p, by)
            back.append(p)
            rows.append([lm, p.get("name"), round(by, 2)])
    return back, rows


def move_out(
    lm: str, parts: list[dict], ground: float, fp, tree, roof_faces, named: bool = False
) -> tuple[list, list]:
    """Move the composed fronts of a landmark out over the walls standing in front of them, closed at the top
    and the ends (`cap`); nothing else of a front changes. A `named` front (its place read off a map) may
    stand up to MAX_M behind its wall, and so may one hidden whole; before the others, which follow the
    outline, a wall more than STEP_OUT_M out is a wing or an aisle, not this wall. Returns (moved fronts,
    fronts still behind a wall) for the report."""
    if roof_faces is None:
        return [], []
    faces, start = roof_faces
    reach = MAX_M if named else STEP_OUT_M

    def tops(j: int, x: float, z: float) -> float | None:
        return _roof_at(faces[start[j] : start[j + 1]], x, z)

    moved, left = [], []
    composed = [p for p in parts if p["type"] == "fronts"]
    for p in list(parts):
        if p["type"] != "facade" or "nx" not in p:
            continue
        d = _fronted(p, parts, depths(p, fp, tree, tops, ground))
        hidden = (d > 0).mean() > WHOLE
        by = _shift(d if hidden else np.where(d <= reach, d, 0.0))
        if by > 0 and named and composed and not p.get("tiers"):
            # an early, plain front (storeys and bays only) inside a building that has composed fronts:
            # those cover this wall better than it would (State Opera)
            parts.remove(p)
            _keep_statues(p, parts)
            composed[-1].setdefault("_plain", []).append((p, by))
            continue
        if by > 0:
            _out(p, by)
            moved.append([lm, p.get("name"), round(by, 2)])
        d = _fronted(p, parts, depths(p, fp, tree, tops, ground))
        d[d > STEP_OUT_M] = 0.0
        if (n := float((d > 0).sum() * STEP_M)) >= SHOWS_M:
            at = [round((p["x0"] + p["x1"]) / 2), round((p["z0"] + p["z1"]) / 2)]
            left.append([lm, p.get("name"), round(n, 1), round(float(d.max()), 2), *at])
    return moved, left
