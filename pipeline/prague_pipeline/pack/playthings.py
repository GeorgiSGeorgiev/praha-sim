"""What else stands in the parks (user 2026-12-29): drinking fountains, boards, playgrounds and wooden piers
on the ponds, all of the city, where OpenStreetMap has them. What a playground holds is drawn where it is
mapped piece by piece; else it is our own, by the size of the ground (`own` = 1, an estimate). Rows: x, z, y, a,
kind, long, own; `long` stretches a thing across its heading (the width of a pier)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from .. import osm
from ..boundaries import area_bbox, area_polygon
from .frame import to_scene

FOUNTAIN, SLIDE, SWING, CLIMB, SAND, ROCKER, BOARD, PIER = range(8)
ROOM_M = {FOUNTAIN: 0.35, SLIDE: 1.9, SWING: 2.0, CLIMB: 1.7, SAND: 1.6, ROCKER: 0.6, BOARD: 0.55}
MAPPED = {
    "slide": SLIDE, "structure": SLIDE, "playhouse": SLIDE, "swing": SWING, "basketswing": SWING,
    "climbingframe": CLIMB, "climbing_frame": CLIMB, "climbingwall": CLIMB, "climbing": CLIMB,
    "sandpit": SAND, "springy": ROCKER, "seesaw": ROCKER, "balancebeam": ROCKER,
}  # fmt: skip
OURS = (SLIDE, SWING, SAND, ROCKER, CLIMB, ROCKER)
"""What a ground without mapped things gets, in this order."""
M2_PER_THING = 70.0
MOST = 9
POINT_R_M = 7.0  # a playground mapped as a point
PIER_W_M = 2.0
PIER_OVER_M = 0.08  # its deck over the higher end of its ground
PIER_LONGEST_M = 60.0
LAKE_M2 = 2e4  # landing stages on larger water are the boats' (pack/boats.py)


def _read(ctx, layer: str, where: str):
    df = osm.read(osm.fetch(ctx), layer, area_bbox(ctx, 20.0), where, conf=osm.STREETCONF)
    df = df[~df.get("layer", pd.Series("0", df.index)).fillna("0").astype(str).str.startswith("-")]
    df = df[(df.get("indoor", pd.Series("", df.index)) != "yes").to_numpy()]
    g = to_scene(df.geometry.to_numpy())
    inside = shapely.contains(area_polygon(ctx), shapely.centroid(df.geometry.to_numpy()))
    return g[inside], df[inside]


def load(ctx) -> dict:
    """Points of fountains and boards, grounds, mapped things (point, kind) and the lines of piers."""
    at = {}
    for key, where in (("fountains", "amenity = 'drinking_water'"), ("boards", "tourism = 'information'")):
        g, df = _read(ctx, "points", where)
        if key == "boards":
            g = g[df["information"].isin(["board", "map"]).to_numpy()]
        at[key] = shapely.get_coordinates(g)
    pts, _ = _read(ctx, "points", "leisure = 'playground'")
    areas, _ = _read(ctx, "multipolygons", "leisure = 'playground'")
    pts = [p for p in pts if not shapely.dwithin(areas, p, 1.0).any()]
    things, df = _read(ctx, "points", "playground IS NOT NULL")
    kinds = df["playground"].map(MAPPED)
    ok = kinds.notna().to_numpy()
    piers, df = _read(ctx, "lines", "man_made = 'pier'")
    mine = df["highway"].isna().to_numpy()  # (those one walks on are ways of the network)
    width = pd.to_numeric(df["width"], errors="coerce").fillna(PIER_W_M).to_numpy()
    return at | {
        "grounds": [*areas, *(shapely.buffer(p, POINT_R_M) for p in pts)],
        "things": list(zip(shapely.get_coordinates(things)[ok], kinds[ok].astype(int), strict=True)),
        "piers": list(zip(piers[mine], width[mine], strict=True)),
    }


def pier(line, width: float, ground) -> list[list]:
    """Sections of one metre, level, a hand over the ground at the end of it that is on land."""
    if line.is_ring:  # mapped by its outline
        box = shapely.get_coordinates(shapely.oriented_envelope(shapely.Polygon(line)))[:4]
        if len(box) < 4:
            return []
        sides = np.hypot(*(np.roll(box, -1, 0) - box).T)
        k = int(np.argmin(sides[:2]))
        width = float(sides[k])
        line = shapely.LineString([(box[k] + box[k + 1]) / 2, (box[(k + 2) % 4] + box[(k + 3) % 4]) / 2])
    if not 1.5 <= line.length <= PIER_LONGEST_M:
        return []
    ends = shapely.get_coordinates(line)[[0, -1]]
    h = np.asarray(ground(ends[:, 0], ends[:, 1]), dtype=float)
    if not np.isfinite(h).any():
        return []
    y = float(np.nanmax(h)) + PIER_OVER_M
    n = max(1, round(line.length))
    out = []
    for k in range(n):
        a, b = shapely.get_coordinates(
            shapely.line_interpolate_point(line, [k / n, (k + 1) / n], normalized=True)
        )
        mid, d = (a + b) / 2, b - a
        out.append([*mid, y, float(np.arctan2(d[1], d[0])), PIER, float(np.clip(width, 0.8, 8)), 0])
    return out


def places(yard, got: dict, ways, water, noise) -> tuple[list[list], dict]:
    """`yard`: what stands (furniture.py Yard); `ways`: Lines people walk on; `water`: the bodies of water."""
    rows: list[list] = []
    counts = {"no_room": 0}

    def put(p, kind: int, a: float, own: int, reach: float) -> bool:
        at = yard.post(np.asarray(p, dtype=float), ROOM_M[kind], reach)
        if at is None:
            return False
        rows.append([*at[0], at[1], a, kind, 1.0, own])
        return True

    for key, kind in (("fountains", FOUNTAIN), ("boards", BOARD)):
        for p in got[key]:
            way = ways.to(p, 12.0)
            d = way[0] - p if way else np.array([1.0, 0.0])
            counts["no_room"] += not put(p, kind, float(np.arctan2(d[1], d[0])), 0, 2.5)
    for p, kind in got["things"]:
        counts["no_room"] += not put(p, kind, noise(*p) * 2 * np.pi, 0, 1.5)
    mapped = shapely.points([p for p, _ in got["things"]]) if got["things"] else np.empty(0, dtype=object)
    empty = 0
    for ground in got["grounds"]:
        if shapely.contains(ground, mapped).any():
            continue
        inner = ground.buffer(-1.5)
        if inner.is_empty:
            continue
        c = ground.centroid
        rng = np.random.default_rng(int(abs(c.x * 7919 + c.y * 104729)))
        x0, z0, x1, z1 = inner.bounds
        want = int(np.clip(round(ground.area / M2_PER_THING), 3, MOST))
        n = 0
        for q in rng.uniform((x0, z0), (x1, z1), (want * 14, 2)):
            if n == want:
                break
            if inner.contains(shapely.Point(q)):
                n += put(q, OURS[n % len(OURS)], float(rng.uniform(0, 2 * np.pi)), 1, 0.0)
        empty += n == 0
    counts["grounds"], counts["grounds_empty"] = len(got["grounds"]), empty
    lakes = [w for w in water if w.area > LAKE_M2]
    ponds = [w for w in water if w.area <= LAKE_M2]
    n = 0
    for line, width in got["piers"]:
        if any(line.dwithin(w, 1.0) for w in lakes) or not any(line.intersects(w) for w in ponds):
            continue
        sections = pier(line, width, yard.ground)
        rows += sections
        n += bool(sections)
    counts["piers"] = n
    names = ("fountains", "slides", "swings", "climbing", "sandpits", "rockers", "boards", "pier_m")
    kinds = np.bincount([int(r[4]) for r in rows], minlength=len(names))
    return rows, counts | dict(zip(names, kinds.tolist(), strict=True))
