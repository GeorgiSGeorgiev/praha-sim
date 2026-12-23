"""The landmark's own building as part of its model (part type `body`).

The IPR building is hidden and drawn once by the landmark model instead: its measured roof faces in the
landmark's roof colour, and walls from every edge where the surface drops. Where a tower or a dome of the
record stands on it, the roof is cut out and whatever the IPR model had there (its own drum, dome or
turret) is laid flat (cut.py), so no second drum or roof shows under or beside the model
(St Nicholas, 2026-12-23).
"""

from __future__ import annotations

import math

import numpy as np
import shapely

from .cut import AROUND_M, cut, flat, plane, set_on
from .walls import PROUD_M

CLEAR_M = 1.0  # an upper front keeps this far from a tower's plan
EDGE_TOL = 0.12  # edges of two faces this close are one edge


def _tris(q: shapely.Polygon, k: np.ndarray) -> list[list[float]]:
    out = []
    for t in shapely.get_parts(shapely.constrained_delaunay_triangles(q)):
        c = shapely.get_coordinates(t)[:3]
        # counter-clockwise from above in a y-up frame with z to the south
        if (c[1, 0] - c[0, 0]) * (c[2, 1] - c[0, 1]) - (c[2, 0] - c[0, 0]) * (c[1, 1] - c[0, 1]) > 0:
            c = c[::-1]
        out.append([round(float(v), 2) for x, z in c for v in (x, k[0] * x + k[1] * z + k[2], z)])
    return out


def _split(a: np.ndarray, b: np.ndarray, corners: np.ndarray, tree: shapely.STRtree) -> list[tuple]:
    """The edge a-b cut at the corners of other faces lying on it: each piece has one neighbour. (With one
    neighbour looked up at the middle of a long edge the rest of it stayed open: St Vitus, St James.)"""
    d = b - a
    length = float(np.hypot(*d))
    if length < 0.4:
        return [(a, b)]
    near = corners[tree.query(shapely.LineString([a, b]), predicate="dwithin", distance=EDGE_TOL)]
    t = np.unique(np.round((near - a) @ d / length**2, 4))
    t = t[(t * length > 0.15) & ((1 - t) * length > 0.15)]
    keep = [0.0]
    for v in t.tolist():
        if (v - keep[-1]) * length > 0.15:
            keep.append(v)
    ends = [a + d * v for v in keep] + [b]
    return list(zip(ends[:-1], ends[1:], strict=True))


def _walls(roof: list[tuple[shapely.Polygon, np.ndarray]], base: float) -> list[list[float]]:
    """[x0, z0, top0, x1, z1, top1, bottom0, bottom1] under every edge above its neighbour (or the base)."""
    tree = shapely.STRtree([q for q, _ in roof])
    corners = np.unique(np.round(shapely.get_coordinates([q for q, _ in roof]), 2), axis=0)
    at = shapely.STRtree(shapely.points(corners))
    out = []
    for i, (q, k) in enumerate(roof):
        q = shapely.geometry.polygon.orient(q, 1.0)
        for ring in (q.exterior, *q.interiors):
            c = np.asarray(ring.coords)[:, :2]
            for a, b in (p for e in zip(c[:-1], c[1:], strict=True) for p in _split(*e, corners, at)):
                d = b - a
                length = float(np.hypot(*d))
                if length < 0.05:
                    continue
                n = np.array([d[1], -d[0]]) / length
                m = (a + b) / 2 + n * EDGE_TOL  # just outside the edge
                ya, yb = (float(k[0] * p[0] + k[1] * p[1] + k[2]) for p in (a, b))
                lo = [base, base]
                for j in tree.query(shapely.Point(m), predicate="intersects"):
                    if j == i:
                        continue
                    g = roof[j][1]
                    lo = [
                        max(v, float(g[0] * p[0] + g[1] * p[1] + g[2]))
                        for v, p in zip(lo, (a, b), strict=True)
                    ]
                if ya - lo[0] < 0.1 and yb - lo[1] < 0.1:
                    continue
                # a hand below the neighbour, so no gap opens along the joint
                lo = [min(v - 0.1, y) if v > base else v for v, y in zip(lo, (ya, yb), strict=True)]
                out.append([round(float(v), 2) for v in (*a, ya, *b, yb, *lo)])
    return out


