"""Landmark placement: scene positions, ground heights, wall snapping and the effect on the massing.

For every record the parts are converted (parts.py) and placed:

- **tower** parts hide buildings mostly inside them (a gate tower, a separate church tower) or clip
  the faces of a larger host above its eave (a town hall tower, a dome on a museum);
- **hall** and **shed** parts hide buildings mostly inside their rectangle;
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
REPLACE_KINDS = {
    "lattice-tower",
    "tv-tower",
    "gate-tower",
}  # the model is the whole building (not the dancing house: its IPR body stays)
HIDE_SHARE = 0.6  # a building with this share of its footprint inside a part is hidden
CLIP_MARGIN_M = 1.0  # clip circle = half the plan diagonal plus this
CLIP_BELOW_M = 0.3  # faces above (part base - this) inside the tower's plan are dropped
CLIP_ABOVE_M = 0.5  # faces up to this far above a part's top still count as replaced
PLAN_HIDE_MARGIN_M = 1.5  # a building this close to a tower's plan may be hidden as part of it
REPLACE_HIDE_MARGIN_M = 3.0  # ... and 3 m for a replace kind, whose model draws the whole building (turrets)
REPLACE_CLIP_MARGIN_M = 1.0  # faces this far outside a replace model's plan are dropped too (its overhangs)
TOWER_TYPES = {"tower", "lattice", "tv-tower", "dancing-house"}
PLAN_SIDES = {"square": 4, "rect": 4, "hexagon": 6, "octagon": 8, "circle": 0}  # 0 = round
RECT_TYPES = {"hall", "shed"}  # rectangular parts standing on the ground, hiding what is inside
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


LOWER_TOL_M = 1.0
MAX_RAISE = 1.45
KEEP_IPR_RATIO = 1.45  # an IPR body this many times the model's height: keep the IPR shape
HEIGHT_KEYS = ("bodyTop", "roofTop", "lanternTop", "gallery", "waist", "turretTop", "turretBottom")


def _ipr_top(roof_faces: tuple, near: list[int], plan) -> float | None:
    """Highest IPR roof point inside a tower's outline (vertices inside it; faces that only cross it
    count with their mean height)."""
    faces, start = roof_faces
    best = None
    for i in near:
        for f in faces[start[i] : start[i + 1]]:
            if not shapely.intersects(f, plan):
                continue
            c = shapely.get_coordinates(f, include_z=True)
            inside = shapely.contains_xy(plan, c[:, 0], c[:, 1])
            z = float(c[inside, 2].max()) if inside.any() else float(c[:, 2].mean())
            best = z if best is None else max(best, z)
    return best


SNAP_M = 4.0  # ipr_peak search radius beyond a part's plan (diagnostics: landmark positions vs IPR)
PEAK_SHARE = 0.3  # the peak: IPR roof points in the top 30 % of the structure's height


def ipr_peak(roof_faces: tuple, near: list[int], area, ground: float) -> tuple[float, float, float] | None:
    """Centre of the IPR model's tall structure (dome, spire, tower top) inside `area`: the mean of
    its roof points in the top PEAK_SHARE of the height there. The IPR 3D model is measured; a
    part placed from an OSM point a few metres off it left half of the IPR dome standing beside
    the model's (St Francis, St Thomas: two cupolas)."""
    faces, start = roof_faces
    pts = []
    for i in near:
        for f in faces[start[i] : start[i + 1]]:
            if shapely.intersects(f, area):
                c = shapely.get_coordinates(f, include_z=True)
                pts.append(c[shapely.contains_xy(area, c[:, 0], c[:, 1])])
    if not pts:
        return None
    c = np.concatenate(pts)
    if len(c) < 3:
        return None
    top = float(c[:, 2].max())
    hi = c[c[:, 2] >= top - PEAK_SHARE * max(top - ground, 1.0)]
    if len(hi) < 3:
        return None
    cx, cz = float(hi[:, 0].mean()), float(hi[:, 1].mean())
    # how wide the tall structure is: its top band (a roof or dome, not the building it rises from;
    # a long ridge spreads its top band along the ridge and comes out wide)
    radius = float(np.hypot(hi[:, 0] - cx, hi[:, 1] - cz).max())
    return cx, cz, radius


def _scale_heights(p: dict, k: float) -> None:
    """Heights of a tower part (m above ground) times k."""
    for key in HEIGHT_KEYS:
        if p.get(key) is not None:
            p[key] = round(float(p[key]) * k, 2)
    if p.get("stages"):
        p["stages"] = [[n, w, round(a * k, 2), round(b * k, 2)] for n, w, a, b in p["stages"]]
    if p.get("spirelets"):
        n, base, tip, dia = p["spirelets"]
        p["spirelets"] = [n, None if base is None else round(base * k, 2), round(tip * k, 2), dia]
    if p.get("platforms"):
        p["platforms"] = [[round(h * k, 2), w] for h, w in p["platforms"]]
    for key, v in list((p.get("extra") or {}).items()):
        if key.endswith("_y_m"):
            p["extra"][key] = round(v * k, 2)


