"""Exact cuts of the mapped (IPR) roofs under landmark towers.

The renderer drops only whole triangles inside a tower's plan, so triangles across its outline stood on
as loose panels and left holes, and the building's own tower showed round a slimmer model (St Nicholas
in the Old Town, user 2026-12-23). Here the roof faces are cut along the plans before they are packed or
drawn as a `body`; what is left of the building's own tower beside the plan is laid flat at the level of
the roof round it, and every gap is closed at that level, so the roof stays one whole surface.
"""

from __future__ import annotations

import math

import numpy as np
import shapely

CUT_IN_M = 0.25  # the roof reaches this far under the wall of the model
REACH_M = 3.5  # the building's own tower stands within this of the model's plan ...
RISE_M = 3.0  # ... and this much over the roof round it
AROUND_M = 10.0  # that roof: what lies within this of the plan
SLIT_M = 0.12  # thinner gaps are joints
GAP_M2 = 0.3
MIN_M2 = 0.05
MAX_ROUNDS = 6
TOUCH_M = 0.3
PLAN_SIDES = {"square": 4, "rect": 4, "octagon": 8, "hexagon": 6, "circle": 0}

Clip = tuple[
    shapely.Polygon, float, float, shapely.Polygon | None
]  # plan, from, up to (absolute m), the model's own plan
Piece = tuple[shapely.Polygon, np.ndarray]  # flat polygon and its plane a x + b z + c


def plan(
    x: float, z: float, hw: float, hd: float, az: float, sides: int, grow: float = 0.0
) -> shapely.Polygon:
    """A tower's plan as the web draws it: across (cos, sin), front (sin, -cos) of its bearing."""
    a = math.radians(az)
    n = sides if sides >= 3 else 32
    k = 1 / math.cos(math.pi / n)
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n + math.pi / n
        u, v = math.cos(t) * (hw + grow) * k, math.sin(t) * (hd + grow) * k
        pts.append((x + u * math.cos(a) + v * math.sin(a), z + u * math.sin(a) - v * math.cos(a)))
    return shapely.Polygon(pts)


def flat(f) -> shapely.Geometry:
    g = shapely.force_2d(f)
    return g if shapely.is_valid(g) else shapely.make_valid(g)


def plane(ring: np.ndarray) -> np.ndarray:
    o = ring[:, :2].mean(axis=0)
    k, *_ = np.linalg.lstsq(np.column_stack([ring[:, :2] - o, np.ones(len(ring))]), ring[:, 2], rcond=None)
    return np.array([k[0], k[1], k[2] - k[0] * o[0] - k[1] * o[1]])


def height(q, k: np.ndarray) -> float:
    c = shapely.get_coordinates(shapely.centroid(q))[0]
    return float(k[0] * c[0] + k[1] * c[1] + k[2])


def _polys(g) -> list[shapely.Polygon]:
    return [q for q in shapely.get_parts(g) if q.geom_type == "Polygon" and shapely.area(q) >= MIN_M2]


class Around:
    """The roofs round a tower's plan `p`: what reaches past the ring its own mapped tower can fill."""

    def __init__(self, pieces: list[Piece], p: shapely.Polygon) -> None:
        self.ring = shapely.buffer(p, REACH_M)
        g = np.array([q for q, _ in pieces], dtype=object)
        near = np.flatnonzero(shapely.dwithin(g, p, AROUND_M) & ~shapely.covered_by(g, self.ring))
        self.geom = g[near]
        self.high = np.array([height(*pieces[n]) for n in near])

    def level(self, q: shapely.Geometry) -> float | None:
        """The roof height beside `q`: the lowest of what it touches, else of what is nearest."""
        if not len(self.geom):
            return None
        d = shapely.distance(self.geom, q)
        return float(self.high[d <= d.min() + TOUCH_M].min())

    def stands_out(self, q: shapely.Geometry, h: float, top: float) -> bool:
        """`q` at height `h` is a piece of the mapped tower."""
        if h >= top or not shapely.covered_by(q, self.ring):
            return False
        level = self.level(q)
        return level is not None and h > level + RISE_M


def cut(faces, clips: list[Clip], context: list[Piece] | None = None) -> tuple[list[Piece], int]:
    """The roof `faces` without what stands in the plans, one closed surface outside the models; and how
    many faces changed. `context` are the roofs of the buildings beside it."""
    pieces: list[Piece] = []
    was, changed = [], 0
    used = set()
    beside = context or []
    for f in faces:
        ring = shapely.get_coordinates(shapely.get_exterior_ring(f), include_z=True)
        g = flat(f)
        if len(ring) < 4 or shapely.area(g) < MIN_M2:
            continue
        k = plane(ring)
        was.append(g)
        n = 0
        for j, (p, y0, top, _m) in enumerate(clips):
            if ring[:, 2].max() > top:
                continue  # the building's own roof over a smaller model stays (Municipal House)
            inner = shapely.buffer(p, -CUT_IN_M, join_style="mitre")
            part = shapely.intersection(g, inner)
            if shapely.area(part) < 0.02 or height(part, k) <= y0:
                continue
            g = shapely.difference(g, inner)
            used.add(j)
            n = 1
        changed += n
        pieces += [(q, k) for q in _polys(g)]
    towers = sorted(used | {j for j, c in enumerate(clips) if c[3] is not None})
    # (repeated: a neighbour's roof counts as the level only once the tower beside it is down)
    for _ in range(MAX_ROUNDS):
        laid = 0
        for j in towers:
            if not pieces:
                break
            p, _y0, top, own = clips[j]
            around = Around(pieces + beside, p if own is None else own)
            for n, (q, k) in enumerate(pieces):
                if around.stands_out(q, height(q, k), top):
                    pieces[n] = (q, np.array([0.0, 0.0, around.level(q)]))
                    laid += 1
        changed += laid
        if not laid:
            break
    if used:
        plans = [clips[j][0] for j in sorted(used)]
        models = [m for _p, _y0, _top, m in clips if m is not None]
        now = shapely.union_all([shapely.buffer(q, SLIT_M) for q, _ in pieces] + models)
        gaps = shapely.buffer(shapely.difference(shapely.union_all(was), now), SLIT_M)
        roofs = pieces + beside
        for q in _polys(gaps):
            if shapely.area(q) < GAP_M2 or not roofs:
                continue
            level = Around(roofs, min(plans, key=lambda t: shapely.distance(t, q))).level(q)
            if level is not None:
                pieces.append((q, np.array([0.0, 0.0, level])))
    return pieces, changed