def _areas(areas: list[dict], faces: list, walls: list, base: float) -> tuple[list[dict], list, list]:
    """Roof faces and walls standing within `radius` of a point (and over `above` m) take that area's
    colours; what is left stays the body's."""
    out = []
    for a in areas:
        x, z, r, lo = a["x"], a["z"], a["radius"], base + (a.get("above") or -1e3)

        def roof_in(face: list, x=x, z=z, r=r, lo=lo) -> bool:
            c = np.asarray(face).reshape(-1, 3).mean(axis=0)
            return bool(np.hypot(c[0] - x, c[2] - z) <= r and c[1] >= lo)

        def wall_in(w: list, x=x, z=z, r=r, lo=lo) -> bool:
            return bool(np.hypot((w[0] + w[3]) / 2 - x, (w[1] + w[4]) / 2 - z) <= r and min(w[2], w[5]) >= lo)

        mine = [t for t in faces if roof_in(t)]
        out.append(_roof(mine) | {"walls": [w for w in walls if wall_in(w)], "colours": a["colours"]})
        faces = [t for t in faces if not roof_in(t)]
        walls = [w for w in walls if not wall_in(w)]
    return out, faces, walls


def _roof(faces: list) -> dict:
    """`roofTris`, and how many of them make each face (for the audit)."""
    return {"roofTris": [t for f in faces for t in f], "faceTris": [len(f) for f in faces]}


def _beside(rows: list[int], plans: list, f, start, tree: shapely.STRtree | None) -> list:
    """The roofs of the other buildings round the towers `plans` (a tower stands between nave and house)."""
    if tree is None or not plans:
        return []
    near = np.unique(tree.query(np.array(plans, dtype=object), predicate="dwithin", distance=AROUND_M)[1])
    return [
        (flat(q), plane(shapely.get_coordinates(shapely.get_exterior_ring(q), include_z=True)))
        for i in near.tolist()
        if i not in rows
        for q in f[start[i] : start[i + 1]]
    ]


def body(
    p: dict,
    rows: list[int],
    plans: list,
    roof_faces: tuple | None,
    base_abs,
    tree: shapely.STRtree | None = None,
    tops: list[tuple] | None = None,
) -> dict | None:
    """The part of the buildings `rows`; `plans` are the plans of the record's towers and domes on them,
    `tree` the footprints of all buildings, `tops` the plans and feet (above the base) of parts set on it."""
    if roof_faces is None or not rows:
        return None
    f, start = roof_faces
    faces, walls = [], []
    beside = _beside(rows, plans, f, start, tree)
    for i in rows:
        roof, _ = cut(f[start[i] : start[i + 1]], [(q, -np.inf, np.inf, q) for q in plans], beside)
        roof = set_on(roof, [(q, float(np.nanmin(base_abs[rows])) + y) for q, y in tops or []])
        for q, k in roof:
            if t := _tris(q, k):
                faces.append(t)
        walls += _walls(roof, float(base_abs[i]) - 1.0)
    if not faces:
        return None
    areas, faces, walls = _areas(p.get("areas") or [], faces, walls, float(np.nanmin(base_abs[rows])))
    out: dict = {"type": "body", "name": p.get("name"), **_roof(faces), "walls": walls}
    if areas:
        out["areas"] = areas
    out["y0"] = round(float(np.nanmin(base_abs[rows])), 2)
    if p.get("colours"):
        out["colours"] = p["colours"]
    if p.get("outline"):  # drawn over its outline by a generator of its own
        out |= {"outline": p["outline"], "roofTris": [], "faceTris": [], "walls": []}
        out.pop("areas", None)
    return out


def tower_foot(plan: shapely.Polygon, rows: list[int], fp: np.ndarray, roof_faces: tuple) -> float | None:
    """Where a tower on the buildings `rows` has to start: the lowest roof along its plan, None when a side
    of it stands free (from the ground then). A tower that started at the eaves left the wall under it
    open where it stands at the building's edge (Týn, 2026-12-23)."""
    ring = shapely.boundary(shapely.buffer(plan, 0.25, join_style="mitre"))
    if shapely.length(shapely.difference(ring, shapely.union_all(shapely.buffer(fp[rows], 0.05)))) > 0.6:
        return None
    f, start = roof_faces
    low = np.inf
    for i in rows:
        for q in f[start[i] : start[i + 1]]:
            part = shapely.intersection(flat(q), ring)
            if shapely.length(part) < 0.3:
                continue
            k = plane(shapely.get_coordinates(shapely.get_exterior_ring(q), include_z=True))
            c = shapely.get_coordinates(part)
            low = min(low, float((k[0] * c[:, 0] + k[1] * c[:, 1] + k[2]).min()))
    return low if np.isfinite(low) else None


JOIN_M = 1.2  # wall pieces on one line with a gap up to this are one wall
LINE_M = 0.35
UPPER_MIN_M = 3.5
UPPER_LOW_M = 4.0  # the foot of an upper wall may lie this far under `from` (a pitched chapel roof)


