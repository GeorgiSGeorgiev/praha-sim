"""animals.json: where the pigeons, squirrels and coypu of data/curated/animals.A1.yaml have room.

The record says the square, park or bank; here each animal gets places that are truly free, so that none
stands in a house, a tree, a wall or on a carriageway:

- pigeons: spots on open ground;
- squirrels: runs from tree to tree and back, every step of the way clear;
- coypu: ways in the water along the bank, and spots on a low bank beside it.

How many there are is an estimate of the game. Drawn by web render/animals and render/birds.
"""

from __future__ import annotations

import json

import numpy as np
import shapely
import shapely.ops

from ..era.build import load_curated
from ..io import write_json
from ..pack import water
from ..pack.fairs import Ground, load
from ..pack.frame import wgs84_to_scene

VERSION = 1
KINDS = ("pigeon", "squirrel", "coypu")
HOUSE_M, ROAD_M, TRAM_M, TRUNK_M, WATER_M, WALL_M = 1.4, 0.8, 2.2, 0.9, 3.0, 0.5
MONUMENT_M = 5.0
REACH_M = {"pigeon": 14.0, "squirrel": 110.0, "coypu": 70.0}
COUNT = {"pigeon": 26, "squirrel": 7, "coypu": 4}
APART_M = 0.55
RISE_M = 9.0  # pigeons fly at least this much over the highest roof round their square
LOWEST = 0.77  # of a flock's height: where its lowest bird flies (web core/birds.ts pose)
STEP_M = (2.5, 14.0)  # from tree to tree
RUN = 7  # trees of a run
MIN_TREE_M = 6.0
BOAT_M = 0.8
STALL_M = 2.7  # web app.ts keeps birds this far from a stall that stands
BANK_M = 1.8  # a coypu swims this far from the bank
BANK_UP_M = (0.12, 1.2)  # where it gets out, over the water
WAY_M = 26.0


def _cut(tree: shapely.STRtree, disc, by):
    i = tree.query(disc, predicate="dwithin", distance=float(np.max(by)) if np.size(by) else 0.0)
    return shapely.union_all(shapely.buffer(tree.geometries[i], by[i] if np.ndim(by) else by))


def _walls(g: Ground, disc):
    s = g.solids
    if not len(s):
        return shapely.Polygon()
    lines = shapely.linestrings(s[:, :4].reshape(-1, 2, 2))
    near = shapely.dwithin(lines, disc, 2.0)
    return shapely.union_all(shapely.buffer(lines[near], s[near, 4] + WALL_M))


def room(g: Ground, x: float, z: float, reach: float, trunks: float = TRUNK_M):
    """The ground round a point where a small animal is in nobody's way."""
    disc = shapely.Point(x, z).buffer(reach)
    cut = [
        _cut(g.t_house, disc, HOUSE_M),
        _cut(g.t_road, disc, g.road_half + ROAD_M),
        _cut(g.t_tram, disc, TRAM_M),
        _cut(g.t_water, disc, WATER_M),
        _walls(g, disc),
        *(shapely.Point(p).buffer(MONUMENT_M) for p in g.monuments),
    ]
    if trunks:
        cut.append(_cut(g.t_tree, disc, trunks))
    return shapely.difference(disc, shapely.union_all(cut))


def _stalls(ctx):
    """The ground under the stalls of all markets: pigeons sit where none ever stands."""
    p = ctx.paths.build("14_pack") / "out" / "fairs.json"
    if not p.exists():
        return shapely.Polygon()
    rows = [f.get("stalls") or [] for f in json.loads(p.read_bytes())["fairs"]]
    at = [np.array(r, float).reshape(-1, 3)[:, :2] for r in rows if r]
    if not at:
        return shapely.Polygon()
    return shapely.buffer(shapely.multipoints(np.vstack(at)), STALL_M)