def set_on(pieces: list[Piece], tops: list[tuple[shapely.Polygon, float]]) -> list[Piece]:
    """The roof under parts set on it (`tops`: plan and foot): the building's own turret or dome there is
    taken off down to the foot, inside the plan and round it. It stood through the model as grey panels
    (Municipal Court, user 2026-12-23)."""
    for p, y in tops:
        inner = shapely.buffer(p, -CUT_IN_M, join_style="mitre")
        out: list[Piece] = []
        for q, k in pieces:
            part = shapely.intersection(q, inner)
            c = shapely.get_coordinates(part)
            if shapely.area(part) < 0.02 or float((c @ k[:2] + k[2]).max()) <= y + CUT_IN_M:
                out.append((q, k))
                continue
            out += [(r, k) for r in _polys(shapely.difference(q, inner))]
            out += [(r, np.array([0.0, 0.0, y])) for r in _polys(part)]
        around = Around(out, p)
        for n, (q, k) in enumerate(out):
            h = height(q, k)
            if h > y + 1.0 and around.stands_out(q, h, math.inf):
                out[n] = (q, np.array([0.0, 0.0, around.level(q)]))
        pieces = out
    return pieces


def lift(piece: Piece) -> shapely.Polygon:
    q, k = piece

    def up(r) -> np.ndarray:
        c = shapely.get_coordinates(r)
        return np.column_stack([c, c @ k[:2] + k[2]])

    return shapely.Polygon(up(q.exterior), [up(r) for r in q.interiors])


def clip_plans(rows: list[list[float]], models: dict[tuple[float, float], shapely.Polygon]) -> list[Clip]:
    """The clip rows of placement.py [x, z, r, from, half w, half d, bearing, sides, top] of one building;
    `models` are the plans of the drawn towers by their centre. Most rows reach a little past the model
    (its margin, the circle of a corner turret): that much roof must be closed again."""
    return [
        (plan(x, z, hw, hd, az, int(sides)), y0, top, models.get((x, z)))
        for x, z, _r, y0, hw, hd, az, sides, top in rows
    ]


def cut_clipped(prep, doc: dict) -> dict:
    """Cuts the roof faces of the clipped buildings of `prep` (pack/buildings_pack.Prepared) in place."""
    ids = prep.b["building_id"].to_numpy()
    rows = {int(np.searchsorted(ids, int(i))): v for i, v in doc["clips"].items()}
    models = {
        (p["x"], p["z"]): plan(
            p["x"], p["z"], p["w"] / 2, p["d"] / 2, p["az"], PLAN_SIDES.get(p.get("plan"), 4)
        )
        for lm in doc["landmarks"]
        for p in lm["parts"]
        if p.get("w") is not None and p.get("x") is not None
    }
    faces, area, counts = [], [], np.diff(prep.face_start).copy()
    n_cut = at = 0
    whole = prep.faces
    for i in sorted(rows):
        s, e = int(prep.face_start[i]), int(prep.face_start[i + 1])
        faces.append(prep.faces[at:s])
        area.append(prep.face_area[at:s])
        at = e
        beside = [
            (flat(f), plane(shapely.get_coordinates(shapely.get_exterior_ring(f), include_z=True)))
            for o in rows
            if o != i and {(c[0], c[1]) for c in rows[o]} & {(c[0], c[1]) for c in rows[i]}
            for f in whole[prep.face_start[o] : prep.face_start[o + 1]]
        ]
        pieces, n = cut(whole[s:e], clip_plans(rows[i], models), beside)
        if not n:
            faces.append(prep.faces[s:e])
            area.append(prep.face_area[s:e])
            continue
        n_cut += n
        got = np.empty(len(pieces), dtype=object)
        got[:] = [lift(p) for p in pieces]
        faces.append(got)
        # the measured area lies on the slope
        area.append(np.array([shapely.area(q) * math.sqrt(1 + k[0] ** 2 + k[1] ** 2) for q, k in pieces]))
        counts[i] = len(pieces)
    prep.faces = np.concatenate([*faces, prep.faces[at:]])
    prep.face_area = np.concatenate([*area, prep.face_area[at:]])
    prep.face_start = np.r_[0, np.cumsum(counts)]
    return {"buildings": len(rows), "faces_cut": n_cut}
