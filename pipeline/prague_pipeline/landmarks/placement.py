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
from . import foot as front_foot
from . import riverside, schema, through, towerfit, turrets, works
from .body import auto_upper, tower_foot, upper_fronts
from .body import body as own_body
from .crest import crest
from .fronts import drawn_roof, expand, shared
from .ipr_fit import FIT_SEARCH_M, fit_round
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
BODY_SINK_M = 3.0  # a part on a `body` starts this far under its eave
BESIDE_M = 3.0  # pointed IPR roofs this near a tower's plan are listed when nothing clips them
TOWER_TYPES = {"tower", "lattice", "tv-tower", "dancing-house"}
PLAN_SIDES = {"square": 4, "rect": 4, "hexagon": 6, "octagon": 8, "circle": 0}  # 0 = round
RECT_TYPES = {"hall", "shed"}  # rectangular parts standing on the ground, hiding what is inside
FREE_TYPES = {
    "facade",
    "portico",
    "statue",
    "parapet",
    "fronts",
    "crest",
    "body",
    "dormers",
    "embankment",
    "stairs",
    "works",
}  # never hide or clip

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
    for t in p.get("tiers") or []:
        for key in ("from", "to", "h", "sill"):
            if key in t:
                t[key] = round(t[key] * k, 2)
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


ROAD_LIFT_M = 0.25  # road ribbons are drawn this far above the terrain (web render/surface.ts)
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


DECK_SAMPLE_M = 2.0
DECK_PCT = 90  # the deck meets the higher ground round it (a forecourt), not a dip or a ramp
DECK_UNDER_ROAD_M = 0.1  # a hair below the road ribbons drawn on that ground (web ROAD_LIFT 0.25)
DECK_MIN_M = 2.5
DECK_LOW_PCT = 5  # the hall's floor: the low ground along its outline, not a single DEM pit
DECK_GRID_M = 3.0  # ground samples inside the hall's outline
DECK_BAND_M = 1.0  # inside samples this close to the forecourt level are the forecourt over the roof
DECK_BELOW_GROUND_M = 0.5  # the roof stays this far under that ground and the roads drawn on it


def _decks(parts: list[dict], ground: float, ground_at: Ground | None) -> float | None:
    """Flat roofs of `deck` halls at the level of the ground along their outline; returns the top.

    A building whose roof is a forecourt (the 1970s hall of Praha hlavní nádraží under the deck
    in front of the Fanta building) must not stand above the road on that forecourt: the IPR
    body rose 3.3 m over it and cars drove through it (2026-12-03)."""
    top = None
    for p in parts:
        if not p.pop("deck", False) or p["type"] not in RECT_TYPES or ground_at is None:
            continue
        ring = _rect(p).exterior
        n = max(int(ring.length / DECK_SAMPLE_M), 8)
        pts = shapely.line_interpolate_point(ring, np.linspace(0, ring.length, n, endpoint=False))
        ys = np.array([ground_at(q.x, q.y) for q in pts], dtype=float)
        ys = ys[np.isfinite(ys)]
        if not len(ys):
            continue
        y = float(np.percentile(ys, DECK_PCT)) + ROAD_LIFT_M - DECK_UNDER_ROAD_M
        # the forecourt on top is the ground with its paths and roads: the roof at that level showed
        # through them in patches (user 2026-12-03), so it stays under the forecourt ground inside
        # the outline; only the domes and the walls down to the park are seen
        poly = _rect(p)
        x0, z0, x1, z1 = poly.bounds
        gx, gz = np.meshgrid(np.arange(x0, x1, DECK_GRID_M), np.arange(z0, z1, DECK_GRID_M))
        inner = shapely.points(gx.ravel(), gz.ravel())
        inner = inner[shapely.contains(poly, inner)]
        yi = np.array([ground_at(q.x, q.y) for q in inner], dtype=float)
        band = yi[np.isfinite(yi) & (yi >= y - ROAD_LIFT_M - DECK_BAND_M)]
        if len(band):
            y = min(y, float(np.percentile(band, 5)) - DECK_BELOW_GROUND_M)
        # the hall stands on the lowest ground along it (the park below the forecourt): the IPR body
        # there starts at the forecourt, so the landmark ground can be the deck level itself and the
        # hall was left a 7 m box over the forecourt that buried its domes (2026-12-03)
        y0 = min(ground, float(np.percentile(ys, DECK_LOW_PCT)))
        if y - y0 < DECK_MIN_M:
            continue
        p["y0"] = round(y0, 2)
        p["bodyTop"] = p["roofTop"] = round(y - ground, 2)
        p["roof"] = "flat"
        top = y if top is None else max(top, y)
    return top


