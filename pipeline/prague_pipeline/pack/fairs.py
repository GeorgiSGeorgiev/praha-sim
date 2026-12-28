"""fairs.json: Christmas and Easter markets, farmers' markets and festivals, laid out on their real squares.

The records of data/curated/seasonal.*.yaml say what is held where, when and with how many stalls (`fairs`).
No free source has the place of each stall, so the plan is worked out: rows of stalls back to back, along the
square's own direction, on the ground that is truly free there. Free means clear of houses and their doors,
carriageways, tram tracks, walkways, trees, water, monuments and slopes, and on the level of the fair's
centre (a quay, not the street over it). Festive street lights (`garlands`) hang from house to house along
the listed streets. Format: docs/schemas.md ("fairs.json"). `pp.py fairs` builds the file on its own.
"""

from __future__ import annotations

import json

import numpy as np
import shapely

from ..era.build import load_curated
from ..io import read_layer
from ..terrain import Grid, load_dem
from . import fair_walk, furniture, solids
from .frame import krovak_to_scene, wgs84_to_scene
from .terrain_tiles import sample_dem

VERSION = 1
KINDS = ("xmas", "easter", "market", "beer", "wine", "food", "garden", "circus", "carp", "party")
PAVED = ("xmas", "easter", "market", "carp")  # held on paving, the others on lawns too
REACH_M = 260.0
DOOR_M = 4.0  # stalls keep this far off a house
ROAD_M, TRAM_M, TREE_M, WATER_M, MONUMENT_M = 0.8, 2.4, 1.5, 2.2, 7.0
PATH_HALF_M = 1.9
SOLID_M = 0.5  # off a wall, a plinth, a bench and the feet of who sits there
STALL_W, STALL_D, COUNTER_M = 2.8, 2.2, 1.9  # frontage, depth, the customers before it
PITCH_M, AISLE_M, BLOCK = 3.3, 6.0, 6  # stall to stall, between the rows, stalls between two gaps
LEVEL_M, SLOPE_M = 3.0, 0.45  # off the centre's level; across one stall
TABLE_M = 2.6
SCATTER_M = 110.0
STAND_M, STAND_MAX = 1.5, 700  # people at a party: apart, at most drawn
GARLAND_EVERY_M = {"bulbs": 11.0, "canopy": 8.0, "motif": 26.0}
GARLAND_FORMS = ("bulbs", "canopy", "motif")
GARLAND_H_M = 7.6  # over the wires of the trams
SPAN_M = (6.0, 36.0)


def _scene(geoms) -> np.ndarray:
    return shapely.transform(
        np.asarray(geoms, dtype=object), lambda c: np.column_stack(krovak_to_scene(c[:, 0], c[:, 1]))
    )


