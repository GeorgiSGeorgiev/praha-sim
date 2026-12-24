"""Curated landmark parts -> compact landmarks.json parts, one converter per part type.

Each converter takes the curated part (sourced numbers as `{value: …}` mappings) and the record's
scene position, and returns the JSON part the web generator of the same type reads
(web/src/render/landmarks/generators/). Heights stay relative to the landmark's ground; placement.py
adds the absolute start `y0` and, for facades, the snapped wall line.
"""

from __future__ import annotations

import math
from collections.abc import Callable

from ..pack.frame import wgs84_to_scene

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


def _xz(p: dict, x0: float, z0: float) -> tuple[float, float]:
    if p.get("lat") is not None and p.get("lon") is not None:
        return wgs84_to_scene(float(p["lon"]), float(p["lat"]))
    return x0, z0


def _colours(p: dict) -> dict | None:
    c = {k: v for k, v in (p.get("colours") or {}).items() if isinstance(v, str)}
    return c or None


def _put(out: dict, key: str, v) -> None:
    if v is not None:
        out[key] = v


def _plan(p: dict, x0: float, z0: float, t: str) -> dict:
    """Keys every placed part shares: type, name, centre, plan, size and front bearing."""
    x, z = _xz(p, x0, z0)
    w = num(p.get("across_flats_m")) or num(p.get("plan_w_m")) or num(p.get("diameter_m")) or 8.0
    d = num(p.get("plan_d_m")) or w
    out = {
        "type": t,
        "name": p.get("name"),
        "x": round(x, 2),
        "z": round(z, 2),
        "plan": p.get("plan") or "square",
        "w": round(max(w, MIN_PART_M), 2),
        "d": round(max(d, MIN_PART_M), 2),
        "az": num(p.get("azimuth_deg")) or 0.0,
    }
    if num(p.get("bottom_m")) is not None:
        out["bottom"] = num(p["bottom_m"])
    if p.get("from_ground"):
        out["fromGround"] = True
    pw = p.get("plan_w_m")
    if p.get("snap") is False or (isinstance(pw, dict) and pw.get("measured") == "ipr"):
        out["measured"] = True  # placed by hand on the 3D model already (towerfit.py leaves it)
    if p.get("fixed") is True:
        out["fixed"] = True  # stands exactly where it is written (its walls come from the same model)
    if p.get("deck"):
        out["deck"] = True  # a hall whose flat roof is a deck at the level of the ground round it
    if p.get("on_roof"):
        out["onRoof"] = True  # stands on the deck roof of a `deck` hall of the same record
    if num(p.get("clip_margin_m")):
        # the IPR roof overhangs the tower's plan (corner turrets): clip that much wider
        out["clipMargin"] = num(p["clip_margin_m"])
    if p.get("fit_ipr") is True:
        out["fitIpr"] = True  # centre and plan size from the IPR model's own round tower (ipr_fit.py)
    if isinstance(p.get("role"), str):
        out["role"] = p["role"]
    _put(out, "colours", _colours(p))
    return out


TIER_NUM = (
    "from",
    "to",
    "bays",
    "w",
    "h",
    "sill",
    "shaft",
    "cornice",
    "proud",
    "statues",
    "every",
    "pin",
    "flyers",
)
TIER_STR = ("kind", "wall", "frame", "glass", "order", "hood")


def tiers(p: dict) -> list[dict] | None:
    """The composed wall of a facade or tower (`tiers`; schema.check_tiers), as the web reads it."""
    rows = p.get("tiers")
    if not isinstance(rows, list):
        return None
    out = []
    for t in rows:
        q = {k: num(t[k]) for k in TIER_NUM if num(t.get(k)) is not None}
        q |= {k: t[k] for k in TIER_STR if isinstance(t.get(k), str)}
        q |= {k: True for k in ("rust", "balustrade") if t.get(k) is True}
        q |= {k: [num(v) for v in t[k]] for k in ("span", "panes") if isinstance(t.get(k), list)}
        out.append(q)
    return out


# keys the tower converter reads; the rest of a tower part's numbers go to `extra`
TOWER_KEYS = {
    "name", "type", "lat", "lon", "osm", "plan", "plan_w_m", "plan_d_m", "diameter_m", "azimuth_deg", "roof",
    "body_top_m", "roof_top_m", "lantern_top_m", "gallery_m", "waist_m", "turrets", "passage",
    "platforms", "tubes", "pods", "openings", "openings_style", "note", "from_ground", "role", "bottom_m",
    "profile_m", "across_flats_m", "spirelets", "stages", "drum", "colours", "clip_margin_m", "on_roof",
    "fit_ipr", "tiers", "finial", "sides", "lucarnes",
    "battlements_m", "materials",
}  # fmt: skip


