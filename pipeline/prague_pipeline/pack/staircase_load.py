"""The inputs of pack/staircases.py from the built layers and OpenStreetMap; `pp.py staircases` alone."""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import shapely

from .. import osm
from ..boundaries import area_bbox
from ..context import Context
from ..io import read_layer
from . import lines as ln
from . import path_slabs
from . import staircases as st
from .bridge_heights import DECK_LIFT_M
from .bridge_sides import FLAG_NO_PARAPET_LEFT, FLAG_NO_PARAPET_RIGHT
from .frame import to_scene
from .path_level import Slab

STEPS = ln.ROAD_CLASS["steps"]
HOUSE_M = 0.12  # a stair ends this far from a house
LOOK_M = 5.0  # houses and walls this near bound a stair
WALLED = 0.6  # ... if they stand along this share of it
TOUCH_M = 0.6
SLACK_M = 0.02  # the body under the steps lies this far under their feet
FLAGS = ln.FLAG_BRIDGE | ln.FLAG_HEIGHTS | FLAG_NO_PARAPET_LEFT | FLAG_NO_PARAPET_RIGHT
# the ground covers no more of a stair than this: in the middle, at a side; as narrow as an own width gets
UNDER_M, UNDER_SIDE_M, NARROW_M = 0.45, 0.6, 1.2
AROUND_M = 0.5  # nothing is set up this near a stair
INSIDE = 0.5  # more of it inside a house than this: indoors
SIDE_DROP_M = 0.5  # nobody walks over the side of a stair this high over the ground
STEEP_WAY, STEEP_LEAST_M = 0.35, 3.0


def _room(houses: np.ndarray, walls: list):
    """The free width along a line, and whether it lies between houses or walls."""
    things = np.concatenate([shapely.boundary(houses), np.asarray(walls, dtype=object)])
    tree = shapely.STRtree(things)

    def room(line) -> tuple[float, bool]:
        s = np.linspace(0.1, 0.9, 7) * line.length
        a = shapely.get_coordinates(shapely.line_interpolate_point(line, s))
        b = shapely.get_coordinates(shapely.line_interpolate_point(line, np.minimum(s + 0.3, line.length)))
        u = (b - a) / np.maximum(np.hypot(*(b - a).T), 1e-9)[:, None]
        n = np.column_stack([-u[:, 1], u[:, 0]]) * LOOK_M
        d = np.full((2, len(s)), LOOK_M)
        for k, sign in enumerate((1, -1)):
            ray = shapely.linestrings(np.stack([a, a + sign * n], axis=1))
            i, j = tree.query(ray, predicate="intersects")
            hit = shapely.distance(shapely.points(a[i]), shapely.intersection(ray[i], things[j]))
            np.minimum.at(d[k], i, hit)
        shut = float((d < LOOK_M).all(axis=0).mean()) >= WALLED
        # (one narrow spot, a post or a corner, does not squeeze all of it)
        return float(2 * np.percentile(d.min(axis=0), 25) - 2 * HOUSE_M), shut

    return room


def _rows(ctx: Context) -> tuple[list[dict], Counter]:
    """The mapped staircases with their tags, and how many there are of each kind that is not built."""
    ways = read_layer(
        ctx.paths.build("06_roads") / "roads.gpkg",
        "ways",
        columns=["osm_id", "highway", "tunnel", "bridge", "surface", "area"],
    )
    ways = ways[(ways["highway"] == "steps").to_numpy()]
    bbox = area_bbox(ctx, 100.0)
    tags = osm.read(osm.fetch(ctx), "lines", bbox, "highway = 'steps'", conf=osm.STREETCONF)
    tags = tags.drop(columns="geometry").drop_duplicates("osm_id").set_index("osm_id").to_dict("index")
    count: Counter = Counter(mapped=len(ways))
    out = []
    for g, r in zip(to_scene(ways.geometry.to_numpy()), ways.to_dict("records"), strict=True):
        t = tags.get(str(r["osm_id"]), {})
        off = (
            "tunnel" if r["tunnel"] else "bridge" if r["bridge"] else "indoor" if t.get("indoor") == "yes"
            else "escalator" if str(t.get("conveying")) not in ("None", "nan", "no") else None
        )  # fmt: skip
        if off or r["area"] or g.geom_type != "LineString":
            count[off or "area"] += 1
            continue
        out.append({**t, "id": str(r["osm_id"]), "line": g})
    return out, count


@dataclass
class Built:
    """What the pack does with the staircases."""

    stairs: list
    walk: list[Slab]
    sides: list[tuple]
    room: np.ndarray  # the ground they take, with a pace round it
    widths: dict[str, float]