class Ground:
    """What stands in the way, scene metres."""

    def __init__(
        self, houses, tall, roads, road_half, trams, paths, path_half, trees, tree_h, water, green, dem
    ):
        self.houses, self.tall = houses, tall
        self.t_house = shapely.STRtree(houses)
        self.roads, self.road_half, self.t_road = roads, road_half, shapely.STRtree(roads)
        self.t_tram, self.t_path = shapely.STRtree(trams), shapely.STRtree(paths)
        self.path_half = path_half
        self.trees, self.tree_h, self.t_tree = trees, tree_h, shapely.STRtree(trees)
        self.t_water = shapely.STRtree(water)
        self.t_green = shapely.STRtree(green)
        self.monuments = _monuments()
        self.blocks = monument_blocks()
        self.berths: list = []  # hulls of the moored boats (boats.berths), once they are known
        self.dem: Grid = dem
        self.names: list[str] = []
        self.road_names: list[str] = [""] * len(roads)
        self.deck: np.ndarray = np.empty(0, dtype=bool)  # of `named`: footbridges
        self.solids = np.empty((0, 7))  # walls and parapets (pack/solids.py)
        self.t_bench = shapely.STRtree([])  # with the feet of who sits there (pack/furniture.py)
        self.named: np.ndarray = np.empty(0, dtype=object)
        self.top: np.ndarray = np.full(len(houses), np.nan)  # the highest point of each house (m Bpv)

    def free(self, x: float, z: float, reach: float = REACH_M, paved: bool = False):
        """The free ground round a point (a polygon); `paved`: no lawns and beds."""
        disc = shapely.Point(x, z).buffer(reach)
        cut = []

        def near(tree: shapely.STRtree, by) -> None:
            i = tree.query(disc, predicate="intersects")
            if len(i):
                cut.append(
                    shapely.union_all(shapely.buffer(tree.geometries[i], by[i] if np.ndim(by) else by))
                )

        near(self.t_house, DOOR_M)
        near(self.t_road, self.road_half + ROAD_M)
        near(self.t_tram, TRAM_M)
        near(self.t_path, self.path_half)
        near(self.t_tree, TREE_M)
        near(self.t_water, WATER_M)
        near(self.t_bench, SOLID_M)
        if paved:
            near(self.t_green, 0.3)
        cut += [shapely.Point(p).buffer(MONUMENT_M) for p in self.monuments]
        # walls, the steps of monuments, benches, bins, lamps
        s = self.solids[self.solids[:, 6] == 1]
        s = s[np.hypot(s[:, 0] - x, s[:, 1] - z) < reach + 60]
        if len(s):
            line = shapely.linestrings(s[:, :4].reshape(-1, 2, 2))
            k = shapely.intersects(line, disc)
            cut.append(shapely.union_all(shapely.buffer(line[k], s[k, 4] + SOLID_M)))
        return shapely.difference(disc, shapely.union_all(cut))

    def direction(self, x: float, z: float) -> float:
        """The way most house walls round a point run (radians, within a quarter turn)."""
        i = self.t_house.query(shapely.Point(x, z).buffer(70), predicate="intersects")
        c = [shapely.get_coordinates(shapely.get_exterior_ring(g)) for g in shapely.get_parts(self.houses[i])]
        if not c:
            return 0.0
        d = np.concatenate([np.diff(a, axis=0) for a in c])
        length = np.hypot(d[:, 0], d[:, 1])
        a = np.arctan2(d[:, 1], d[:, 0]) * 4
        return float(np.angle((length**2 * np.exp(1j * a)).sum()) / 4)

    def level(self, x, z) -> np.ndarray:
        return sample_dem(self.dem, np.atleast_1d(np.asarray(x, float)), np.atleast_1d(np.asarray(z, float)))


SIDES = (("plan_w_m", "plinth_w_m"), ("plan_d_m", "plinth_d_m"))


def _monuments() -> list[tuple[float, float]]:
    """Monuments that are no building (they stand on squares)."""
    out = []
    for name in ("landmarks", "landmark_models"):
        for r in load_curated(name):
            loc = r.get("location") or {}
            if "lon" in loc and any(k in r["id"] for k in ("memorial", "statue", "column", "monument")):
                x, z = wgs84_to_scene(loc["lon"], loc["lat"])
                out.append((float(x), float(z)))
    return out


def monument_blocks() -> list:
    """Ground plans of monuments as large as a building that the houses of the register do not have."""
    out = []
    for r in load_curated("landmark_models"):
        if r.get("kind") != "monument":
            continue
        for p in r.get("parts") or []:
            size = [(p.get(k) or p.get(q) or {}).get("value") for k, q in SIDES]
            if None in size or "lon" not in p:
                continue
            w, d = (float(v) for v in size)
            x, z = (float(v) for v in wgs84_to_scene(p["lon"], p["lat"]))
            a = np.radians(float((p.get("azimuth_deg") or {}).get("value", 0)))
            u, v = np.array([np.sin(a), -np.cos(a)]) * d / 2, np.array([np.cos(a), np.sin(a)]) * w / 2
            o = np.array([x, z])
            out.append(shapely.Polygon([o - u - v, o + u - v, o + u + v, o - u + v]))
    return out


def _boxes(at: np.ndarray, a: np.ndarray, w: float, d0: float, d1: float) -> np.ndarray:
    """Rectangles `w` wide, from `d0` behind to `d1` before each point, facing the way `a`."""
    n = np.column_stack([np.cos(a), np.sin(a)])
    t = np.column_stack([-n[:, 1], n[:, 0]]) * (w / 2)
    c = [at - t - n * d0, at + t - n * d0, at + t + n * d1, at - t + n * d1]
    return shapely.polygons(np.stack(c, axis=1))