PATH_STEP_M = 6.0


def _snap_parapet(p: dict, raw: list, snap: Callable) -> None:
    """Statues and the arch path of a parapet part on the drawn (curved) deck: each OSM statue goes to
    its parapet at the nearest deck point, on the side it stands; the path samples the deck centre
    between the bridge ends (piers and arches follow it instead of the straight chord)."""
    statues = []
    for sx, sz in raw:
        r = snap(sx, sz)
        if r is None:
            continue
        x, z, dx, dz, half, y = r
        nx, nz = -dz, dx  # left of the deck direction
        side = 1.0 if (sx - x) * nx + (sz - z) * nz >= 0 else -1.0
        off = max(half - 0.4, 0.5)
        statues.append(
            [
                round(x + side * nx * off, 2),
                round(z + side * nz * off, 2),
                round(-side * nx, 4),
                round(-side * nz, 4),
                round(y, 2),
            ]
        )
    if statues:
        p["statues"] = statues
    ax, az, bx, bz = p["x0"], p["z0"], p["x1"], p["z1"]
    n = max(2, int(math.hypot(bx - ax, bz - az) / PATH_STEP_M) + 1)
    path = []
    for k in range(n):
        t = k / (n - 1)
        r = snap(ax + (bx - ax) * t, az + (bz - az) * t)
        if r is None:
            continue
        x, z, _, _, half, y = r
        if path and math.hypot(x - path[-1][0], z - path[-1][1]) < 1.0:
            continue
        path.append([round(x, 2), round(z, 2), round(y, 2), round(half, 2)])
    if len(path) >= 2:
        p["path"] = path


SNAP_MIN_M = 0.7  # smaller offsets are left alone
SNAP_MAX_M = 4.0  # ... and larger ones too (unless the part is wider): another structure
SNAP_TALL = 0.6  # the IPR peak must reach this share of the part's top above the ground to count