def spots(area, n: int, rng: np.random.Generator) -> list[float]:
    """Up to n places in an area, apart from each other, thicker towards its middle: [x, z, …]."""
    if area.is_empty:
        return []
    shapely.prepare(area)
    c = shapely.centroid(area)
    x0, z0, x1, z1 = area.bounds
    p = np.column_stack([rng.normal(c.x, (x1 - x0) / 5, 3000), rng.normal(c.y, (z1 - z0) / 5, 3000)])
    p = p[shapely.contains_xy(area, p[:, 0], p[:, 1])]
    keep = np.empty((0, 2))
    for q in p:
        if len(keep) >= n:
            break
        if not len(keep) or np.hypot(*(keep - q).T).min() > APART_M:
            keep = np.vstack([keep, q])
    return [round(float(v), 2) for v in keep.ravel()]


def over_roofs(g: Ground, x: float, z: float, reach: float) -> float:
    """Height over the ground at which a flock clears every roof round it (m)."""
    i = g.t_house.query(shapely.Point(x, z), predicate="dwithin", distance=reach)
    top = float(np.nanmax(g.top[i])) if len(i) else 0.0
    ground = float(g.level(x, z)[0])
    return round(max(14.0, (top - ground + RISE_M) / LOWEST), 1) if np.isfinite(top) else 14.0


def runs(g: Ground, x: float, z: float, reach: float, n: int, rng: np.random.Generator) -> list[list[float]]:
    """Ways from tree to tree: [x, z, height of the tree, …] per squirrel."""
    i = g.t_tree.query(shapely.Point(x, z), predicate="dwithin", distance=reach)
    i = i[g.tree_h[i] >= MIN_TREE_M]
    if len(i) < 3:
        return []
    at = shapely.get_coordinates(g.trees[i])
    free = room(g, x, z, reach + 5, trunks=0.0)
    shapely.prepare(free)
    ok = shapely.contains_xy(free, at[:, 0], at[:, 1])
    d = np.hypot(*(at[:, None] - at[None]).transpose(2, 0, 1))
    a, b = np.nonzero((d > STEP_M[0]) & (d < STEP_M[1]) & ok[:, None] & ok[None])
    a, b = a[a < b], b[a < b]
    way = shapely.linestrings(np.stack([at[a], at[b]], axis=1)) if len(a) else np.empty(0, dtype=object)
    good = shapely.contains(free, way) if len(a) else np.zeros(0, bool)
    # no other trunk on the way
    for k in np.flatnonzero(good):
        near = np.setdiff1d(g.t_tree.query(way[k], predicate="dwithin", distance=0.8), i[[a[k], b[k]]])
        good[k] = not len(near)
    to: dict[int, list[int]] = {}
    for p, q in zip(a[good], b[good], strict=True):
        to.setdefault(int(p), []).append(int(q))
        to.setdefault(int(q), []).append(int(p))
    out: list[list[float]] = []
    used: set[int] = set()
    starts = sorted(to)
    rng.shuffle(starts)
    for s in starts:
        if len(out) >= n:
            break
        if s in used:
            continue
        run = [s]
        while len(run) < RUN:
            on = [q for q in to[run[-1]] if q not in run and q not in used]
            if not on:
                break
            run.append(int(rng.choice(on)))
        if len(run) < 3:
            continue
        used.update(run)
        out.append([round(float(v), 2) for k in run for v in (*at[k], g.tree_h[i[k]])])
    return out


def moored(ctx) -> object:
    """The water the boats at their berths take (boats.json, pack/boats.py)."""
    p = ctx.paths.build("14_pack") / "out" / "boats.json"
    if not p.exists():
        return shapely.Polygon()
    out = []
    for m in json.loads(p.read_text(encoding="utf-8"))["moored"]:
        u = np.array([np.cos(m["a"]), np.sin(m["a"])]) * m["size"][0] / 2
        at = np.array([m["x"], m["z"]])
        out.append(shapely.LineString([at - u, at + u]).buffer(m["size"][1] / 2 + BOAT_M))
    return shapely.union_all(out)