def _flat(g: Ground, at: np.ndarray, a: np.ndarray, x: float, z: float) -> np.ndarray:
    n = np.column_stack([np.cos(a), np.sin(a)])
    t = np.column_stack([-n[:, 1], n[:, 0]]) * (STALL_W / 2)
    h = np.stack([g.level(*(at + s * t + q * n * 1.4).T) for s in (-1, 1) for q in (-1, 1)])
    mid = h.mean(axis=0)
    return (np.ptp(h, axis=0) < SLOPE_M) & (np.abs(mid - g.level(x, z)[0]) < LEVEL_M)


def plan(g: Ground, x: float, z: float, count: int, keep=None, paved: bool = False) -> np.ndarray:
    """`count` stalls (x, z, facing) in rows on the free ground round (x, z); fewer when there is no room.
    `keep`: ground left for the tree, the stage and the like."""
    if count <= 0:
        return np.empty((0, 3))
    free = g.free(x, z, paved=paved)
    if keep is not None:
        free = shapely.difference(free, keep)
    shapely.prepare(free)
    base = g.direction(x, z)
    best, score = np.empty((0, 3)), (-1, 0.0)
    period = 2 * STALL_D + 0.3 + AISLE_M
    reach = min(REACH_M, 40.0 + 14.0 * np.sqrt(count) + (count > 30) * 100)
    n_row, n_col = int(reach / period) + 1, int(reach / PITCH_M) + 1
    col = np.arange(-n_col, n_col + 1)
    along = col * PITCH_M + np.floor_divide(col, BLOCK) * 2.6
    for turn in (0.0, np.pi / 2):
        th = base + turn
        u, v = np.array([np.cos(th), np.sin(th)]), np.array([-np.sin(th), np.cos(th)])
        for shift in np.arange(0.0, period, period / 6):
            for slide in (0.0, PITCH_M / 2):
                at, face = [], []
                for r in range(-n_row, n_row + 1):
                    for s in (-1.0, 1.0):
                        off = r * period + shift + s * (STALL_D / 2 + 0.15)
                        p = np.array([x, z]) + np.outer(along + slide, u) + v * off
                        at.append(p)
                        face.append(np.full(len(p), th + s * np.pi / 2))
                p, a = np.concatenate(at), np.concatenate(face)
                ok = shapely.contains(free, _boxes(p, a, STALL_W, STALL_D / 2, STALL_D / 2 + COUNTER_M))
                p, a = p[ok], a[ok]
                if not len(p):
                    continue
                ok = _flat(g, p, a, x, z)
                p, a = p[ok], a[ok]
                d = np.hypot(p[:, 0] - x, p[:, 1] - z)
                o = np.argsort(d, kind="stable")[:count]
                s = (len(o), -float(d[o].mean()) if len(o) else 0.0)
                if s[0] > score[0] + 0.03 * count or (s[0] >= score[0] - 0.03 * count and s[1] > score[1]):
                    best, score = np.column_stack([p[o], a[o]]), s
    return best


def spot(g: Ground, x: float, z: float, r: float, taken=None) -> tuple[float, float] | None:
    """The point nearest (x, z) with `r` metres of free ground round it."""
    free = g.free(x, z, 70.0)
    if taken is not None:
        free = shapely.difference(free, taken)
    room = shapely.buffer(free, -r)
    if room.is_empty:
        return None
    p = shapely.get_coordinates(shapely.shortest_line(room, shapely.Point(x, z)))[0]
    return float(p[0]), float(p[1])


def _street(g: Ground, name: str) -> np.ndarray:
    return g.named[np.array([n == name for n in g.names], dtype=bool)]