def into_tiles(
    ctx: Context, per_tile: dict, lines, houses: np.ndarray, walls: list, ground, deck_at
) -> tuple:
    """(Built, counts): the staircases take the place of their flat strips in the finest tiles."""
    over = (lines["bridge"].to_numpy(dtype=bool)) & (lines["kind"].to_numpy() == ln.KIND_ROAD)
    stairs, count = build(ctx, houses, walls, ground, deck_at, lines["geometry"].to_numpy()[over])
    count["ribbons_replaced"] = clear_ribbons(per_tile, stairs)
    rows = np.flatnonzero(lines["cls"].to_numpy() == STEPS)
    draw, walk = bodies(stairs, int(rows[0]) if len(rows) else 0)
    path_slabs.add_to_tiles(per_tile, draw, lines)
    steep = steep_ways(ctx, ground)
    count["steep_ways_n"], count["steep_ways"] = len(steep), steep[:40]
    room = np.array([shapely.LineString(q.xz).buffer(q.width / 2 + AROUND_M) for q in stairs], dtype=object)
    return Built(stairs, walk, sides(stairs, ground), room, {q.id: q.width for q in stairs}), count


def build(ctx: Context, houses: np.ndarray, walls: list, ground, deck_at=None, decks=()) -> tuple[list, dict]:
    """The staircases and counts. `ground(x, z)`: the drawn ground; `deck_at(x, z)`: the top of the nearest
    bridge deck; `decks`: the lines of the bridges people walk or drive on."""
    rows, count = _rows(ctx)
    room = _room(houses, walls)
    tree = shapely.STRtree(houses)
    dtree = shapely.STRtree(np.asarray(decks, dtype=object)) if len(decks) else None
    out, left = [], []
    for r in rows:
        g = r["line"]
        k = tree.query(g, predicate="intersects")
        if (
            len(k)
            and shapely.length(shapely.intersection(g, shapely.union_all(houses[k]))) > INSIDE * g.length
        ):
            count["in_a_house"] += 1
            continue
        xz = shapely.get_coordinates(g)
        ends: list = [None, None]
        for e in (0, -1):
            q = shapely.Point(xz[e])
            if dtree is not None and len(dtree.query(q, predicate="dwithin", distance=TOUCH_M)):
                y = float(deck_at(*xz[e])) - DECK_LIFT_M
                ends[e] = y if np.isfinite(y) else None
        got = _on_top(r, st.build(r, xz, tuple(ends), ground, room), tuple(ends), ground, room)
        if isinstance(got, str):
            count[got] += 1
            left.append([got, *np.round(xz.mean(axis=0)).astype(int).tolist(), round(g.length)])
        else:
            out.append(got)
    count["built"] = len(out)
    deep = np.array([st.buried(q, ground) for q in out]).reshape(-1, 2)
    count["side_under_ground"] = int((deep[:, 1] > UNDER_SIDE_M).sum())
    flags = np.array([q.flags for q in out], dtype=int)
    doc = dict(count) | {
        "deepest_under_ground_m": round(float(deep[:, 0].max(initial=0.0)), 2),
        "steps": int(sum(len(q.risers) for q in out)),
        "km": round(sum(q.length for q in out) / 1000, 1),
        "width_mapped": int((flags & st.WIDTH_OWN == 0).sum()),
        "count_mapped": int((flags & st.RISERS_OWN == 0).sum()),
        "with_rail": int((flags & 7 > 0).sum()),
        "rail_own": int((flags & st.RAIL_OWN > 0).sum()),
        "rise_cm_p5_p50_p95": np.round(np.percentile([q.rise * 100 for q in out], [5, 50, 95]), 1).tolist()
        if out
        else [],
        "named": sorted({f"{q.name} ({len(q.risers)})" for q in out if q.name and "schod" in q.name.lower()}),
        "left_x_z_m": sorted(left, key=lambda q: -q[3])[:60],
    }
    return out, doc


def _on_top(row: dict, q, ends: tuple, ground, room):
    """The staircase narrowed where a slope covers its side (if the map tells no width); the reason why there
    is none where the ground goes over it: the map draws it through a hill our terrain does not know open."""
    if isinstance(q, str):
        return q
    middle, side = st.buried(q, ground)
    while side > UNDER_SIDE_M and q.flags & st.WIDTH_OWN and q.width > NARROW_M:
        less = st.build(
            {**row, "width": max(0.8 * q.width, NARROW_M)},
            shapely.get_coordinates(row["line"]),
            ends,
            ground,
            room,
        )
        if isinstance(less, str):
            break
        less.flags |= st.WIDTH_OWN
        q = less
        middle, side = st.buried(q, ground)
    return "under_ground" if middle > UNDER_M else q