def _snap_to_ipr(p: dict, roof_faces: tuple, tree, base_abs: np.ndarray, lid: str, log: list) -> None:
    """Move a tower part onto the IPR model's own tower when one stands within SNAP_M of its plan.

    The IPR 3D model is measured; OSM points and estimated positions are often a few metres off.
    A model placed beside the IPR tower clips only part of it and leaves the rest standing: two
    roofs through each other (Clementinum Astronomical Tower, 2026-12-03). Only a compact peak
    counts (a dome, a spire, a tower roof), not a long ridge, and only one tall enough to be the
    tower itself."""
    if p["plan"] == "rect":
        return  # a hall or nave block, not a tower: its top band is a ridge
    area = _plan_poly(p, SNAP_M)
    near = [int(i) for i in tree.query(area, predicate="intersects")]
    if not near:
        return
    ground = float(np.nanmin(base_abs[near]))
    pk = ipr_peak(roof_faces, near, area, ground)
    if pk is None:
        return
    cx, cz, radius = pk
    top = _ipr_top(roof_faces, near, shapely.Point(cx, cz).buffer(1.0))
    if top is None or top - ground < SNAP_TALL * part_top(p) or radius > 0.75 * max(p["w"], p["d"]) + 2.0:
        return
    dx, dz = cx - p["x"], cz - p["z"]
    if not SNAP_MIN_M <= math.hypot(dx, dz) <= max(SNAP_MAX_M, 0.5 * max(p["w"], p["d"])):
        return
    p["x"], p["z"] = round(cx, 2), round(cz, 2)
    # the IPR roof wider than the model: clip it above the body (the tiers in build)
    over = radius - 0.5 * min(p["w"], p["d"]) + 0.5
    if over > p["_clip_extra"]:
        p["_clip_extra"] = round(over, 2)
    log.append([lid, p.get("name"), round(dx, 1), round(dz, 1)])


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
    roof_faces: tuple | None = None,
    deck_snap: Callable | None = None,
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
    lower: list[list] = []  # [landmark, part, model top, IPR top, scale] where the IPR body was taller
    kept_ipr: list[list] = []  # [landmark, part, IPR height, model height]: parts left to the IPR body
    snapped: list[list] = []  # [landmark, part, dx, dz]: tower parts moved onto the IPR tower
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
        replace = rec.get("kind") in REPLACE_KINDS or rec.get("replace") is True
        hide: set[int] = set(matched) if replace else set()
        clip: set[int] = set()
        hosts: list[tuple[dict, float, bool, list[int]]] = []
        for p in parts:
            t = p["type"]
            if t in FREE_TYPES or "bottom" in p:
                continue  # facades, statues and parts set on the structure hide and clip nothing
            if t in RECT_TYPES:
                poly = _rect(p)
                near = [int(i) for i in tree.query(poly, predicate="intersects")]
                hide.update(
                    i for i in near if shapely.area(shapely.intersection(fp[i], poly)) >= HIDE_SHARE * area[i]
                )
                continue
            extra = p.pop("clipMargin", 0.0)
            p["_clip_extra"] = extra
            if roof_faces is not None and not replace:
                _snap_to_ipr(p, roof_faces, tree, base_abs, rec["id"], snapped)
                extra = p["_clip_extra"]
            if p["plan"] == "circle":
                r = 0.5 * max(p["w"], p["d"]) + CLIP_MARGIN_M + extra
            else:
                r = 0.5 * math.hypot(p["w"], p["d"]) + CLIP_MARGIN_M + 1.5 * extra
            disc = shapely.Point(p["x"], p["z"]).buffer(r, quad_segs=8)
            near = [int(i) for i in tree.query(disc, predicate="intersects")]
            share = {i: shapely.area(shapely.intersection(fp[i], disc)) for i in near}
            # hidden: buildings mostly inside the tower's own plan (a little enlarged), not the wider
            # clip circle, which also swallowed chapels and wings beside a tower and left gaps
            plan = _plan_poly(p, REPLACE_HIDE_MARGIN_M if replace else PLAN_HIDE_MARGIN_M)
            inside = [
                i for i in near if shapely.area(shapely.intersection(fp[i], plan)) >= HIDE_SHARE * area[i]
            ]
            # the IPR model's own height inside the tower's outline (its roof faces there)
            if roof_faces is not None and not replace:
                top = _ipr_top(roof_faces, near, _plan_poly(p, 0.0))
                if top is not None:
                    ground_est = float(np.nanmin(base_abs[near]))
                    if top > ground_est + KEEP_IPR_RATIO * part_top(p):
                        # the IPR body is far taller here (a large measured dome or tower of its own):
                        # keep it whole instead of a model that could only sink into it or double it
                        p["_skip"] = True
                        kept_ipr.append([rec["id"], p.get("name"), round(top - ground_est, 1), part_top(p)])
                        continue
                    p["_ipr_top"] = top
            hide.update(inside)
            # a replace model is the whole building: whatever else of the IPR model overlaps its plan
            # (a tower inside a larger IPR building, a roof ring, neighbour roofs) is clipped from the ground
            rest = sorted((i for i in near if i not in hide), key=lambda i: -share[i])
            own = bool(inside) or bool(p.get("fromGround")) or replace
            hosts.append((p, r, own, rest))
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
                raw = p.pop("_raw", [])
                if deck_snap is not None and raw:
                    _snap_parapet(p, raw, deck_snap)
                # statues the deck snap could not place (none of them, or no deck near: the fixture area)
                # keep their parapet position and take the deck or ground height there
                at = deck_at or ground_at
                for q in p["statues"]:
                    if len(q) < 5:
                        y = float(at(q[0], q[1])) if at is not None else ground
                        q.append(round(y if math.isfinite(y) else ground, 2))
                p["y0"] = round(min((q[4] for q in p["statues"]), default=ground), 2)
            elif "bottom" in p:
                p["y0"] = round(ground + p["bottom"], 2)
            elif t in RECT_TYPES:
                p["y0"] = round(ground, 2)
        for p, _r, _own, _rest in hosts:
            # a model lower than the IPR body inside its own outline would sink into it (holes and
            # pits around towers and domes): scale its heights up to the measured IPR top
            it = p.pop("_ipr_top", None)
            mt = part_top(p)
            if it is not None and _rest and mt > 0 and it > ground + mt + LOWER_TOL_M:
                k = min((it - ground) / mt, MAX_RAISE)
                _scale_heights(p, k)
                lower.append([rec["id"], p.get("name"), round(ground + mt, 1), round(it, 1), round(k, 2)])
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
            extra = p.pop("_clip_extra", 0.0)
            # the tower's own plan from its base; with a clip margin, a wider plan only above the body
            # top (the IPR roof and corner turrets overhanging there). Widening the whole height also
            # removed IPR walls the model does not cover and left holes (Old Town Hall, 2026-12-02)
            body = p.get("bodyTop")
            tiers = [(REPLACE_CLIP_MARGIN_M if replace else 0.0, p["y0"] - CLIP_BELOW_M)]
            if extra > 0 and body is not None:
                tiers.append((extra, ground + float(body) - 1.0))
            for i in rest:
                # the circle bounds the search; the worker drops only faces inside the tower's own plan
                # (half width, half depth, front bearing, sides), so no ring of roof goes missing
                for ext, base_y in tiers:
                    clips.setdefault(i, []).append(
                        [
                            p["x"],
                            p["z"],
                            round(r, 2),
                            round(base_y, 2),
                            round(p["w"] / 2 + ext, 2),
                            round(p["d"] / 2 + ext, 2),
                            p["az"],
                            PLAN_SIDES.get(p["plan"], 4),
                            # only up to the model's top: where the IPR building rises above the model
                            # (the Municipal House dome), its faces stay instead of leaving a pit
                            round(ground + part_top(p) + CLIP_ABOVE_M, 2),
                        ]
                    )
        parts = [p for p in parts if not p.pop("_skip", False)]
        if not parts:
            continue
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
        {
            "version": 2,
            "landmarks": out,
            "clips": clip_out,
            "lowerThanIpr": lower,
            "keptIpr": kept_ipr,
            "snappedToIpr": snapped,
        },
        flags,
        owner,
    )