def garlands(g: Ground, spec: dict) -> tuple[dict, dict]:
    rows, trees, missing, colours = [], [], [], []
    for s in spec["streets"]:
        ways = _street(g, s["street"])
        if not len(ways):
            missing.append(s["street"])
            continue
        c = s["colour"]
        if c not in colours:
            colours.append(c)
        k = colours.index(c)
        if s["form"] == "trees":
            near = np.unique(g.t_tree.query(ways, predicate="dwithin", distance=16.0)[1])
            trees += [
                [round(float(p.x), 1), round(float(p.y), 1), round(float(h), 1), k]
                for p, h in zip(g.trees[near], g.tree_h[near], strict=True)
            ]
            continue
        every, form = GARLAND_EVERY_M[s["form"]], GARLAND_FORMS.index(s["form"])
        mids: list[np.ndarray] = []
        merged = shapely.line_merge(shapely.union_all(ways))
        for line in shapely.get_parts(merged):
            for d in np.arange(every / 2, line.length, every):
                p = np.array(line.interpolate(d).coords[0])
                q = np.array(line.interpolate(min(d + 1, line.length)).coords[0])
                b = np.array(line.interpolate(max(d - 1, 0)).coords[0])
                t = (q - b) / max(float(np.hypot(*(q - b))), 1e-6)
                ends = [_wall(g, p, np.array([-t[1], t[0]]) * s) for s in (1, -1)]
                if ends[0] is None or ends[1] is None:
                    continue
                span = float(np.hypot(*(ends[0] - ends[1])))
                mid = (ends[0] + ends[1]) / 2
                if not SPAN_M[0] <= span <= SPAN_M[1]:
                    continue
                if mids and np.hypot(*(np.array(mids) - mid).T).min() < 0.6 * every:
                    continue
                mids.append(mid)
                rows.append([*(round(float(v), 1) for v in (*ends[0], *ends[1])), GARLAND_H_M, form, k])
    out = {k: spec[k] for k in ("from", "to", "hours")}
    out |= {"colours": colours, "rows": rows, "trees": trees}
    return out, {"garlands": len(rows), "lit_trees": len(trees), "streets_missing": missing}


def _wall(g: Ground, p: np.ndarray, n: np.ndarray) -> np.ndarray | None:
    """The house wall met first going from `p` along `n`: high enough to hang a wire on, or None."""
    ray = shapely.LineString([p, p + n * SPAN_M[1] * 0.7])
    i = g.t_house.query(ray, predicate="intersects")
    if not len(i):
        return None
    d = shapely.distance(shapely.intersection(ray, g.houses[i]), shapely.Point(p))
    k = int(np.argmin(d))
    return p + n * float(d[k]) if d[k] > 1 and g.tall[i[k]] else None


SCHEDULE = ("from", "to", "easter", "near", "days", "hours", "special")


def _one(g: Ground, rec: dict, f: dict, plans: dict) -> tuple[dict | None, dict]:
    if "street" in f:
        ways = _street(g, f["street"])
        if not len(ways):
            return None, {"missing": f["street"]}
        c = shapely.union_all(ways).centroid
        x, z = c.x, c.y
    else:
        x, z = (float(v) for v in wgs84_to_scene(f["at"]["lon"], f["at"]["lat"]))
    out = {"id": rec["id"], "kind": f["kind"], "name": rec["name"], "x": round(x, 1), "z": round(z, 1)}
    out |= {k: f[k] for k in SCHEDULE if k in f}
    out["crowd"] = f.get("crowd", 0)
    if "visitors" in f:
        out["visitors"] = f["visitors"]
    if f.get("harvest"):
        out["harvest"] = f["harvest"]
    keep, note = [], {}
    if f.get("tree"):
        at = f.get("tree_at")
        tx, tz = wgs84_to_scene(at["lon"], at["lat"]) if at else (x, z)
        for r in (0.24 * f["tree"] + 1.5, 0.2 * f["tree"], 1.5):  # (in a lane it is a slim one)
            p = spot(g, float(tx), float(tz), r)
            if p is not None:
                out["tree"] = [round(p[0], 1), round(p[1], 1), f["tree"]]
                keep.append(shapely.Point(p).buffer(r + 2.0))
                note["tree_moved_m"] = round(float(np.hypot(p[0] - tx, p[1] - tz)), 1)
                break
    for key, r, n in (("tops", 13.0, f.get("tops", 0)), ("stage", 5.0, int(f.get("stage") or 0))):
        got = []
        for _ in range(n):
            p = spot(g, x, z, r, shapely.union_all(keep) if keep else None)
            if p is not None:
                a = float(np.arctan2(z - p[1], x - p[0])) if np.hypot(z - p[1], x - p[0]) > 1 else 0.0
                got.append([round(p[0], 1), round(p[1], 1), round(a, 2)])
                keep.append(shapely.Point(p).buffer(r + 2.5))
        if n:
            out[key] = got
    asked = int(f.get("stalls", 0))
    here = (round(x, -1), round(z, -1))
    if f["kind"] == "carp" and here in plans:
        keep.append(plans[here])  # a stand beside the market that is there already
    rest = shapely.union_all(keep) if keep else None
    p = plan(g, x, z, asked, rest, f["kind"] in PAVED)
    # held on paving; on the lawns too where paving is short, or lies scattered in the streets around
    if len(p) < 0.6 * asked or (f["kind"] == "market" and _reach(p, x, z) > SCATTER_M):
        q = plan(g, x, z, asked, rest)
        if len(p) < 0.6 * asked or (len(q) >= 0.9 * len(p) and _reach(q, x, z) < 0.7 * _reach(p, x, z)):
            p = q
    if len(p):
        out["stalls"] = [round(float(v), 2) for v in p.reshape(-1)]
        keep.append(
            shapely.union_all(_boxes(p[:, :2], p[:, 2], STALL_W + 0.6, STALL_D / 2, STALL_D / 2 + 1.5))
        )
    if keep:
        plans[here] = shapely.union_all([*keep, *([plans[here]] if here in plans else [])])
    if f["kind"] == "party":
        out["stand"] = _crowd(g, x, z, plans.get(here))
    if f.get("tables"):
        out["tables"] = _tables(g, x, z, f["tables"], shapely.union_all(keep) if keep else None)
    note |= {"asked": asked, "placed": len(p), "reach_m": 0}
    if len(p):
        note["reach_m"] = round(float(np.hypot(p[:, 0] - x, p[:, 1] - z).max()))
    return out, note


