"""Landmark placement: scene positions, ground heights, wall snapping and the effect on the massing.

For every record the parts are converted (parts.py) and placed:

- **tower** parts hide buildings mostly inside them (a gate tower, a separate church tower) or clip
  the faces of a larger host above its eave (a town hall tower, a dome on a museum);
- **hall** parts hide buildings mostly inside their rectangle;
- **facade** parts snap their wall line to the nearest parallel building edge and stand on that
  building's base; **portico** and **statue** parts stand on the ground. None of them hides or clips.

Replace kinds (whole structures) hide the matched building as well.
"""

from __future__ import annotations

import math
from collections.abc import Callable

import numpy as np
import pandas as pd
import shapely

from ..pack.frame import wgs84_to_scene
from . import schema
from .parts import convert, is_estimate, num
from .walls import snap_wall

FLAG_LM_HIDE, FLAG_LM_CLIP = 64, 128  # building flags (section 1), see docs/schemas.md
REPLACE_KINDS = {"lattice-tower", "tv-tower", "gate-tower"}
HIDE_SHARE = 0.6  # a building with this share of its footprint inside a part is hidden
CLIP_MARGIN_M = 1.0  # clip circle = half the plan diagonal plus this
CLIP_BELOW_M = 0.3  # faces above (part base - this) inside the tower's plan are dropped
CLIP_ABOVE_M = 0.5  # faces up to this far above a part's top still count as replaced
PLAN_HIDE_MARGIN_M = 1.5  # a building this close to a tower's plan may be hidden as part of it
TOWER_TYPES = {"tower", "lattice", "tv-tower", "dancing-house"}
PLAN_SIDES = {"square": 4, "rect": 4, "hexagon": 6, "octagon": 8, "circle": 0}  # 0 = round
FREE_TYPES = {"facade", "portico", "statue", "parapet"}  # never hide or clip

Ground = Callable[[float, float], float]


def _rect(p: dict) -> shapely.Polygon:
    """The plan of a hall part as a polygon (w across the front, d along the front bearing)."""
    a = math.radians(p["az"])
    fx, fz = math.sin(a), -math.cos(a)
    rx, rz = math.cos(a), math.sin(a)
    hw, hd = p["w"] / 2, p["d"] / 2
    pts = [
        (p["x"] + u * hw * rx + v * hd * fx, p["z"] + u * hw * rz + v * hd * fz)
        for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]
    return shapely.Polygon(pts)


def part_top(p: dict) -> float:
    """Height of a tower part's top above the landmark ground (roof, lantern or body top; else 30 m)."""
    tops = [float(p[k]) for k in ("roofTop", "lanternTop", "bodyTop") if p.get(k) is not None]
    return max(tops) if tops else 30.0


def _plan_poly(p: dict, margin: float) -> shapely.Polygon:
    """A tower's plan (square or rect at its bearing, else round) grown by `margin` metres."""
    if PLAN_SIDES.get(p["plan"], 4) == 4:
        q = dict(p, w=p["w"] + 2 * margin, d=p["d"] + 2 * margin)
        return _rect(q)
    return shapely.Point(p["x"], p["z"]).buffer(max(p["w"], p["d"]) / 2 + margin, quad_segs=8)