def swims(
    pieces: list, boats, x: float, z: float, reach: float, n: int
) -> tuple[list[list[float]], list[float]]:
    """Ways along the bank in the water, some metres long each: [x, z, …], and the water's level at each."""
    disc = shapely.Point(x, z).buffer(reach)
    wet = shapely.union_all([p for p, _ in pieces if p.intersects(disc)])
    if wet.is_empty:
        return [], []
    inner = shapely.difference(shapely.buffer(wet, -BANK_M), boats)
    line = shapely.intersection(shapely.boundary(inner), disc.buffer(-1))
    out = []
    parts = [p for p in shapely.get_parts(shapely.line_merge(line)) if p.length > 8]
    for p in sorted(parts, key=lambda q: q.distance(shapely.Point(x, z))):
        for s in np.arange(0, max(p.length - 8, 0.1), WAY_M + 5):
            q = shapely.ops.substring(p, s, min(s + WAY_M, p.length))
            on = [lv for piece, lv in pieces if shapely.dwithin(piece, q, 0.1)]
            if on and max(on) - min(on) < 0.1:  # not over a weir
                way = [round(float(v), 1) for v in shapely.get_coordinates(q.simplify(0.4)).ravel()]
                out.append((way, round(on[0], 2)))
    out.sort(key=lambda r: np.hypot(r[0][0] - x, r[0][1] - z))
    return [w for w, _ in out[:n]], [lv for _, lv in out[:n]]


def banks(
    g: Ground, x: float, z: float, reach: float, n: int, rng: np.random.Generator, level: float, pieces: list
) -> list[float]:
    """Spots on low land within a few steps of the water."""
    disc = shapely.Point(x, z).buffer(reach)
    wet = shapely.union_all([p for p, _ in pieces if p.intersects(disc)])
    if wet.is_empty:
        return []
    strip = shapely.intersection(room(g, x, z, reach), shapely.buffer(wet, WATER_M + 3.0))
    p = np.reshape(spots(strip, 40 * n, rng), (-1, 2))
    up = g.level(p[:, 0], p[:, 1]) - level
    return [float(v) for v in p[(up > BANK_UP_M[0]) & (up < BANK_UP_M[1])][:n].ravel()]


def build(ctx, g: Ground) -> tuple[dict, dict]:
    pieces = [q for v in water.drawn(ctx, g.dem).values() for q in v]
    boats = moored(ctx)
    stalls = _stalls(ctx)
    places, count, bare = [], dict.fromkeys(KINDS, 0), []
    for k, rec in enumerate(load_curated("animals")):
        kind = rec.get("animal")
        if kind not in KINDS:
            raise ValueError(f"{rec.get('id')}: animal {kind!r} is not one of {KINDS}")
        for j, p in enumerate(rec["places"]):
            rng = np.random.default_rng(1000 * k + j)
            x, z = (float(v) for v in wgs84_to_scene(p["lon"], p["lat"]))
            reach, n = float(p.get("reach_m", REACH_M[kind])), int(p.get("count", COUNT[kind]))
            name = f"{kind}-{j}"
            o = {"id": name, "animal": kind, "x": round(x, 1), "z": round(z, 1), "r": reach}
            if kind == "pigeon":
                area = room(g, x, z, reach)
                bare_of = shapely.difference(area, stalls)
                o["spots"] = spots(bare_of if bare_of.area > n * 3 else area, n, rng)
                o["high"] = over_roofs(g, x, z, 2 * reach + 20)
                got = len(o["spots"]) // 2
            elif kind == "squirrel":
                o["runs"] = runs(g, x, z, reach, n, rng)
                got = len(o["runs"])
            else:
                o["swims"], o["levels"] = swims(pieces, boats, x, z, reach, n)
                o["spots"] = banks(g, x, z, reach, n, rng, o["levels"][0], pieces) if o["swims"] else []
                got = len(o["swims"])
            count[kind] += got
            if got:
                places.append(o)
            if got < n / 2:
                bare.append(f"{name} ({p['name']}): {got}")
    return {"version": VERSION, "places": places}, {**count, "places": len(places), "little_room": bare}


def report(ctx, out=None) -> int:
    """`pp.py animals`: the places alone."""
    doc, counts = build(ctx, load(ctx))
    for k, v in counts.items():
        print(f"{k}: {v}")
    if out:
        print(f"{write_json(doc, out)} -> {out}")
    return 0
