"""The zoo's enclosures (data/curated/zoo_enclosures.yaml) as closed areas with a barrier on every side.

An outline comes from the closed areas between the fences, walls and houses OSM has mapped (faces.py), from an
OSM object, or from a ring traced on the orthophoto. Each stretch of the outline is then one of:

- house: it runs along a house, whose wall is the barrier (the keepers' doors are here);
- moat:  water lies on its outer side (islands);
- front: a visitor path runs near it;
- back:  everything else.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import shapely
import shapely.ops
from shapely.geometry import LineString, Point, Polygon, box

from ..era.build import load_curated
from .faces import faces
from .osm_zoo import Thing

FRONT_M = 7.0  # a path this near makes a visitors' side
FAR_FRONT_M = (9.0, 12.0, 16.0)
HOUSE_M = 1.2  # an outline this close to a house wall runs along it
WATER_M = 1.6  # on an island the water begins this close outside
STEP_M = 1.5  # the outline is judged in pieces of this length
MIN_RUN_M = 3.0  # no side changes its kind for less than this
NEAR_M = 9.0  # `near`: the yard may lie this far from the mapped name
TRUNK_M = 0.6
PATHS = {"footway", "path", "pedestrian", "steps", "track", "service"}


@dataclass
class Enclosure:
    rec: dict
    ring: Polygon
    land: object  # where the animals walk
    water: object
    sides: list[tuple[str, np.ndarray]] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)

    @property
    def id(self) -> str:
        return self.rec["id"]


def visitor_paths(things: dict[str, Thing]) -> list[Thing]:
    """The ways visitors walk on (service roads and closed ways are for the keepers)."""
    out = []
    for t in things.values():
        if t.tags.get("highway") not in PATHS or "Line" not in t.geom.geom_type:
            continue
        if t.tags.get("access") in ("private", "no") or t.tags.get("highway") in ("track",):
            continue
        out.append(t)
    return out


def houses(things: dict[str, Thing]) -> dict[str, object]:
    return {
        t.id: t.geom
        for t in things.values()
        if t.tags.get("building", "roof") != "roof" and "Polygon" in t.geom.geom_type and t.geom.area > 4
    }


def waters(things: dict[str, Thing]) -> list[object]:
    return [t.geom for t in things.values() if t.tags.get("natural") == "water" and t.geom.area > 6]


class Outlines:
    """Turns the `outline` of a record into a polygon."""

    def __init__(self, things: dict[str, Thing]):
        self.things = things
        self.faces = faces(things)
        self.tree = shapely.STRtree(self.faces)

    def face(self, x: float, z: float, near: float = 0.0):
        p = Point(x, z)
        hit = [self.faces[i] for i in self.tree.query(p, "within")]
        if hit:
            return min(hit, key=lambda f: f.area)
        if near:
            i = [k for k in self.tree.query(p, "dwithin", near) if self.faces[k].area < 700]
            if i:
                return self.faces[min(i, key=lambda k: self.faces[k].distance(p))]
        return None

    def get(self, o: dict):
        if "ring" in o:
            return Polygon(o["ring"])
        if "osm" in o:
            t = self.things.get(o["osm"])
            return None if t is None or not t.geom.area else shapely.get_parts(t.geom)[0]
        if "hole_of" in o:
            t = self.things.get(o["hole_of"])
            if t is None:
                return None
            holes = [Polygon(r) for p in shapely.get_parts(t.geom) for r in p.interiors]
            return max(holes, key=lambda h: h.area, default=None)
        if "around" in o:
            c = self.things[o["around"]].geom.centroid
            return box(c.x - o["half"][0], c.y - o["half"][1], c.x + o["half"][0], c.y + o["half"][1])
        if "near" in o:
            return self.face(*o["near"], near=NEAR_M)
        f = self.face(*o["face"], near=1.0)
        if f is None or "cut" not in o:
            return f
        at = Point(o["face"])
        for line in o["cut"]:
            parts = shapely.get_parts(shapely.ops.split(f, LineString(line)))
            f = min(parts, key=lambda p: p.distance(at))
        return f


def _merge_short(kinds: list[str], lengths: np.ndarray) -> list[str]:
    """Short runs take the kind of the longer neighbour, so that no fence is a patchwork."""
    kinds = list(kinds)
    n = len(kinds)
    for _ in range(12):
        starts = [i for i in range(n) if kinds[i] != kinds[i - 1]]
        if len(starts) < 2:
            break
        runs = []
        for a, b in zip(starts, [*starts[1:], starts[0] + n], strict=True):
            runs.append((float(sum(lengths[k % n] for k in range(a, b))), a, b))
        short = min(runs)
        if short[0] >= MIN_RUN_M:
            break
        k = runs.index(short)
        before, after = runs[k - 1], runs[(k + 1) % len(runs)]
        take = kinds[(before if before[0] >= after[0] else after)[1] % n]
        for i in range(short[1], short[2]):
            kinds[i % n] = take
    return kinds


def sides(
    ring: Polygon, paths, house, water, island: bool, walk: bool, view: float = FRONT_M
) -> list[tuple[str, np.ndarray]]:
    """The outline cut into stretches (kind, points); the last point of one is the first of the next."""
    line = shapely.segmentize(ring.exterior, STEP_M)
    c = np.asarray(line.coords)
    a, b = c[:-1], c[1:]
    mid = shapely.points((a + b) / 2)
    d = b - a
    length = np.hypot(d[:, 0], d[:, 1])
    normal = np.column_stack([d[:, 1], -d[:, 0]]) / np.maximum(length, 1e-9)[:, None]
    if not ring.contains(Point((a[0] + b[0]) / 2 - normal[0] * 0.05)):
        normal = -normal
    outside = shapely.points((a + b) / 2 + normal * WATER_M)
    kind = np.where(shapely.distance(mid, paths) < view, "front", "back").astype(object)
    # a path behind a house or another yard is no view: the way there must not cross the enclosure itself
    if not walk:
        for i in np.flatnonzero(kind == "front"):
            way = shapely.shortest_line(outside[i], paths)
            if way.length > 0 and way.intersection(ring).length > 0.5:
                kind[i] = "back"
    if island:
        kind[shapely.intersects(outside, water)] = "moat"
    kind[shapely.distance(mid, house) < HOUSE_M] = "house"
    kind = _merge_short(list(kind), length)
    n = len(kind)
    starts = [i for i in range(n) if kind[i] != kind[i - 1]]
    if not starts:
        return [(kind[0], np.vstack([a, a[:1]]))]
    out = []
    for s, e in zip(starts, [*starts[1:], starts[0] + n], strict=True):
        idx = [k % n for k in range(s, e)]
        out.append((kind[s], np.vstack([a[idx], b[idx[-1]][None]])))
    return out


def resolve(things: dict[str, Thing], zoo_outline, drawn=None) -> list[Enclosure]:
    """`drawn`: the houses the game really draws, when they are to be the walls (else those of OSM)."""
    records = load_curated("zoo_enclosures")
    get = Outlines(things)
    by_name = {r["id"]: r for r in records}
    paths = shapely.union_all([t.geom for t in visitor_paths(things)])
    by_id = houses(things)
    wet = shapely.union_all(waters(things))
    out = []
    for r in records:
        poly = get.get(r["outline"])
        for other in r["outline"].get("minus", []):  # a yard of its own inside the same fences
            rest = shapely.get_parts(poly.difference(get.get(by_name[other]["outline"]).buffer(0.05)))
            poly = max(rest, key=lambda p: p.area)
        if poly is None or poly.geom_type != "Polygon" or not poly.is_valid or poly.area < 6:
            out.append(Enclosure(r, Polygon(), Polygon(), Polygon(), problems=["no outline"]))
            continue
        poly = shapely.orient_polygons(Polygon(poly.exterior).simplify(0.12), exterior_cw=False)
        own = {r["outline"].get("osm")} if r["has"].get("hidehouse") else set()
        near = poly.buffer(3)
        if drawn is None:
            h = shapely.union_all([g for i, g in by_id.items() if i not in own and g.intersects(near)])
        else:
            h = drawn.intersection(near)
        island = any(b["type"] == "water" for b in r["front"]) and r["front"][0]["type"] == "water"
        w = poly.intersection(wet)
        land = poly.buffer(-0.5).difference(h.buffer(0.4)).difference(w.buffer(0.25))
        parts = [p for p in shapely.get_parts(land) if p.geom_type == "Polygon" and p.area > 3]
        e = Enclosure(r, poly, shapely.union_all(parts), w)
        # the side of the visitors; where the path keeps off, the one that is nearest to it
        for view in (r["has"].get("view", FRONT_M), *FAR_FRONT_M):
            e.sides = sides(poly, paths, h, wet, island, bool(r["has"].get("walk")), view)
            if any(k in ("front", "moat") for k, _ in e.sides):
                break
        if not parts:
            e.problems.append("no room for its animals")
        if not zoo_outline.buffer(4).contains(poly):
            e.problems.append("reaches out of the zoo")
        through = paths.intersection(poly.buffer(-1.0)).length
        if through > 1.0 and not r["has"].get("walk"):
            e.problems.append(f"a visitor path runs {through:.0f} m through it")
        out.append(e)
    tree = shapely.STRtree([e.ring for e in out])
    for i, e in enumerate(out):
        for k in tree.query(e.ring, "intersects") if e.ring.area else []:
            over = e.ring.intersection(out[k].ring).area if k != i else 0.0
            if over > max(3.0, 0.03 * e.ring.area):
                e.problems.append(f"covers {over:.0f} m2 of {out[k].id}")
    return out