def _reach(p: np.ndarray, x: float, z: float) -> float:
    return float(np.hypot(p[:, 0] - x, p[:, 1] - z).max()) if len(p) else 0.0


def _tables(g: Ground, x: float, z: float, count: int, taken) -> list[float]:
    """Beer tables with benches (x, z, direction), in loose rows."""
    free = g.free(x, z, 90.0)
    if taken is not None:
        free = shapely.difference(free, taken)
    shapely.prepare(free)
    th = g.direction(x, z)
    k = np.arange(-30, 31)
    a, b = np.meshgrid(k * TABLE_M, k * (TABLE_M + 0.5))
    p = np.column_stack(
        [
            x + a.ravel() * np.cos(th) - b.ravel() * np.sin(th),
            z + a.ravel() * np.sin(th) + b.ravel() * np.cos(th),
        ]
    )
    p = p[shapely.contains(free, shapely.buffer(shapely.points(p), 1.3))]
    p = p[_flat(g, p, np.full(len(p), th), x, z)] if len(p) else p
    p = p[np.argsort(np.hypot(p[:, 0] - x, p[:, 1] - z), kind="stable")[:count]]
    return [round(float(v), 2) for q in p for v in (q[0], q[1], th)]


def _crowd(g: Ground, x: float, z: float, taken) -> list[float]:
    """Places to stand (x, z) on a square, `taken` left free."""
    free = g.free(x, z, 60.0)
    if taken is not None:
        free = shapely.difference(free, taken)
    shapely.prepare(free)
    k = np.arange(-40, 41) * STAND_M
    a, b = np.meshgrid(k, k)
    p = np.column_stack([x + a.ravel() + (b.ravel() % (2 * STAND_M)) / 2, z + b.ravel()])
    p = p[shapely.contains_xy(free, p[:, 0], p[:, 1])]
    p = p[np.argsort(np.hypot(p[:, 0] - x, p[:, 1] - z), kind="stable")[:STAND_MAX]]
    return [round(float(v), 1) for v in p.reshape(-1)]


def build(g: Ground) -> tuple[bytes, dict]:
    out, counts, lights, plans = [], {}, None, {}
    for rec in load_curated("seasonal"):
        for k, f in enumerate(rec.get("fairs") or []):
            row, note = _one(g, rec, f, plans)
            counts[f"{rec['id']}{f':{k}' if k else ''}"] = note
            if row is not None:
                out.append(row)
        if rec.get("garlands"):
            lights, counts["garlands"] = garlands(g, rec["garlands"])
    for f in out:
        walk = fair_walk.grid(g, f, out)
        if walk is not None:
            f["walk"] = walk
    doc = {"version": VERSION, "fairs": out, "garlands": lights}
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode(), counts