def build(
    recs: list[dict],
    b: pd.DataFrame,
    notable_rows: dict[str, list[int]],
    ground_at: Ground | None = None,
    deck_at: Ground | None = None,
) -> tuple[dict, np.ndarray, dict]:
    """(landmarks.json body, extra flags per row of `b`, building_id -> landmark id).

    `b` is the prepared building frame (scene polygons `fp`, `building_id`, `tx`, `tz`, `base_abs`,
    `eave_abs`); `notable_rows` maps a notable id to the rows matched to it in 04_era_classify;
    `ground_at(x, z)` gives the terrain height where a landmark has no building (a statue);
    `deck_at(x, z)` the top of the nearest bridge deck (the statues of Charles Bridge).
    """
    fp = b["fp"].to_numpy()
    tree = shapely.STRtree(fp)
    area = shapely.area(fp)
    base_abs = b["base_abs"].to_numpy(dtype=float)
    flags = np.zeros(len(b), dtype=np.int64)
    owner: dict[int, str] = {}
    clips: dict[int, list[list[float]]] = {}
    out = []
    ids = b["building_id"].to_numpy(dtype=np.int64)
    for rec in recs:
        loc = rec.get("location") or {}
        matched = notable_rows.get(rec["id"], [])
        if loc.get("lat") is not None and loc.get("lon") is not None:
            x0, z0 = wgs84_to_scene(float(loc["lon"]), float(loc["lat"]))
        elif matched:
            c = shapely.centroid(fp[matched[0]])
            x0, z0 = c.x, c.y
        else:
            continue
        parts = []
        for j, p in enumerate(rec.get("parts") or []):
            if isinstance(p, dict) and (q := convert(p, schema.part_type(rec, p, j), x0, z0)):
                parts.append(q)
        if not parts:
            continue  # nothing to model (the mapped body is kept as it is)
        replace = rec.get("kind") in REPLACE_KINDS
        hide: set[int] = set(matched) if replace else set()
        clip: set[int] = set()
        hosts: list[tuple[dict, float, bool, list[int]]] = []
        for p in parts:
            t = p["type"]
            if t in FREE_TYPES or "bottom" in p:
                continue  # facades, statues and parts set on the structure hide and clip nothing
            if t == "hall":
                poly = _rect(p)
                near = [int(i) for i in tree.query(poly, predicate="intersects")]
                hide.update(
                    i for i in near if shapely.area(shapely.intersection(fp[i], poly)) >= HIDE_SHARE * area[i]
                )
                continue
            if p["plan"] == "circle":
                r = 0.5 * max(p["w"], p["d"]) + CLIP_MARGIN_M
            else:
                r = 0.5 * math.hypot(p["w"], p["d"]) + CLIP_MARGIN_M
            disc = shapely.Point(p["x"], p["z"]).buffer(r, quad_segs=8)
            near = [int(i) for i in tree.query(disc, predicate="intersects")]
            share = {i: shapely.area(shapely.intersection(fp[i], disc)) for i in near}
            # hidden: buildings mostly inside the tower's own plan (a little enlarged), not the wider
            # clip circle, which also swallowed chapels and wings beside a tower and left gaps
            plan = _plan_poly(p, PLAN_HIDE_MARGIN_M)
            inside = [
                i for i in near if shapely.area(shapely.intersection(fp[i], plan)) >= HIDE_SHARE * area[i]
            ]
            hide.update(inside)
            rest = [] if replace else sorted((i for i in near if i not in hide), key=lambda i: -share[i])
            hosts.append((p, r, bool(inside) or bool(p.get("fromGround")), rest))
            clip.update(rest)
        # facades: snap to the outline of the building they belong to
        walls: list[int] = []
        for p in parts:
            if p["type"] == "facade":
                row = snap_wall(p, fp, tree)
                if row is not None:
                    walls.append(row)
        rows = sorted(hide | clip | set(matched) | set(walls))
        if rows:
            ground = float(np.nanmin(base_abs[rows]))
        elif ground_at is not None:
            ground = float(ground_at(x0, z0))
        else:
            continue
        for p in parts:
            t = p["type"]
            if t == "facade":
                row = p.pop("_row", None)
                p["y0"] = round(float(base_abs[row]) if row is not None else ground, 2) + p.get("base", 0.0)
            elif t in ("statue", "portico") and ground_at is not None:
                gy = float(ground_at(p["x"], p["z"]))
                p["y0"] = round((gy if math.isfinite(gy) else ground) + p.get("base", 0.0), 2)
            elif t == "parapet":
                at = deck_at or ground_at
                for q in p["statues"]:
                    y = float(at(q[0], q[1])) if at is not None else ground
                    q.append(round(y if math.isfinite(y) else ground, 2))
                p["y0"] = round(min((q[4] for q in p["statues"]), default=ground), 2)
            elif "bottom" in p:
                p["y0"] = round(ground + p["bottom"], 2)
            elif t == "hall":
                p["y0"] = round(ground, 2)
        for p, r, own, rest in hosts:
            # a part with its own (hidden) building starts at the ground; one rising out of a larger
            # building starts at the eave of the building it overlaps most
            y0 = ground if own or not rest else float(b["eave_abs"].iat[rest[0]])
            # ...but never above its own sourced body: a dome whose drum top (16 m) is below the host's
            # mapped eave would collapse to nothing and leave the clipped hole open (Municipal House)
            top = p.get("bodyTop") if p.get("bodyTop") is not None else p.get("roofTop")
            if top is not None:
                y0 = min(y0, ground + max(float(top) - 3.0, 0.0))
            p["y0"] = round(y0, 2)
            if rest:
                p["r"] = round(r, 2)
            for i in rest:
                # the circle bounds the search; the worker drops only faces inside the tower's own plan
                # (half width, half depth, front bearing, sides), so no ring of roof goes missing
                clips.setdefault(i, []).append(
                    [
                        p["x"],
                        p["z"],
                        round(r, 2),
                        round(p["y0"] - CLIP_BELOW_M, 2),
                        round(p["w"] / 2, 2),
                        round(p["d"] / 2, 2),
                        p["az"],
                        PLAN_SIDES.get(p["plan"], 4),
                        # only up to the model's top: where the IPR building rises above the model
                        # (the Municipal House dome), its faces stay instead of leaving a pit
                        round(ground + part_top(p) + CLIP_ABOVE_M, 2),
                    ]
                )
        for p in parts:
            p.setdefault("y0", round(ground, 2))
        for i in hide:
            flags[i] |= FLAG_LM_HIDE
        for i in clip - hide:
            flags[i] |= FLAG_LM_CLIP
        for i in rows:
            owner.setdefault(int(ids[i]), rec["id"])
        pick = sorted(hide) or rows
        tx, tz = int(math.floor(x0 / 1000)), int(math.floor(z0 / 1000))
        out.append(
            {
                "id": rec["id"],
                "kind": rec.get("kind"),
                "name": rec.get("name"),
                "x": round(x0, 2),
                "z": round(z0, 2),
                "ground": round(ground, 2),
                "height": num(rec.get("height_m")),
                "colours": {k: v for k, v in (rec.get("colours") or {}).items() if isinstance(v, str)},
                "materials": rec.get("materials") or {},
                "window": rec.get("window"),
                "estimate": is_estimate(rec),
                "parts": parts,
                # the building the model answers picking for; -1 when it has none (a statue on a square)
                "pick": [int(ids[pick[0]]), int(b["tx"].iat[pick[0]]), int(b["tz"].iat[pick[0]])]
                if pick
                else [-1, tx, tz],
            }
        )
    clip_out = {str(int(ids[i])): v for i, v in clips.items() if not flags[i] & FLAG_LM_HIDE}
    return (
        {"version": 2, "landmarks": out, "clips": clip_out},
        flags,
        owner,
    )
