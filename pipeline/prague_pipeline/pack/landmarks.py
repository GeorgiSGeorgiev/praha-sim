"""Landmark models (M2b round 7 part 4).

Recognisable landmarks are not drawn from the era rules: `data/curated/landmark_models*.yaml` holds
their sourced dimensions (heights, plan sizes, part positions, roof forms), and the web builds its
own parametric low-poly models from them (web/src/render/landmarks/). This module turns the records
into the global `landmarks.json` and decides, per building, what happens to the generic massing:

- **hide**: the building is mostly inside a model part (a lattice tower, a gate tower, a separate
  church tower), so its massing is not drawn and the part starts at the ground;
- **clip**: the part rises out of a larger building (a town hall tower, a dome on a museum), so
  only the massing faces inside the part's circle above the body's eave are dropped and the part
  starts at that eave.

Replace kinds (whole structures) hide the matched building as well.
"""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import shapely

from .frame import wgs84_to_scene

FLAG_LM_HIDE, FLAG_LM_CLIP = 64, 128  # building flags (section 1), see docs/schemas.md
REPLACE_KINDS = {"lattice-tower", "tv-tower", "gate-tower"}
HIDE_SHARE = 0.6  # a building with this share of its footprint inside a part's circle is hidden
CLIP_MARGIN_M = 1.0  # clip circle = half the plan diagonal plus this
CLIP_BELOW_M = 0.3  # faces whose centroid is above (part base - this) are dropped
MIN_PART_M = 2.0


def num(v) -> float | None:
    """A curated number: plain, or {value: ...} with a source or estimate flag."""
    if isinstance(v, dict):
        v = v.get("value")
    if isinstance(v, bool) or v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def is_estimate(rec: dict) -> bool:
    """True when any number of the record is marked as an estimate."""

    def walk(v) -> bool:
        if isinstance(v, dict):
            return bool(v.get("estimate")) or any(walk(x) for k, x in v.items() if k != "colours")
        if isinstance(v, list):
            return any(walk(x) for x in v)
        return False

    return walk({k: v for k, v in rec.items() if k not in ("colours", "sources")})


def _part(p: dict, x0: float, z0: float) -> dict | None:
    if p.get("role") == "skip":
        return None
    if p.get("lat") is not None and p.get("lon") is not None:
        x, z = wgs84_to_scene(float(p["lon"]), float(p["lat"]))
    else:
        x, z = x0, z0
    w = num(p.get("across_flats_m")) or num(p.get("plan_w_m")) or num(p.get("diameter_m")) or 8.0
    d = num(p.get("plan_d_m")) or w
    out = {
        "name": p.get("name"),
        "x": round(x, 2),
        "z": round(z, 2),
        "plan": p.get("plan") or "square",
        "w": round(max(w, MIN_PART_M), 2),
        "d": round(max(d, MIN_PART_M), 2),
        "az": num(p.get("azimuth_deg")) or 0.0,
        "roof": p.get("roof") or "flat",
    }
    for key, src in (
        ("bodyTop", "body_top_m"),
        ("roofTop", "roof_top_m"),
        ("lanternTop", "lantern_top_m"),
        ("gallery", "gallery_m"),
        ("waist", "waist_m"),
    ):
        v = num(p.get(src))
        if v is not None:
            out[key] = v
    t = p.get("turrets")
    if isinstance(t, dict) and num(t.get("count")):
        out["turrets"] = int(num(t["count"]) or 0)
        top = num(t.get("top_m"))
        if top is not None:
            out["turretTop"] = top
        for key, src in (
            ("turretBottom", "bottom_m"),
            ("turretBottom", "base_m"),
            ("turretD", "diameter_m"),
            ("turretD", "dia_m"),
        ):
            v = num(t.get(src))
            if v is not None:
                out[key] = v
    if isinstance(p.get("role"), str):
        out["role"] = p["role"]
    if num(p.get("bottom_m")) is not None:
        out["bottom"] = num(p["bottom_m"])
    sp = p.get("spirelets")
    if isinstance(sp, dict) and num(sp.get("count")) and num(sp.get("top_m")) is not None:
        out["spirelets"] = [
            int(num(sp["count"]) or 0),
            num(sp.get("base_m")),
            num(sp["top_m"]),
            num(sp.get("dia_m")) or 1.5,
        ]
    # stages of a tower above its body: [sides, width across, from, to] (heights above ground)
    st = p.get("stages")
    if isinstance(st, list):
        stages = [
            [
                8 if q.get("plan") == "octagon" else 4,
                num(q.get("across_m")),
                num(q.get("from_m")),
                num(q.get("to_m")),
            ]
            for q in st
            if isinstance(q, dict) and num(q.get("across_m")) and num(q.get("from_m")) is not None
        ]
        if stages:
            out["stages"] = stages
    dr = p.get("drum")
    if isinstance(dr, dict) and num(dr.get("across_m")):
        out["drum"] = [8 if dr.get("plan") == "octagon" else 20, num(dr["across_m"])]
    pr = p.get("profile_m")
    if isinstance(pr, list):
        out["profile"] = [
            [num(q.get("height_m")), num(q.get("width_m"))]
            for q in pr
            if isinstance(q, dict) and num(q.get("height_m")) is not None and num(q.get("width_m"))
        ]
    ps = p.get("passage")
    if isinstance(ps, dict) and num(ps.get("width_m")) and num(ps.get("height_m")):
        out["passage"] = [num(ps["width_m"]), num(ps["height_m"])]
    pl = p.get("platforms")
    if isinstance(pl, list):
        out["platforms"] = [
            [num(q.get("height_m")), num(q.get("width_m")) or 0.0]
            for q in pl
            if isinstance(q, dict) and num(q.get("height_m")) is not None
        ]
    handled = {
        "name", "lat", "lon", "osm", "plan", "plan_w_m", "plan_d_m", "diameter_m", "azimuth_deg", "roof",
        "body_top_m", "roof_top_m", "lantern_top_m", "gallery_m", "waist_m", "turrets", "passage",
        "platforms", "tubes", "pods", "openings", "note", "from_ground", "role", "bottom_m", "profile_m",
        "across_flats_m", "spirelets", "stages", "drum",
    }  # fmt: skip
    extra = {k: num(v) for k, v in p.items() if k not in handled and num(v) is not None}
    if extra:
        out["extra"] = extra
    if p.get("from_ground"):
        out["fromGround"] = True
    for key in ("tubes", "pods"):
        if isinstance(p.get(key), list):
            out[key] = [{k: num(v) if not isinstance(v, str) else v for k, v in q.items()} for q in p[key]]
    return out