def _shift_heights(p: dict, dh: float) -> None:
    """Heights of a part (m above the landmark ground) raised by dh."""
    for k in HEIGHT_KEYS:
        if p.get(k) is not None:
            p[k] = round(float(p[k]) + dh, 2)


def _carry(parts: list[dict], host: dict, dh: float) -> None:
    """Parts set on `host` (a `bottom` inside its plan: Medusa on Fred) rise with it by dh."""
    for q in parts:
        if q is host or "bottom" not in q:
            continue
        if math.hypot(q["x"] - host["x"], q["z"] - host["z"]) <= 0.5 * max(host["w"], host["d"]):
            q["bottom"] = round(float(q["bottom"]) + dh, 2)
            _shift_heights(q, dh)
            if "y0" in q:
                q["y0"] = round(float(q["y0"]) + dh, 2)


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
    kept_heights: list[list] = []  # [landmark, part, model top, IPR top]: keep_heights, IPR clipped
    fits: list[list] = []  # [landmark, part, dx, dz, old w, new w, roundness]: fit_ipr parts
    tower_fits: list[list] = []  # towerfit.fit: [landmark, part, dx, dz, old w, d, az, body, new ones]
    on_roof: list[list] = []  # [landmark, part, base, top]: parts set on a deck roof (absolute m)
    turret_fits: list[list] = []  # [landmark, part, dx, dz, old w, old d, new w, new d, turrets clipped]
    moved_out: list[list] = []  # [landmark, front, by]: fronts moved out over a wall standing before them
    behind: list[list] = []  # [landmark, front, length, depth, x, z]: fronts a wall still comes through
    beside: list[list] = []  # [landmark, part, x, z, top above ground]: pointed IPR roofs left at a part
    decks: list[list] = []  # [landmark, part, IPR hidden, IPR clipped above the deck, ground, deck top]
    flags = np.zeros(len(b), dtype=np.int64)
    owner: dict[int, str] = {}
    clips: dict[int, list[list[float]]] = {}
    painted: dict[int, dict[str, str]] = {}  # building id -> wall and trim colour of its landmark
    out = []
    ids = b["building_id"].to_numpy(dtype=np.int64)
    for rec in recs:
        loc = rec.get("location") or {}
        matched = notable_rows.get(rec.get("notable") or rec["id"], [])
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
        deck_over: list[tuple[dict, list[int]]] = []
        moves: list[tuple[float, float, float, float, float]] = []  # fitted parts: old x, z, radius, dx, dz
        for p in parts:
            t = p["type"]
            if t == "works":
                stands = works.outline(p)
                hide.update(
                    int(i)
                    for i in tree.query(stands, predicate="intersects")
                    if shapely.area(shapely.intersection(fp[i], stands)) >= HIDE_SHARE * area[i]
                )
            if t in FREE_TYPES or "bottom" in p or p.get("onRoof"):
                continue  # facades, statues and parts set on the structure hide and clip nothing
            if t in RECT_TYPES:
                poly = _rect(p)
                near = [int(i) for i in tree.query(poly, predicate="intersects")]
                inside = {
                    i for i in near if shapely.area(shapely.intersection(fp[i], poly)) >= HIDE_SHARE * area[i]
                }
                hide.update(inside)
                if p.get("deck"):
                    # a deck hall: IPR buildings only partly inside it (a larger body reaching past the
                    # outline) keep their faces outside and lose those above the deck (2026-12-03: the
                    # IPR roof 3.3 m over the deck buried its domes)
                    over = [
                        i
                        for i in near
                        if i not in inside and shapely.area(shapely.intersection(fp[i], poly)) > 1.0
                    ]
                    deck_over.append((p, over))
                    decks.append([rec["id"], p.get("name"), len(inside), len(over)])
                continue
            extra = p.pop("clipMargin", 0.0)
            p["_clip_extra"] = extra
            fitted = None
            if p.pop("fitIpr", False) and roof_faces is not None:
                ox, oz, orad = p["x"], p["z"], 0.5 * max(p["w"], p["d"])
                look = shapely.Point(ox, oz).buffer(orad + FIT_SEARCH_M)
                fitted = fit_round(p, roof_faces, [int(i) for i in tree.query(look, predicate="intersects")])
                if fitted is not None:
                    fits.append([rec["id"], p.get("name"), *fitted])
                    moves.append((ox, oz, orad, p["x"] - ox, p["z"] - oz))
            if roof_faces is not None and not replace and fitted is None:
                got = None
                if t == "tower" and rec.get("kind") in towerfit.KINDS:
                    look = shapely.Point(p["x"], p["z"]).buffer(max(p["w"], p["d"]) + towerfit.SEARCH_M)
                    close = [int(i) for i in tree.query(look, predicate="intersects")]
                    if close:
                        under = tree.query(_plan_poly(p, 0.5), predicate="intersects")
                        low = float(np.nanmin(base_abs[under if len(under) else close]))
                        got = towerfit.fit(p, *roof_faces, close, low, rec.get("keep_heights") is not True)
                if got is not None:
                    tower_fits.append([rec["id"], p.get("name"), *got])
                elif not p.get("fixed"):
                    _snap_to_ipr(p, roof_faces, tree, base_abs, rec["id"], snapped)
                extra = p["_clip_extra"]
            p.pop("measured", None)
            if roof_faces is not None and not replace and p.get("turrets"):
                reach = _plan_poly(p, 3 * turrets.CORNER_REACH)
                tops = turrets.pointed_tops(
                    roof_faces, [int(i) for i in tree.query(reach, predicate="intersects")], reach
                )
                moved, got = turrets.fit(p, tops)
                p["_turret_tops"] = got
                if moved is not None or got:
                    turret_fits.append([rec["id"], p.get("name"), *(moved or ["not moved"]), len(got)])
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
        for ox, oz, orad, dx, dz in moves:
            # parts set on a fitted part (Medusa on Fred) move with it
            for q in parts:
                if ("bottom" in q or q.get("onRoof")) and math.hypot(q["x"] - ox, q["z"] - oz) <= orad:
                    q["x"], q["z"] = round(q["x"] + dx, 2), round(q["z"] + dz, 2)
        # the landmark's own building drawn by the model: hidden in the city layer, its roof cut out
        # under the towers and domes standing on it
        body_rows: list[int] = []
        for j, p in enumerate(parts):
            if p["type"] != "body":
                continue
            body_rows = [i for i in matched if i not in hide]
            if not body_rows:
                # not in notable_buildings: the building there and those its towers rise from
                here = tree.query(shapely.Point(x0, z0), predicate="intersects").tolist()
                stands = {rest[0] for _p, _r, _own, rest in hosts if rest}
                body_rows = sorted((stands | set(here)) - hide)
            for q in p.pop("_also", []):  # the neighbours the record names as its own
                more = tree.query(shapely.Point(q), predicate="intersects").tolist()
                body_rows = sorted((set(body_rows) | set(more)) - hide)
            plans = [_plan_poly(q, 0.0) for q, *_ in hosts if not q.get("_skip")]
            tops = [
                (q, float(o["bottom"]))
                for o in parts
                if o["type"] in TOWER_TYPES and "bottom" in o
                for q in [_plan_poly(o, 0.0)]
                if not any(shapely.covers(h, shapely.centroid(q)) for h in plans)
            ]
            made = own_body(p, body_rows, plans, roof_faces, base_abs, tree, tops)
            if made is None:
                body_rows = []
                parts.pop(j)
            else:
                parts[j] = made
                made["ids"] = [int(ids[i]) for i in body_rows]
                hide.update(body_rows)
                own = [[(q["x0"], q["z0"]), (q["x1"], q["z1"])] for q in parts if q["type"] == "facade"]
                base = float(np.nanmin(base_abs[body_rows]))
                walls_of = made | {"walls": sum((a["walls"] for a in made.get("areas", [])), made["walls"])}
                ups = [p["upper"]] if p.get("upper") else []
                if not ups and (p.get("autoUpper") or "church" in str(rec.get("kind"))):
                    sharp = any(t.get("kind") == "lancet" for q in parts for t in q.get("tiers") or [])
                    bay = next((q["bay"] for q in parts if q["type"] == "fronts"), 5.0)
                    ups = auto_upper(made, base, p.get("autoUpper") or ("lancet" if sharp else "arch"), bay)
                for up in ups:
                    new = upper_fronts({"upper": up}, walls_of, base, own, plans)
                    own += [[(q["x0"], q["z0"]), (q["x1"], q["z1"])] for q in new]
                    parts += new
            break
        # facades: snap to the outline of the building they belong to
        walls: list[int] = []
        for p in parts:
            if p["type"] == "facade":
                row = snap_wall(p, fp, tree)
                if row is not None:
                    walls.append(row)
        if walls:  # the named fronts first, so that no other front takes the wall they move onto
            foot = float(np.nanmin(base_abs[walls]))
            moved_out += through.move_out(rec["id"], parts, foot, fp, tree, roof_faces, True)[0]
        # composed fronts on every other outer wall of the landmark's own building
        if any(p["type"] in ("fronts", "crest") for p in parts):
            own_rows = body_rows or [i for i in matched if i not in hide]
            if not own_rows:
                # no body of its own in notable_buildings: the building each tower rises out of most
                here = tree.query(shapely.Point(x0, z0), predicate="intersects").tolist()
                own_rows = sorted({rest[0] for _p, _r, _own, rest in hosts if rest} | set(here) - hide)
                # its centre lies in a courtyard: the building its named fronts stand on (Archbishop's Palace)
                own_rows = own_rows or sorted(set(walls) - hide)
            eave_abs = b["eave_abs"].to_numpy(dtype=float)
            taken = [[(p["x0"], p["z0"]), (p["x1"], p["z1"])] for p in parts if p["type"] == "facade"]
            grown = []
            # where a tower model stands on the building: its plan and where it starts (None: the ground)
            feet = []
            for q, _r, own, rest in hosts:
                foot = None if own or not rest or q.get("fixed") else float(b["eave_abs"].iat[rest[0]])
                if foot is not None and q.get("bodyTop") is not None:
                    foot = min(foot, float(base_abs[rest[0]]) + max(float(q["bodyTop"]) - 3.0, 0.0))
                feet.append((_plan_poly(q, 0.8), foot))
            roofs_drawn = drawn_roof(parts)
            for p in parts:
                if p["type"] == "fronts":
                    # the rest of the body takes the fronts' colours (a green tower stood on red walls)
                    cols = (rec.get("colours") or {}) | (p.get("colours") or {})
                    for i in own_rows:
                        painted.setdefault(int(ids[i]), {k: cols[k] for k in ("wall", "trim") if k in cols})
                    p["_taken"], p["_towers"] = taken, feet
                    got = expand(p, own_rows, fp, tree, base_abs, eave_abs, roof_faces, roofs_drawn)
                    through.set_statues(p.pop("_statues", []), got)
                    named = [q for q in parts if q["type"] == "facade"]
                    got = [g for g in got if all(min(shared(q, g)) <= 1.0 for q in named)]
                    taken = taken + [[(q["x0"], q["z0"]), (q["x1"], q["z1"])] for q in got]
                    more, rows_ = through.give_back(rec["id"], p.pop("_plain", []), got)
                    moved_out += rows_
                    for q in got:
                        q["_auto"] = True  # its eave was measured on this wall
                    grown += got + more
                elif p["type"] == "crest":
                    base = float(np.nanmin(base_abs[own_rows])) if own_rows else 0.0
                    if own_rows and (q := crest(p, own_rows, roof_faces, base)):
                        grown.append(q)
                else:
                    grown.append(p)
            parts = grown
        rows = sorted(hide | clip | set(matched) | set(walls) | {i for _p, over in deck_over for i in over})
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
                if not p.pop("_auto", False) and row is not None and ground_at is not None:
                    front_foot.lift(p, ground_at, roof_faces, row)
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
            elif t in ("embankment", "stairs") and ground_at is not None:
                riverside.place(p, ground_at, deck_snap, ground)
            elif t == "works" and ground_at is not None:
                works.place(p, ground_at, ground)
            elif "bottom" in p:
                p["y0"] = round(ground + p["bottom"], 2)
            elif t in RECT_TYPES:
                p["y0"] = round(ground, 2)
        roof_abs = _decks(parts, ground, ground_at)
        for p, over in deck_over:
            if p.get("bodyTop") is None:
                continue
            top = ground + float(p["bodyTop"])
            decks[-len(deck_over) :] = [
                d + [round(ground, 2), round(top, 2)] if len(d) == 4 else d for d in decks[-len(deck_over) :]
            ]
            for i in over:
                clip.add(i)
                clips.setdefault(i, []).append(
                    [p["x"], p["z"], round(0.5 * math.hypot(p["w"], p["d"]), 2), round(top - CLIP_BELOW_M, 2)]
                    + [
                        round(p["w"] / 2, 2),
                        round(p["d"] / 2, 2),
                        p["az"],
                        PLAN_SIDES["rect"],
                        round(top + 60.0, 2),
                    ]
                )
        keep = rec.get("keep_heights") is True
        for p, _r, _own, _rest in hosts:
            # a model lower than the IPR body inside its own outline would sink into it (holes and
            # pits around towers and domes): scale its heights up to the measured IPR top
            it = p.pop("_ipr_top", None)
            ft = p.pop("_fit_top", None)
            mt = part_top(p)
            if ft is not None:
                # a fitted part takes the height of its own IPR roof, not of the taller body beside it
                # inside its plan, and parts set on it rise with it (Dancing House: Fred 5.5 m under its
                # IPR roof left the IPR shell open over it, the Medusa dome went with Fred, 2026-12-04)
                if mt > 0 and ft > ground + mt + LOWER_TOL_M:
                    k = min((ft - ground) / mt, MAX_RAISE)
                    _scale_heights(p, k)
                    _carry(parts, p, part_top(p) - mt)
                    lower.append([rec["id"], p.get("name"), round(ground + mt, 1), round(ft, 1), round(k, 2)])
                continue
            if it is not None and _rest and mt > 0 and it > ground + mt + LOWER_TOL_M:
                if keep:
                    # `keep_heights`: the sourced heights stand; the IPR faces inside the plan go up to
                    # the IPR top instead (Dancing House: Fred was stretched to the IPR peak of the
                    # Medusa dome above it, swallowed the dome and z-fought the IPR roof, 2026-12-03)
                    p["_clip_top"] = it
                    kept_heights.append([rec["id"], p.get("name"), round(ground + mt, 1), round(it, 1)])
                    continue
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
            if any(i in body_rows for i in rest):
                # its roof is cut out under the part: close it below
                low = tower_foot(_plan_poly(p, 0.0), body_rows, fp, roof_faces)
                y0 = ground if low is None else max(ground, min(y0, low) - BODY_SINK_M)
            p["y0"] = round(y0, 2)
            if rest:
                p["r"] = round(r, 2)
            extra = p.pop("_clip_extra", 0.0)
            # the tower's own plan from its base; with a clip margin, a wider plan only above the body
            # top (the IPR roof and corner turrets overhanging there). Widening the whole height also
            # removed IPR walls the model does not cover and left holes (Old Town Hall, 2026-12-02)
            body = p.get("bodyTop")
            ceiling = max(ground + part_top(p), p.pop("_clip_top", -math.inf)) + CLIP_ABOVE_M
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
                            round(ceiling, 2),
                        ]
                    )
            for t in p.pop("_turret_tops", []):
                if t.row in rest:
                    clips.setdefault(t.row, []).append(turrets.clip(t, p["y0"] - CLIP_BELOW_M))
            if roof_faces is not None and rest:
                area_ = _plan_poly(p, BESIDE_M)
                for t in turrets.pointed_tops(roof_faces, rest, area_):
                    if t.y > p["y0"] + 0.5 and not turrets.clipped(t, clips.get(t.row, [])):
                        beside.append(
                            [rec["id"], p.get("name"), round(t.x), round(t.z), round(t.y - ground, 1)]
                        )
        parts = [p for p in parts if not p.pop("_skip", False)]
        if not parts:
            continue
        for p in parts:
            if roof_abs is not None and p.get("fromGround") and ground_at is not None and "y0" in p:
                # beside a deck hall, a part from the ground stands on the terrain at its own place
                # (the staircase drums from the park up past the forecourt), not on the deck level
                gy = float(ground_at(p["x"], p["z"]))
                if math.isfinite(gy) and gy < ground - 0.5:
                    p["y0"] = round(gy, 2)
                    _shift_heights(p, gy - ground)
            if p.pop("onRoof", False):
                base = roof_abs if roof_abs is not None else ground
                p["y0"] = round(base, 2)
                _shift_heights(p, base - ground)
                on_roof.append([rec["id"], p.get("name"), round(base, 2), round(ground + part_top(p), 2)])
            p.setdefault("y0", round(ground, 2))
        got_out, got_left = through.move_out(rec["id"], parts, ground, fp, tree, roof_faces)
        moved_out += got_out
        behind += got_left
        for i in hide:
            flags[i] |= FLAG_LM_HIDE
        for i in clip - hide:
            flags[i] |= FLAG_LM_CLIP
        for i in rows:
            owner.setdefault(int(ids[i]), rec["id"])
        pick = sorted(hide & set(matched)) or sorted(hide) or rows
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
            "keptHeights": kept_heights,
            "fittedToIpr": fits,
            "onRoof": on_roof,
            "decks": decks,
            "turretFits": turret_fits,
            "towerFits": tower_fits,
            "iprBeside": beside,
            "painted": painted,
            "movedOut": moved_out,
            "behindWalls": behind,
        },
        flags,
        owner,
    )