def tower(p: dict, x0: float, z0: float, t: str = "tower") -> dict:
    """Tower-like parts (also `lattice`, `tv-tower`, `dancing-house`, which share its keys)."""
    out = _plan(p, x0, z0, t)
    out["roof"] = p.get("roof") or "flat"
    for key, src in (
        ("bodyTop", "body_top_m"),
        ("roofTop", "roof_top_m"),
        ("lanternTop", "lantern_top_m"),
        ("gallery", "gallery_m"),
        ("waist", "waist_m"),
    ):
        _put(out, key, num(p.get(src)))
    if isinstance(p.get("openings_style"), str):
        out["openings"] = p["openings_style"]
    tt = p.get("turrets")
    if isinstance(tt, dict) and num(tt.get("count")):
        out["turrets"] = int(num(tt["count"]) or 0)
        _put(out, "turretTop", num(tt.get("top_m")))
        for key, src in (
            ("turretBottom", "bottom_m"),
            ("turretBottom", "base_m"),
            ("turretD", "diameter_m"),
            ("turretD", "dia_m"),
        ):
            _put(out, key, num(tt.get(src)))
        if tt.get("cap") in ("onion", "obelisk"):
            out["turretCap"] = tt["cap"]
    sp = p.get("spirelets")
    if isinstance(sp, dict) and num(sp.get("count")) and num(sp.get("top_m")) is not None:
        out["spirelets"] = [
            int(num(sp["count"]) or 0),
            num(sp.get("base_m")),
            num(sp["top_m"]),
            num(sp.get("dia_m")) or 1.5,
        ]
    st = p.get("stages")
    if isinstance(st, list):
        stages = [
            [
                8 if q.get("plan") == "octagon" else 20 if q.get("plan") == "circle" else 4,
                num(q.get("across_m")),
                num(q.get("from_m")),
                num(q.get("to_m")),
            ]
            for q in st
            if isinstance(q, dict)
            and num(q.get("across_m"))
            and num(q.get("from_m")) is not None
            and num(q.get("to_m")) is not None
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
        if ps.get("arch") == "round":
            out["passageRound"] = True  # pointed otherwise (the Gothic gates)
    pl = p.get("platforms")
    if isinstance(pl, list):
        out["platforms"] = [
            [num(q.get("height_m")), num(q.get("width_m")) or 0.0]
            for q in pl
            if isinstance(q, dict) and num(q.get("height_m")) is not None
        ]
    _put(out, "tiers", tiers(p))
    _put(out, "finial", p.get("finial"))
    _put(out, "battlements", num(p.get("battlements_m")))
    for key in ("sides", "lucarnes"):
        if num(p.get(key)):
            out[key] = int(num(p[key]) or 0)
    extra = {k: num(v) for k, v in p.items() if k not in TOWER_KEYS and num(v) is not None}
    if extra:
        out["extra"] = extra
    for key in ("tubes", "pods"):
        if isinstance(p.get(key), list):
            out[key] = [{k: num(v) if not isinstance(v, str) else v for k, v in q.items()} for q in p[key]]
    return out


def hall(p: dict, x0: float, z0: float, t: str = "hall") -> dict:
    """A rectangular block with its roof; `w` across the front, `d` along the ridge axis."""
    out = _plan(p, x0, z0, t)
    out["roof"] = p.get("roof") or "gabled"
    _put(out, "bodyTop", num(p.get("body_top_m")))
    _put(out, "roofTop", num(p.get("roof_top_m")))
    ap = p.get("apse")
    if isinstance(ap, dict) and num(ap.get("diameter_m")):
        out["apse"] = [num(ap["diameter_m"]), num(ap.get("top_m"))]
    wn = p.get("windows")
    if isinstance(wn, dict):
        out["windows"] = [
            int(num(wn.get("rows")) or 1),
            int(num(wn.get("per_side")) or 0),
            wn.get("shape") or "rect",
        ]
    _put(out, "tiers", tiers(p))
    return out


# shed numbers the web generator reads from `extra` (generators/shed.ts)
SHED_EXTRA = {"bay_m": "bay", "glazed_share": "glazed", "end_clear_m": "clear", "column_rows": "rows"}


def shed(p: dict, x0: float, z0: float, t: str = "shed") -> dict:
    """An arched train shed or platform canopy: `w` is the span, `d` the length along the tracks, body
    top the springing of the arch (top of the columns), roof top its crown."""
    out = _plan(p, x0, z0, t)
    out["roof"] = "arch"
    _put(out, "bodyTop", num(p.get("body_top_m")))
    _put(out, "roofTop", num(p.get("roof_top_m")))
    extra = {dst: num(p.get(src)) for src, dst in SHED_EXTRA.items() if num(p.get(src)) is not None}
    if extra:
        out["extra"] = extra
    return out


def _sub(v, keys: dict[str, str]) -> dict | None:
    """A nested mapping with numbers flattened ({value: …} -> value) and strings kept."""
    if not isinstance(v, dict):
        return None
    out = {}
    for src, dst in keys.items():
        x = v.get(src)
        if isinstance(x, list):
            out[dst] = [float(q) for q in x]
        elif isinstance(x, str | bool):
            out[dst] = x
        elif num(x) is not None:
            out[dst] = num(x)
    return out or None


def facade(p: dict, x0: float, z0: float, t: str = "facade") -> dict:
    """A composed front on a real wall; placement.py snaps the line to the building outline."""
    a = p.get("from") or {}
    b = p.get("to") or {}
    ax, az = wgs84_to_scene(float(a["lon"]), float(a["lat"]))
    bx, bz = wgs84_to_scene(float(b["lon"]), float(b["lat"]))
    out = {
        "type": t,
        "name": p.get("name"),
        "x0": round(ax, 2),
        "z0": round(az, 2),
        "x1": round(bx, 2),
        "z1": round(bz, 2),
        "base": num(p.get("base_m")) or 0.0,
        "eave": num(p.get("eave_m")),
        "storeys": int(num(p.get("storeys")) or 0) or None,
        "bays": int(num(p.get("bays")) or 0) or None,
        "ground": p.get("ground") or "plain",
    }
    if p.get("snap") is False:
        out["free"] = True
    dials = {k: num(p.get(k)) for k in ("clock_d_m", "clock_y_m", "calendar_d_m", "calendar_y_m") if p.get(k)}
    _put(out, "extra", dials or None)
    _put(out, "faces", num(p.get("faces_deg")))
    _put(out, "window", p.get("window"))
    _put(out, "tiers", tiers(p))
    _put(
        out,
        "order",
        _sub(
            p.get("order"),
            {"kind": "kind", "style": "style", "count": "count", "from_m": "from", "to_m": "to"},
        ),
    )
    _put(
        out,
        "attic",
        _sub(
            p.get("attic"),
            {"height_m": "h", "balustrade": "balustrade", "statues": "statues", "pedestals": "pedestals"},
        ),
    )
    _put(
        out,
        "risalit",
        _sub(p.get("risalit"), {"at": "at", "width_m": "w", "protrude_m": "protrude", "top_m": "top"}),
    )
    _put(out, "pediment", _sub(p.get("pediment"), {"width_m": "w", "height_m": "h", "shape": "shape"}))
    _put(
        out,
        "gable",
        _sub(
            p.get("gable"),
            {
                "shape": "shape",
                "width_m": "w",
                "height_m": "h",
                "steps": "steps",
                "ribs": "ribs",
                "wall": "wall",
                "panel": "panel",
                "at": "at",
                "tracery": "tracery",
                "window_m": "window",
                "rake_m": "rake",
            },
        ),
    )
    b = _sub(
        p.get("bow"),
        {f"{k}_m": k for k in ("depth", "top", "foot")} | {"width_m": "w", "bays": "bays", "door": "door"},
    )
    if b:
        _put(b, "tiers", tiers(p["bow"]))
        out["bow"] = b
    _put(
        out,
        "crown",
        _sub(
            p.get("crown"),
            {
                "width_m": "w",
                "height_m": "h",
                "attic_m": "attic",
                "proud_m": "proud",
                "back_m": "back",
                "figure_h_m": "figure",
                "sun_m": "sun",
                "chimneys": "chimneys",
            },
        ),
    )
    for key in ("balconies", "knobs", "pinnacles", "star", "figures"):
        _put(out, key, p.get(key))
    _put(
        out,
        "canopy",
        _sub(
            p.get("canopy"),
            {"width_m": "w", "depth_m": "depth", "y_m": "y", "round": "round", "hung": "hung"},
        ),
    )
    _put(out, "materials", p.get("materials"))
    _put(out, "cap", num(p.get("cap_m")))
    _put(out, "colours", _colours(p))
    return {k: v for k, v in out.items() if v is not None}


def dormers(p: dict, x0: float, z0: float, t: str = "dormers") -> dict:
    """A row of dormers, roof windows or chimneys on the body's roof (the web reads the height there)."""
    (ax, az), (bx, bz) = (wgs84_to_scene(float(p[k]["lon"]), float(p[k]["lat"])) for k in ("from", "to"))
    a = math.radians(num(p["faces_deg"]) or 0.0)
    out = {
        "type": t,
        "name": p.get("name"),
        "form": p["form"],
        "x0": round(ax, 2),
        "z0": round(az, 2),
        "x1": round(bx, 2),
        "z1": round(bz, 2),
        "nx": round(math.sin(a), 4),
        "nz": round(-math.cos(a), 4),
        "count": int(num(p["count"]) or 1),
        "dw": num(p["w_m"]),
        "dh": num(p["h_m"]),
    }
    _put(out, "dd", num(p.get("d_m")))
    _put(out, "colours", _colours(p))
    return out


def fronts(p: dict, x0: float, z0: float, t: str = "fronts") -> dict:
    """A composed front for every outer wall of the building; fronts.py turns it into facade parts."""
    out = {
        "type": t,
        "name": p.get("name"),
        "eave": num(p["eave_m"]),
        "bay": num(p["bay_m"]),
        "tiers": tiers(p),
        "courts": p.get("courts") is True,
        "eaveFixed": p.get("eave_fixed") is True,
        "stretch": p.get("stretch") is True,
    }
    for key, name in (
        ("faces_deg", "faces"),
        ("faces_spread_deg", "facesSpread"),
        ("min_len_m", "minLen"),
        ("cap_m", "cap"),
    ):
        _put(out, name, num(p.get(key)))
    _put(out, "colours", _colours(p))
    return out


def crest(p: dict, x0: float, z0: float, t: str = "crest") -> dict:
    out = {"type": t, "name": p.get("name"), "above": num(p["above_m"])}
    _put(out, "grid", num(p.get("grid_m")))
    if num(p.get("radius_m")):
        out["x"], out["z"] = _xz(p, x0, z0)
        out["radius"] = num(p["radius_m"])
    _put(out, "colours", _colours(p))
    return out


def body(p: dict, x0: float, z0: float, t: str = "body") -> dict:
    """The landmark's own IPR building, drawn by the model instead of the city layer (landmarks/body.py)."""
    out = {"type": t, "name": p.get("name")}
    if isinstance(p.get("areas"), list):  # parts of the body in colours of their own
        out["areas"] = []
        for a in p["areas"]:
            x, z = _xz(a, x0, z0)
            q = {"x": x, "z": z, "radius": num(a["radius_m"]), "colours": _colours(a) or {}}
            _put(q, "above", num(a.get("above_m")))
            out["areas"].append(q)
    if isinstance(p.get("outline"), list):  # a special generator draws the building over this outline
        out["outline"] = [list(_xz(a, x0, z0)) for a in p["outline"]]
    if isinstance(p.get("also"), list):  # further IPR buildings that belong to it
        out["_also"] = [_xz(a, x0, z0) for a in p["also"]]
    _put(out, "autoUpper", p.get("auto_upper"))  # windows of this kind on every wall over a lower roof
    up = p.get("upper")
    if isinstance(up, dict):  # a composed front on the walls standing on lower roofs (a clerestory)
        out["upper"] = {"from": num(up["from_m"]), "bay": num(up["bay_m"]), "tiers": tiers(up) or []}
        _put(out["upper"], "minLen", num(up.get("min_len_m")))
    _put(out, "colours", _colours(p))
    return out


def portico(p: dict, x0: float, z0: float, t: str = "portico") -> dict:
    out = _plan(p, x0, z0, t)
    out["w"] = num(p.get("width_m")) or out["w"]
    out["d"] = num(p.get("depth_m")) or 4.0
    out["az"] = num(p.get("faces_deg")) or out["az"]
    out["columns"] = int(num(p.get("columns")) or 4)
    out["colH"] = num(p.get("column_h_m")) or 10.0
    out["base"] = num(p.get("base_m")) or 0.0
    out["pedimentH"] = num(p.get("pediment_h_m")) or 0.0
    out["style"] = p.get("style") or "ionic"
    return out


def statue(p: dict, x0: float, z0: float, t: str = "statue") -> dict:
    out = _plan(p, x0, z0, t)
    out["form"] = p.get("form") or "standing"
    if isinstance(p.get("pieces"), list):  # a composed memorial (web generators/figures.ts)
        out["pieces"] = [{k: v for k, v in q.items() if v is not None} for q in p["pieces"]]
    out["w"] = num(p.get("plinth_w_m")) or out["w"]
    out["d"] = num(p.get("plinth_d_m")) or out["w"]
    out["plinthH"] = num(p.get("plinth_h_m")) or 2.0
    out["figure"] = num(p.get("figure_h_m")) or 4.0
    for key, name in (
        ("arm_len_m", "armLen"),
        ("arm_base_w_m", "armW0"),
        ("arm_tip_w_m", "armW1"),
        ("bob_at_m", "bobAt"),
        ("bob_size_m", "bobSize"),
        ("housing_w_m", "housingW"),
        ("housing_h_m", "housingH"),
        ("swing_deg", "swing"),
    ):  # form `metronome` (Letná)
        v = num(p.get(key))
        if v:
            out[name] = v
    return out


def parapet(p: dict, x0: float, z0: float, t: str = "parapet") -> dict:
    """Statues on bridge parapets: each OSM point is projected onto the deck line and moved out to
    the middle of its parapet, facing the walkway; [x, z, nx, nz] per statue (placement adds y)."""
    a, b = p["from"], p["to"]
    ax, az = wgs84_to_scene(float(a["lon"]), float(a["lat"]))
    bx, bz = wgs84_to_scene(float(b["lon"]), float(b["lat"]))
    length = math.hypot(bx - ax, bz - az) or 1.0
    ux, uz = (bx - ax) / length, (bz - az) / length
    # on the parapet, just inside the deck edge (outside it the pedestals hung over the water)
    off = (num(p.get("width_m")) or 9.5) / 2 - 0.4
    statues = []
    raw = []  # the OSM positions; placement snaps them onto the drawn deck when it can
    for q in p.get("statues") or []:
        sx, sz = wgs84_to_scene(float(q["lon"]), float(q["lat"]))
        s = (sx - ax) * ux + (sz - az) * uz
        side = 1.0 if (sx - ax) * -uz + (sz - az) * ux >= 0 else -1.0  # left of the deck line: +
        nx, nz = -uz * side, ux * side  # outwards on that side
        cx, cz = ax + s * ux + nx * off, az + s * uz + nz * off
        statues.append([round(cx, 2), round(cz, 2), round(-nx, 4), round(-nz, 4)])
        raw.append([round(sx, 2), round(sz, 2)])
    x, z = (ax + bx) / 2, (az + bz) / 2
    return {
        "type": t,
        "name": p.get("name"),
        "x": round(x, 2),
        "z": round(z, 2),
        "plan": "rect",
        "w": num(p.get("width_m")) or 9.5,
        "d": round(length, 2),
        "az": 0.0,
        "statues": statues,
        "pedestalH": num(p.get("pedestal_h_m")) or 2.0,
        "statueH": num(p.get("statue_h_m")) or 3.5,
        "parapetH": num(p.get("parapet_h_m")) or 1.0,
        # the deck line and the arch count, for the piers and arches under the deck
        "x0": round(ax, 2),
        "z0": round(az, 2),
        "x1": round(bx, 2),
        "z1": round(bz, 2),
        "arches": int(num(p.get("arches")) or 0),
        "_raw": raw,
    }


CONVERTERS: dict[str, Callable[..., dict]] = {
    "tower": tower,
    "lattice": tower,
    "tv-tower": tower,
    "dancing-house": tower,
    "hall": hall,
    "shed": shed,
    "facade": facade,
    "portico": portico,
    "statue": statue,
    "parapet": parapet,
    "fronts": fronts,
    "crest": crest,
    "body": body,
    "dormers": dormers,
}


def convert(p: dict, t: str, x0: float, z0: float) -> dict | None:
    """The JSON part of a curated part of type `t`, or None for documentation-only parts."""
    if p.get("role") == "skip":
        return None
    fn = CONVERTERS.get(t)
    if fn is None:
        return None
    try:
        return fn(p, x0, z0, t)
    except (KeyError, TypeError, ValueError):
        return None  # incomplete part (validate-curated reports it)