def build(
    recs: list[dict], b: pd.DataFrame, notable_rows: dict[str, list[int]]
) -> tuple[dict, np.ndarray, dict]:
    """(landmarks.json body, extra flags per row of `b`, building_id -> landmark id).

    `b` is the prepared building frame (scene polygons `fp`, `building_id`, `tx`, `tz`, `base_abs`,
    `eave_abs`); `notable_rows` maps a notable id to the rows matched to it in 04_era_classify.
    """
    fp = b["fp"].to_numpy()
    tree = shapely.STRtree(fp)
    area = shapely.area(fp)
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
        replace = rec.get("kind") in REPLACE_KINDS
        parts = [q for p in rec.get("parts") or [] if isinstance(p, dict) and (q := _part(p, x0, z0))]
        if not parts:
            continue  # nothing to model (the mapped body is kept as it is)
        hide: set[int] = set(matched) if replace else set()
        clip: set[int] = set()
        hosts: list[tuple[dict, float, bool, list[int]]] = []
        for p in parts:
            if "bottom" in p:
                continue  # a part set on the structure at a height (an oriel, a dome) hides and clips nothing
            if p["plan"] == "circle":
                r = 0.5 * max(p["w"], p["d"]) + CLIP_MARGIN_M
            else:
                r = 0.5 * math.hypot(p["w"], p["d"]) + CLIP_MARGIN_M
            disc = shapely.Point(p["x"], p["z"]).buffer(r, quad_segs=8)
            near = [int(i) for i in tree.query(disc, predicate="intersects")]
            share = {i: shapely.area(shapely.intersection(fp[i], disc)) for i in near}
            inside = [i for i in near if share[i] >= HIDE_SHARE * area[i]]
            hide.update(inside)
            rest = [] if replace else sorted((i for i in near if i not in hide), key=lambda i: -share[i])
            hosts.append((p, r, bool(inside) or bool(p.get("fromGround")), rest))
            clip.update(rest)
        rows = sorted(hide | clip | set(matched))
        if not rows:
            continue
        ground = float(np.nanmin(b["base_abs"].to_numpy(dtype=float)[rows]))
        for p in parts:
            if "bottom" in p:
                p["y0"] = round(ground + p["bottom"], 2)
        for p, r, own, rest in hosts:
            # a part with its own (hidden) building starts at the ground; one rising out of a larger
            # building starts at the eave of the building it overlaps most
            p["y0"] = round(ground if own or not rest else float(b["eave_abs"].iat[rest[0]]), 2)
            if rest:
                p["r"] = round(r, 2)
            for i in rest:
                clips.setdefault(i, []).append(
                    [p["x"], p["z"], round(r, 2), round(p["y0"] - CLIP_BELOW_M, 2)]
                )
        for i in hide:
            flags[i] |= FLAG_LM_HIDE
        for i in clip - hide:
            flags[i] |= FLAG_LM_CLIP
        for i in rows:
            owner.setdefault(int(ids[i]), rec["id"])
        pick = sorted(hide) or rows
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
                "pick": [int(ids[pick[0]]), int(b["tx"].iat[pick[0]]), int(b["tz"].iat[pick[0]])],
            }
        )
    clip_out = {str(int(ids[i])): v for i, v in clips.items() if not flags[i] & FLAG_LM_HIDE}
    return {"version": 1, "landmarks": out, "clips": clip_out}, flags, owner