def upper_walls(walls: list[list[float]], lo: float, hi: float, min_len: float) -> list[tuple]:
    """(start, end, outward normal) of the walls from about `lo` up to `hi` or higher (absolute), standing
    on lower roofs; pieces on one line are joined."""
    todo = []
    for x0, z0, t0, x1, z1, t1, b0, b1 in walls:
        a, b = np.array([x0, z0]), np.array([x1, z1])
        length = float(np.hypot(*(b - a)))
        if length < 0.3 or min(t0, t1) < hi - 0.5 or min(b0, b1) < lo - UPPER_LOW_M or max(b0, b1) > hi - 4:
            continue
        u = (b - a) / length
        todo.append((a, b, u))
    out = []
    while todo:
        a, b, u = todo.pop(max(range(len(todo)), key=lambda i: float(np.hypot(*(todo[i][1] - todo[i][0])))))
        n = np.array([u[1], -u[0]])
        s0, s1 = 0.0, float(np.hypot(*(b - a)))
        grew = True
        while grew:
            grew = False
            for i, (p, q, v) in enumerate(todo):
                if v @ u < 0.99 or max(abs((p - a) @ n), abs((q - a) @ n)) > LINE_M:
                    continue
                t0, t1 = float((p - a) @ u), float((q - a) @ u)
                if t0 <= s1 + JOIN_M and t1 >= s0 - JOIN_M:
                    s0, s1 = min(s0, t0), max(s1, t1)
                    todo.pop(i)
                    grew = True
                    break
        if s1 - s0 >= min_len:
            out.append((a + u * s0, a + u * s1, n))
    return out


AUTO_LOW_M = 6.0  # windows are added on upper walls that start this far over the ground ...
AUTO_WALL_M = 4.0  # ... and are at least this high and long


def auto_upper(made: dict, base: float, kind: str, bay: float) -> list[dict]:
    """`upper` for a church whose record gives none: pilasters and one row of windows on every wall that
    stands on a lower roof (a nave over its aisles), a set per wall height. Bare walls looked unfinished."""
    found: dict[int, list[float]] = {}
    walls = sum((a["walls"] for a in made.get("areas", [])), made["walls"])
    for x0, z0, t0, x1, z1, t1, b0, b1 in walls:
        top, low = min(t0, t1) - base, max(b0, b1) - base
        if low > AUTO_LOW_M and top - low >= AUTO_WALL_M and math.hypot(x1 - x0, z1 - z0) >= AUTO_WALL_M:
            found.setdefault(round(top), []).append(low)
    out, last = [], -9
    for top in sorted(found, reverse=True):
        if abs(top - last) <= 1:
            continue
        last = top
        lo = float(np.median(found[top]))
        h = top - lo
        tier = {"from": round(lo, 2), "to": float(top), "kind": kind, "w": round(min(1.9, 0.3 * bay), 2)}
        tier |= {"h": round(min(0.6 * h, 9.0), 2), "sill": round(0.18 * h, 2), "order": "pilaster"}
        out.append({"from": lo, "bay": bay, "tiers": [tier | {"shaft": 0.35, "cornice": 0.4}]})
    return out


def upper_fronts(p: dict, made: dict, base: float, taken: list, plans: list) -> list[dict]:
    """Facade parts (tiers `upper` of the body part) on the upper walls no other front or tower stands on."""
    up = p.get("upper")
    if not up or not up["tiers"]:
        return []
    hi = max(t["to"] for t in up["tiers"])
    out = []
    for a, b, n in upper_walls(made["walls"], base + up["from"], base + hi, up.get("minLen", UPPER_MIN_M)):
        m = (a + b) / 2
        if any(shapely.LineString(t).distance(shapely.Point(m)) < 1.0 for t in taken) or any(
            shapely.dwithin(q, shapely.Point(m), CLEAR_M) for q in plans
        ):
            continue
        length = float(np.hypot(*(b - a)))
        bays = max(1, round(length / up["bay"]))
        tiers = [
            dict(t, bays=bays) if t.get("kind") != "none" or t.get("flyers") else dict(t) for t in up["tiers"]
        ]
        q0, q1 = a + n * PROUD_M, b + n * PROUD_M
        out.append(
            {
                "type": "facade",
                "name": "upper walls",
                **{k: round(float(v), 2) for k, v in zip(("x0", "z0", "x1", "z1"), (*q0, *q1), strict=True)},
                "faces": round(math.degrees(math.atan2(n[0], -n[1])) % 360, 2),
                "base": round(max(up["from"] - UPPER_LOW_M, 0.0), 2),
                "eave": hi,
                "free": True,
                "tiers": tiers,
            }
        )
    return out