def _green(ctx, u) -> np.ndarray:
    """Lawns and beds: the city's green areas, and lawns mapped on its paved ones."""
    o = read_layer(ctx.paths.build("07_landuse") / "landuse.gpkg", "osm_landuse")
    city = u.geometry[u["kind"].isin(["park", "garden", "trees"])].to_numpy()
    return shapely.make_valid(_scene(np.concatenate([city, o.geometry[o["kind"] == "grass"].to_numpy()])))


def _trees(ctx) -> tuple[np.ndarray, np.ndarray]:
    """The trees as they are drawn (pack/street_trees.py moved some off the road): points and heights."""
    rows = ctx.paths.build("14_pack") / "trees.npy"
    if rows.exists():
        t = np.load(rows)
        return shapely.points(t[:, 0], t[:, 1]), t[:, 2]
    t = read_layer(ctx.paths.build("07_landuse") / "landuse.gpkg", "trees")
    return _scene(t.geometry.to_numpy()), t["height_m"].fillna(8.0).to_numpy(dtype=float)


def load(ctx, solid: bytes | None = None, stand: bytes | None = None) -> Ground:
    """The ground from the built layers; `solid`: solids.json, `stand`: furniture.json (the packed ones if not
    given)."""
    b = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings")
    b = b[~(b.geometry.is_empty | b.geometry.isna())]
    w = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "ways")
    w = w[(w.geometry.geom_type == "LineString") & ~w["tunnel"].to_numpy(dtype=bool)]
    r = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "rail")
    r = r[(r["railway"] == "tram") & ~r["tunnel"].to_numpy(dtype=bool)]
    trunks, high = _trees(ctx)
    u = read_layer(ctx.paths.build("07_landuse") / "landuse.gpkg", "landuse")
    ways = _scene(w.geometry.to_numpy())
    car = w["drivable"].to_numpy(dtype=bool)
    half = w["width_m"].fillna(4.0).to_numpy(dtype=float) / 2
    tall = b["eave_h"].fillna(0).to_numpy(dtype=float) >= GARLAND_H_M + 1.0
    g = Ground(
        _scene(b.geometry.to_numpy()),
        tall,
        ways[car],
        half[car],
        _scene(r.geometry.to_numpy()),
        ways[~car],
        np.minimum(half[~car], PATH_HALF_M),
        trunks,
        high,
        _scene(u.geometry[u["kind"] == "water"].to_numpy()),
        _green(ctx, u),
        load_dem(ctx, "dem2"),
    )
    g.names = w["name"].fillna("").astype(str).tolist()
    g.named = ways
    g.deck = w["bridge"].to_numpy(dtype=bool) & ~car
    g.road_names = [n for n, c in zip(g.names, car, strict=True) if c]
    g.top = (b["base_elev"] + b["ridge_h"].fillna(b["eave_h"])).to_numpy(dtype=float)
    packed = ctx.paths.build("14_pack") / "out" / "solids.json"
    if solid is None and packed.exists():
        solid = packed.read_bytes()
    if solid:
        g.solids = solids.segments(json.loads(solid))
    # (asked by themselves: the solid lines leave out those at a walkway's edge)
    packed = packed.with_name("furniture.json")
    if stand is None and packed.exists():
        stand = packed.read_bytes()
    if stand:
        rows = json.loads(stand)["benches"]
        g.t_bench = shapely.STRtree([furniture.bench_shape(np.array(r[:2]), r[3], r[5]) for r in rows])
    return g


def report(ctx, out=None) -> int:
    """`pp.py fairs`: the plans alone, without packing the area."""
    data, counts = build(load(ctx))
    for k, v in counts.items():
        print(f"{k}: {v}")
    if out:
        out.write_bytes(data)
        print(f"{len(data) / 1e3:.0f} kB -> {out}")
    return 0


__all__ = ["KINDS", "build", "load", "plan", "report"]