def bodies(stairs: list, row: int) -> tuple[list[Slab], list[Slab]]:
    """(the body under each staircase, to draw; the way of the people on it)."""
    draw, walk = [], []
    for q in stairs:
        for out, (s, h), down in ((draw, q.ramp(), SLACK_M), (walk, q.walk(), 0.0)):
            # (the way's own corners too)
            cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(q.xz, axis=0).T))]
            at = np.union1d(s, cum[1:-1])
            at = at[np.r_[True, np.diff(at) > 0.02]]
            out.append(Slab(row, at, q.at(at), np.interp(at, s, h) - down, q.width / 2))
    return draw, walk


def clear_ribbons(per_tile: dict, stairs: list) -> int:
    """The flat strips of the ways that have steps now leave their tiles."""
    if not stairs:
        return 0
    room = np.array([shapely.LineString(q.xz).buffer(0.3) for q in stairs], dtype=object)
    tree = shapely.STRtree(room)
    n = 0
    for key, lines in per_tile.items():
        keep = []
        for q in lines:
            if q.kind == ln.KIND_ROAD and q.cls == STEPS and not q.flags & ln.FLAG_BRIDGE and len(q.xz) > 1:
                if len(tree.query(shapely.LineString(q.xz), predicate="within")):
                    n += 1
                    continue
            keep.append(q)
        per_tile[key] = keep
    return n


def sides(stairs: list, ground) -> list[tuple]:
    """Lines nobody walks over: the sides of a staircase high over the ground (pack/solids.py)."""
    out = []
    for q in stairs:
        s = np.arange(0.0, q.length + 0.4, 0.8).clip(max=q.length)
        p = q.at(s)
        d = np.gradient(p, axis=0)
        d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
        n = np.column_stack([-d[:, 1], d[:, 0]])
        y = q.tread(s)
        for sign in (1, -1):
            edge = p + sign * n * (q.width / 2 + 0.1)
            beyond = p + sign * n * (q.width / 2 + 0.6)
            high = np.nan_to_num(y - ground(*beyond.T), nan=0.0) > SIDE_DROP_M
            at = np.flatnonzero(np.diff(np.r_[False, high, False].astype(int)))
            for a, b in zip(at[::2], at[1::2], strict=True):
                if b - a > 1:
                    out.append((edge[a:b], 0.1, True))
    return out


def steep_ways(ctx: Context, ground) -> list[list]:
    """Footways (not paths in the woods) steeper than any pavement: [x, z, m, grade], where a staircase may be
    missing in the map."""
    ways = read_layer(
        ctx.paths.build("06_roads") / "roads.gpkg", "ways", columns=["highway", "tunnel", "bridge", "surface"]
    )
    ways = ways[ways["highway"].isin(["footway", "pedestrian"]) & ~(ways["tunnel"] | ways["bridge"])]
    out = []
    for g in to_scene(ways.geometry.to_numpy()):
        if g.geom_type != "LineString" or g.length < STEEP_LEAST_M:
            continue
        s = np.linspace(0, g.length, int(g.length) + 1)
        p = shapely.get_coordinates(shapely.line_interpolate_point(g, s))
        h = ground(*p.T)
        k = int(STEEP_LEAST_M)
        if len(h) <= k or not np.isfinite(h).all():
            continue
        grade = np.abs(h[k:] - h[:-k]) / (s[k] - s[0])
        i = int(np.argmax(grade))
        if grade[i] > STEEP_WAY:
            out.append(
                [
                    *np.round(p[i + 1], 1).tolist(),
                    int((grade > STEEP_WAY).sum()) + k,
                    round(float(grade[i]), 2),
                ]
            )
    return sorted(out, key=lambda r: -r[2] * r[3])


def report(ctx: Context, dest: Path | None = None) -> int:
    """`pp.py staircases`: on the bare terrain, without the decks (the pack has both)."""
    from ..terrain import load_dem
    from . import solids
    from .terrain_tiles import sample_dem

    houses = to_scene(
        read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings").geometry.to_numpy()
    )
    old = ctx.paths.build("14_pack") / "out" / "solids.json"
    walls = []
    if old.exists():
        seg = solids.segments(json.loads(old.read_text(encoding="utf-8")))
        seg = seg[(seg[:, 6] == 1) & (seg[:, 4] >= solids.STEP_HALF_M)]
        walls = list(shapely.linestrings(seg[:, :4].reshape(-1, 2, 2)))
    dem = load_dem(ctx, "dem2")

    def ground(x, z):
        return sample_dem(dem, x, z)

    stairs, count = build(ctx, houses, walls, ground)
    for k, v in count.items():
        print(f"{k}: {v}")
    steep = steep_ways(ctx, ground)
    print(f"steep footways without steps: {len(steep)}; {steep[:40]}")
    if dest:
        dest.write_bytes(st.encode(stairs))
        print(f"{dest.stat().st_size / 1e3:.0f} kB -> {dest}")
    return 0
