"""A church tower's plan and eaves read off the IPR 3D model.

A record's tower often comes from an OSM outline that stands a metre or three beside the measured tower,
or is narrower: the model's tower then rose out of the measured one and both showed (St Gall, St Henry,
Týn, 2026-12-23). `fit` finds the measured tower at the part and moves, turns and sizes the part onto it.
"""

from __future__ import annotations

import math

import numpy as np
import shapely

KINDS = {"church", "church-towers", "tower", "town-hall-tower", "gate-tower"}
SEARCH_M = 5.0  # the measured tower's peak lies this close beyond the part's plan
WIDE = 1.75  # a structure this many times wider than the part is not its tower
FILL = 0.72  # share of its bounding rectangle a tower fills (an octagon: 0.83)
KEEP = 0.1  # sizes within this share of the measured ones stay as recorded
HEIGHTS = ("bodyTop", "gallery", "turretBottom")


def measure(p: dict, faces: np.ndarray, start: np.ndarray, near: list[int], ground: float) -> dict | None:
    """Centre, sides (w across, d along `az`), eaves and top (above ground) of the measured tower."""
    here = shapely.Point(p["x"], p["z"])
    size = max(p["w"], p["d"])
    got = [
        f for i in near for f in faces[start[i] : start[i + 1]] if shapely.dwithin(f, here, size + SEARCH_M)
    ]
    if len(got) < 3:
        return None
    flat = shapely.force_2d(np.array(got, dtype=object))
    z = [shapely.get_coordinates(f, include_z=True)[:, 2] for f in got]
    lo, hi = np.array([v.min() for v in z]), np.array([v.max() for v in z])
    close = shapely.dwithin(flat, here, size / 2 + SEARCH_M / 2)
    if not close.any():
        return None
    peak = int(np.argmax(np.where(close, hi, -np.inf)))
    if hi[peak] - ground < 12:
        return None
    best: tuple | None = None
    for level in np.unique(np.round(lo[lo <= lo[peak] + 0.01], 1)):
        up = np.flatnonzero(lo >= level - 0.06)
        blob = shapely.union_all(shapely.buffer(flat[up], 0.06, join_style="mitre"))
        one = [q for q in shapely.get_parts(blob) if shapely.dwithin(q, flat[peak], 0.01)]
        if not one:
            continue
        q = one[0]
        box = shapely.minimum_rotated_rectangle(q)
        if box.geom_type != "Polygon":
            continue
        c = np.asarray(box.exterior.coords)
        a, b = c[1] - c[0], c[2] - c[1]
        la, lb = float(np.hypot(*a)), float(np.hypot(*b))
        if max(la, lb) > WIDE * size + 1.0 or max(la, lb) > 1.6 * min(la, lb):
            continue
        fill = shapely.area(shapely.Polygon(q.exterior)) / (la * lb)
        # a cap, lantern or spire alone is not the tower: it must be about as wide as the record says
        if max(la, lb) < 0.7 * size:
            break
        # the level where the outline is cleanest: lower ones take in ledges and roofs beside the tower
        eave = float(level) - ground
        said = abs(eave - (p.get("bodyTop") or -99.0)) <= 1.5  # the recorded eaves are a ledge of its own
        if fill < FILL or (best is not None and not said and fill < best[0] + 0.02):
            continue
        mine = up[shapely.intersects(q, shapely.centroid(flat[up]))]
        best = (
            fill,
            {
                "x": float(c[:4, 0].mean()),
                "z": float(c[:4, 1].mean()),
                "sides": [
                    (la - 0.12, math.degrees(math.atan2(a[0], -a[1]))),
                    (lb - 0.12, math.degrees(math.atan2(b[0], -b[1]))),
                ],
                "eave": float(lo[mine].min()) - ground,
                "top": float(hi[mine].max()) - ground,
            },
        )
        if said:
            break
    return best[1] if best else None


def fit(
    p: dict, faces: np.ndarray, start: np.ndarray, near: list[int], ground: float, heights: bool = True
) -> list | None:
    """Move, turn and size the tower part (`heights=False`: its heights stay).

    Returns [dx, dz, old w, d, az, body, new w, d, az, body] when changed."""
    if p["plan"] not in ("square", "rect") or p.get("measured") or p.get("stages") or p.get("drum"):
        return None
    m = measure(p, faces, start, near, ground)
    if m is None:
        return None
    # the side whose bearing is nearest the part's front is its depth
    off = [abs((az - p["az"] + 90) % 180 - 90) for _l, az in m["sides"]]
    k = int(np.argmin(off))
    d, az = m["sides"][k]
    w = m["sides"][1 - k][0]
    turn = (az - p["az"] + 90) % 180 - 90
    old = [p["w"], p["d"], p["az"], p.get("bodyTop")]
    dx, dz = m["x"] - p["x"], m["z"] - p["z"]
    changed = False
    if math.hypot(dx, dz) > 0.3:
        p["x"], p["z"] = round(m["x"], 2), round(m["z"], 2)
        changed = True
    else:
        dx = dz = 0.0
    if p["plan"] != "octagon" and abs(turn) > 3:
        p["az"] = round((p["az"] + turn) % 360, 2)
        changed = True
    for key, v in (("w", w), ("d", d)):
        # corner turrets widen the outline, a wider foot narrows nothing: only a plain tower grows
        if not p.get("turrets") and v > p[key] * (1 + KEEP):
            p[key] = round(v, 2)
            changed = True
    body = p.get("bodyTop")
    if heights and body and abs(m["eave"] - body) > 1.5 and 0.6 < m["eave"] / body < 1.6:
        r = m["eave"] / body
        for key in HEIGHTS:
            if p.get(key) is not None:
                p[key] = round(p[key] * r, 2)
        for t in p.get("tiers") or []:
            t["from"], t["to"] = round(t["from"] * r, 2), round(t["to"] * r, 2)
        for key in ("turretTop",):  # they stand on the eaves
            if p.get(key) is not None:
                p[key] = round(p[key] + m["eave"] - body, 2)
        if p.get("roofTop") is not None:
            p["roofTop"] = round(max(p["roofTop"], m["top"], p["bodyTop"] + 1.0), 2)
        changed = True
    if not changed:
        return None
    return [
        round(v, 1) if v is not None else None
        for v in (dx, dz, *old, p["w"], p["d"], p["az"], p.get("bodyTop"))
    ]
