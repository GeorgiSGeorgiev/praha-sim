"""What pack/stop_posts.py places, and what it must keep clear of, from the built layers and OpenStreetMap."""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd
import shapely

from .. import osm
from ..boundaries import area_bbox, area_polygon
from ..context import Context
from ..io import read_layer
from . import sim_transit_shapes as ts
from . import stop_posts as sp
from . import vehicle_room
from .frame import krovak_to_scene, to_scene

DOOR_M = (1.6, 0.4)  # free before a door, and beside it
TREE_M = 0.45
TRAM_MODE, BUS_MODE, TROLLEY_MODE = ts.TRAM, ts.BUS, ts.TROLLEYBUS
SURFACE = ("footway", "pedestrian", "path", "cycleway", "track", "bridleway")
AT_M = 0.4
TWICE_M = 7.0
BESIDE_M = 8.0  # a bus line this near a road runs along it
ASKEW_DEG = 20.0


def _ints(v) -> list[int]:
    return [int(x) for x in str(v).split()]


def _xz(g: np.ndarray) -> np.ndarray:
    c = shapely.get_coordinates(g)
    return np.column_stack(krovak_to_scene(c[:, 0], c[:, 1])).reshape(-1, 2)


def _tangent(line, p) -> tuple[np.ndarray, float]:
    """The point of a line nearest to p and the line's direction there."""
    s = shapely.line_locate_point(line, p)
    a, b = shapely.line_interpolate_point(line, [max(s - 1, 0), min(s + 1, line.length)])
    q = shapely.get_coordinates(shapely.line_interpolate_point(line, s))[0]
    return q, float(np.arctan2(b.y - a.y, b.x - a.x))


def platforms(ctx: Context) -> pd.DataFrame:
    """Every platform of a tram or bus above ground in the area: name, x, z, lines, kind (0 tram, 1 bus)."""
    d = ctx.paths.build("10_transit")
    stops = read_layer(d / "transit.gpkg", "stops")
    routes = pd.read_csv(d / "routes.csv", keep_default_na=False)
    pats = pd.read_csv(d / "patterns.csv")
    profs = pd.read_csv(d / "profiles.csv")
    trips = pd.read_csv(d / "trips.csv")
    by_pat: dict[int, set[int]] = {}
    prof_pat = profs["pattern"].to_numpy()
    for r, p in {(int(a), int(b)) for a, b in zip(trips["route"], trips["profile"], strict=True)}:
        by_pat.setdefault(int(prof_pat[p]), set()).add(r)
    lines: dict[int, set[int]] = {}
    for k, st in enumerate(pats["stops"]):
        for s in _ints(st):
            lines.setdefault(s, set()).update(by_pat.get(k, ()))
    mode, short = routes["mode"].to_numpy(), routes["short"].astype(str).to_numpy()
    xz = _xz(stops.geometry.to_numpy())
    inside = shapely.contains(area_polygon(ctx), stops.geometry.to_numpy())
    rows = []
    for i in np.flatnonzero(inside & ~stops["underground"].to_numpy(dtype=bool)):
        rs = [r for r in lines.get(int(i), ()) if mode[r] in (TRAM_MODE, BUS_MODE, TROLLEY_MODE)]
        if not rs:
            continue
        names = sorted({short[r] for r in rs}, key=lambda q: (len(q), q))
        tram = any(mode[r] == TRAM_MODE for r in rs)
        rows.append((int(i), str(stops["name"].iloc[i]), *xz[i], " ".join(names), 0 if tram else 1))
    return pd.DataFrame(rows, columns=["stop", "name", "x", "z", "lines", "kind"])


def _doors(out: Path) -> np.ndarray:
    rows = json.loads((out / "entrances.json").read_text(encoding="utf-8"))["entrances"]
    return np.array([sp.rect(x, z, a, (0.0, DOOR_M[0]), w / 2 + DOOR_M[1]) for x, z, _, a, w, _ in rows])


def grounds(ctx: Context, foot: np.ndarray) -> tuple[dict, tuple]:
    """(what nothing may stand on by kind, (roads, half widths, tracks, ways, their kinds, under ground))."""
    gpkg = ctx.paths.build("06_roads") / "roads.gpkg"
    edges = read_layer(
        gpkg, "edges", columns=["lanes_fwd", "lanes_bwd", "width_m", "tunnel", "tram", "oneway"]
    )
    edges = edges[~edges["tunnel"].fillna(False).to_numpy(dtype=bool)]
    eg = to_scene(edges.geometry.to_numpy())
    f, b = (edges[c].fillna(1).to_numpy(dtype=int) for c in ("lanes_fwd", "lanes_bwd"))
    b = np.where(edges["oneway"].to_numpy(dtype=int) == 1, 0, b)
    lanes = np.where(b == 0, f * sp.LANE_M / 2, np.maximum(f, b) * sp.LANE_M)
    half = np.maximum(lanes, edges["width_m"].fillna(0).to_numpy(dtype=float) / 2)
    # the lanes of bus stations are no part of the cars' network: shelters stood across them at Dejvická
    # (user 2026-12-29)
    only = ts.busways(gpkg)
    eg = np.concatenate([eg, to_scene(only.geometry.to_numpy())])
    half = np.r_[half, only["width_m"].to_numpy(dtype=float) / 2]
    ways = read_layer(gpkg, "ways", columns=["highway", "drivable", "width_m", "tunnel", "crossing_kind"])
    ways = ways[~ways["drivable"].astype(bool)].reset_index(drop=True)
    wg = to_scene(ways.geometry.to_numpy())
    hw = ways["highway"].to_numpy()
    under = ways["tunnel"].fillna(False).to_numpy(dtype=bool)
    zebra = ways["crossing_kind"].fillna(0).to_numpy(dtype=int) > 0
    d = ctx.paths.build("10_transit")
    shapes = read_layer(d / "transit.gpkg", "shapes")
    tracks = to_scene(shapes.geometry.to_numpy()[(shapes["mode"] == TRAM_MODE).to_numpy()])
    # (one line per street is enough of each track)
    tracks = shapely.get_parts(shapely.line_merge(shapely.union_all(shapely.set_precision(tracks, 0.05))))
    surf = ~under & np.isin(hw, SURFACE)
    # a pedestrian street is walked over all its width: only its middle stays free
    parts = {
        "road": shapely.buffer(eg, half + sp.KERB_M),
        "track": shapely.buffer(tracks, sp.TRACK_M, cap_style="flat"),
        "zebra": shapely.buffer(wg[zebra & ~under], 2.0),
        "cycleway": shapely.buffer(wg[surf & (hw == "cycleway") & ~zebra], 1.0),
        "walkway": shapely.buffer(wg[surf & (hw != "cycleway") & ~zebra], sp.WALK_M),
        "house": shapely.buffer(foot, 0.25),
    }
    return parts, (eg, half, tracks, wg, hw, under)


def load(ctx: Context, out: Path, foot: np.ndarray, walls: list, trees: np.ndarray, water, ramps: list):
    """(platforms, shelters (n, 2), entrances [(xz, name)], blocked, blocked with pavements, ways, roads)."""
    parts, (eg, half, tracks, wg, hw, under) = grounds(ctx, foot)
    parts |= {
        "door": _doors(out),
        "wall": shapely.buffer(np.array([shapely.LineString(w) for w in walls], dtype=object), 0.4),
        "tree": shapely.buffer(shapely.points(trees), TREE_M),
        "water": np.asarray(water, dtype=object),
        "ramp": np.array(
            [
                sp.rect(r["x"], r["z"], np.arctan2(r["dz"], r["dx"]), (-6.0, r["len"] + 7), r["half"] + 0.6)
                for r in ramps
            ],
            dtype=object,
        ),
    }
    free = sp.areas(parts)
    side = [shapely.offset_curve(eg, s * (half + 1.0)) for s in (1, -1)]
    sidewalks = shapely.buffer(np.concatenate(side), sp.WALK_M)
    both = sp.areas(parts | {"walkway": np.concatenate([parts["walkway"], sidewalks])})
    # OpenStreetMap: shelters, and the ways down into the metro
    bbox = area_bbox(ctx, 50.0)
    path = osm.fetch(ctx)
    pts = osm.read(
        path, "points", bbox, "shelter = 'yes' OR amenity = 'shelter' OR railway = 'subway_entrance'"
    )
    pol = osm.read(path, "multipolygons", bbox, "shelter = 'yes' OR amenity = 'shelter'")
    kind = pts["shelter_type"].fillna("public_transport") == "public_transport"
    is_stop = (pts["shelter"] == "yes") | ((pts["amenity"] == "shelter") & kind)
    psh = pol["shelter_type"].fillna("public_transport") == "public_transport"
    shelters = np.vstack(
        [
            _xz(pts.geometry.to_numpy()[is_stop.to_numpy()]),
            _xz(shapely.centroid(pol.geometry.to_numpy()[psh.to_numpy()])),
        ]
    )
    e = pts[(pts["railway"] == "subway_entrance").to_numpy()]
    e = e[shapely.contains(area_polygon(ctx), e.geometry.to_numpy())]
    entrances = [(q, str(n) if n else "") for q, n in zip(_xz(e.geometry.to_numpy()), e["name"], strict=True)]
    wt = shapely.STRtree(wg)
    return platforms(ctx), shelters, entrances, free, both, (wg, hw, under, wt), (eg, half, tracks)


ALONG_COS = 0.85


def with_buses(ctx: Context, roads: np.ndarray) -> np.ndarray:
    """Which roads a bus line runs along: a stop belongs to one of them, not to a side street nearer by."""
    shapes = read_layer(ctx.paths.build("10_transit") / "transit.gpkg", "shapes")
    lines = to_scene(shapes.geometry.to_numpy()[shapes["mode"].isin([BUS_MODE, TROLLEY_MODE]).to_numpy()])
    xz, of = shapely.get_coordinates(lines, return_index=True)
    seg = np.hstack([xz[:-1], xz[1:]])[of[1:] == of[:-1]]
    seg = np.unique(np.rint(seg), axis=0)  # (many lines share a street)
    tree = shapely.STRtree(shapely.linestrings(seg.reshape(-1, 2, 2)))
    s = np.array([0.1, 0.3, 0.5, 0.7, 0.9])
    at = shapely.line_interpolate_point(roads[:, None], s[None, :], normalized=True)
    near = np.zeros(at.size, dtype=bool)
    i, j = tree.query(at.ravel(), predicate="dwithin", distance=BESIDE_M)
    # ... along it: a short street across the end of one is all within reach of the line too, and shelters
    # stood along that (Škola Radlice, 2026-12-30)
    length = shapely.length(roads)[:, None]
    d = shapely.get_coordinates(
        shapely.line_interpolate_point(roads[:, None], np.minimum(s * length + 1, length))
    ) - shapely.get_coordinates(shapely.line_interpolate_point(roads[:, None], np.maximum(s * length - 1, 0)))
    way = seg[:, 2:] - seg[:, :2]
    dot = np.abs((d[i] * way[j]).sum(axis=1))
    near[i[dot >= ALONG_COS * np.hypot(*d[i].T) * np.hypot(*way[j].T)]] = True
    return near.reshape(at.shape).sum(axis=1) >= 4


def _along_a_lane(room, s: np.ndarray, post: np.ndarray, street) -> tuple | None:
    """A shelter's place along the lane nearest to where it is mapped. Where it finds room another may be the
    nearest: then along that one or the one its stop is on, whichever it ends up closest beside (between two
    lanes each can be the nearest from where the other put it)."""
    tried: list[tuple[float, float, tuple]] = []
    q = s
    for at in (s, None, None, post):
        on, a = street(q if at is None else at)
        if any(_askew(a, b) <= ASKEW_DEG for _, b, _ in tried):
            continue
        got = sp.place_shelter(room, s, a, on)
        if got is None:
            continue
        q = np.array(got[:2])
        tried.append((abs(float((q - on) @ [-np.sin(a), np.cos(a)])), a, got))
        if _askew(a, street(q)[1]) <= ASKEW_DEG:
            return got
    return min(tried, key=lambda t: t[0])[2] if tried else None


def _askew(a: float, b: float) -> float:
    """Degrees between two lines (0 to 90)."""
    return float(np.degrees(abs((a - b + np.pi / 2) % np.pi - np.pi / 2)))


def turned(rows: list, col: int, street, tram_of, quarter: bool) -> list:
    """[x, z, degrees] of the rows that stand askew to the lane beside them (`quarter`: they face it)."""
    out = []
    for r in rows:
        a = street(np.array(r[:2]), tram_of(r))[1] + (np.pi / 2 if quarter else 0.0)
        off = _askew(r[col], a)
        if off > ASKEW_DEG:
            out.append([round(r[0]), round(r[1]), round(float(off))])
    return out


def way_down(p: np.ndarray, ways: tuple) -> tuple[float | None, float]:
    """(direction, width) of the stairs or tunnel that leave the entrance p."""
    wg, hw, under, tree = ways
    pt = shapely.Point(p)
    best, score = None, 0.0
    for k in tree.query(pt, predicate="dwithin", distance=AT_M):
        s = shapely.line_locate_point(wg[k], pt)
        for end in (-1, 1):
            room = s if end < 0 else wg[k].length - s
            if room < 1.0:
                continue
            q = shapely.line_interpolate_point(wg[k], s + end * min(room, 5.0))
            v = (2.0 if under[k] else 0.0) + (1.5 if hw[k] == "steps" else 0.0) + min(room, 5.0) / 50
            if v > score:
                best, score = float(np.arctan2(q.y - p[1], q.x - p[0])), v
    return (best if score >= 1.5 else None), sp.STAIR_W_M[1]


def _stations(ctx: Context) -> tuple[shapely.STRtree, np.ndarray]:
    stops = read_layer(ctx.paths.build("10_transit") / "transit.gpkg", "stops")
    stops = stops[stops["underground"].to_numpy(dtype=bool)]
    return shapely.STRtree(shapely.points(_xz(stops.geometry.to_numpy()))), stops["name"].to_numpy()


def _wall_sign(house, p: np.ndarray) -> tuple[float, float, float]:
    """(x, z, direction out of the wall) of the sign at an entrance in this house."""
    pt = shapely.Point(p)
    line = shapely.boundary(house)
    q = shapely.get_coordinates(shapely.shortest_line(line, pt))[0]
    ring = min(shapely.get_parts(line), key=lambda r: r.distance(pt))
    a = _tangent(ring, shapely.Point(q))[1] + np.pi / 2
    if house.contains(shapely.Point(q[0] + 0.5 * np.cos(a), q[1] + 0.5 * np.sin(a))):
        a += np.pi
    return float(q[0]), float(q[1]), float(a)


@dataclass
class _Yard:
    """What has been put up so far, and what it stands on."""

    free: sp.Blocked
    both: sp.Blocked
    ground: Callable[[np.ndarray, np.ndarray], np.ndarray]
    solid: list = field(default_factory=list)

    def y(self, x: float, z: float) -> float:
        return round(float(self.ground(np.array([x]), np.array([z]))[0]), 2)

    def put(self, shapes: list, kind: str) -> None:
        self.free = self.free.also(shapes, kind)
        self.both = self.both.also(shapes, kind)


def _stairs(ctx: Context, yard: _Yard, entrances: list, ways: tuple, foot: np.ndarray, street) -> tuple:
    """(rows of stops.json, the stairs to walk, entrances without room)."""
    rows, walk, shut = [], [], []
    houses = shapely.STRtree(foot)
    tree, names = _stations(ctx)
    for p, code in entrances:
        pt = shapely.Point(p)
        station = str(names[int(tree.nearest(pt))]) if len(names) else ""
        name = f"{station} {code}".strip()
        if len(houses.query(pt, predicate="dwithin", distance=sp.INSIDE_M)):
            x, z, a = _wall_sign(foot[int(houses.nearest(pt))], p)
            rows.append([round(x, 2), round(z, 2), yard.y(x, z), round(a, 3), 0, 0, 0, name, 0, 0, 0])
            continue
        a, w = way_down(p, ways)
        if a is None:
            a = street(p, False)[1]
        got = sp.place_stair(yard.both, p, a, w)
        if got is None:
            why = yard.both.why(sp.stair_shape(*p, a, sp.STAIR_W_M[0]))
            shut.append([name, round(float(p[0])), round(float(p[1])), why])
            continue
        x, z, a, w = got
        top = sp.rect(x, z, a, (-sp.TOP_FREE_M, 0.0), w / 2)
        yard.put([sp.stair_shape(x, z, a, w), top], "stair")
        c, s, h = np.cos(a), np.sin(a), w / 2 + sp.BARRIER_M
        y0 = yard.y(x, z)
        ends = [yard.y(x + sp.STAIR_M * c - v * s, z + sp.STAIR_M * s + v * c) - y0 for v in (-h, h)]
        at = [round(x, 2), round(z, 2), y0, round(a, 3)]
        rows.append([*at, round(w, 2), sp.STAIR_M, sp.STAIR_DEPTH_M, name, 1, *(round(e, 2) for e in ends)])
        walk.append({"p": p, "x": x, "z": z, "a": a, "w": w, "y": y0})
        yard.solid += [(line, sp.BARRIER_M / 2, True) for line in sp.barriers(x, z, a, w)]
    return rows, walk, shut


def _posts(yard: _Yard, plat: pd.DataFrame, street) -> tuple[list, list, list]:
    """(rows, metres each was moved, platforms without room)."""
    rows, moved, miss = [], [], []
    for r in plat.itertuples():
        p = np.array([r.x, r.z])
        q = sp.place_post(yard.free, p)
        if q is None:
            miss.append([r.name, round(r.x), round(r.z), yard.free.why(shapely.Point(p).buffer(1))])
            continue
        _, a = street(p, r.kind == 0)
        moved.append(float(np.hypot(*(q - p))))
        # the plate hangs over to the side with the room, away from the vehicles
        on, _ = street(q, r.kind == 0)
        if (on - q) @ np.array([-np.sin(a), np.cos(a)]) > 0:
            a += np.pi
        rows.append([round(q[0], 2), round(q[1], 2), yard.y(*q), round(a, 3), int(r.kind), r.name, r.lines])
        yard.solid.append((np.array([q - [0.2, 0], q + [0.2, 0]]), 0.08, True))
        yard.put([shapely.Point(q).buffer(0.6)], "post")
    return rows, moved, miss


def _shelters(yard: _Yard, sheds: np.ndarray, posts: list, street) -> tuple[list, int, list]:
    """(rows, how many are mapped at a stop, those without room)."""
    rows, gone = [], []
    seen: list[np.ndarray] = []
    spots = np.array([r[:2] for r in posts]).reshape(-1, 2)
    for s in sheds:
        # (one mapped twice: on the stop and as a thing of its own)
        if any(np.hypot(*(s - q)) < TWICE_M for q in seen):
            continue
        far = np.hypot(*(spots - s).T) if len(spots) else np.array([np.inf])
        k = int(np.argmin(far))
        if far[k] > sp.SHELTER_SNAP_M:
            continue
        seen.append(s)
        tram = posts[k][4] == 0
        got = _along_a_lane(yard.both, s, spots[k], lambda q, tram=tram: street(q, tram))
        if got is None:
            why = yard.both.why(shapely.Point(s).buffer(1))
            gone.append([posts[k][5], round(float(s[0])), round(float(s[1])), why])
            continue
        x, z, out_a, length, depth = got
        yard.put([sp.rect(x, z, out_a, (-depth / 2 - 0.4, depth / 2 + 0.4), length / 2 + 0.4)], "shelter")
        rows.append([round(x, 2), round(z, 2), yard.y(x, z), round(out_a, 3), length, depth])
        yard.solid += [(w, 0.1, True) for w in sp.shelter_walls(x, z, out_a, length, depth)]
    return rows, len(seen), gone


def build(
    ctx: Context, out: Path, foot, walls, trees, water, ramps, ground
) -> tuple[bytes, dict, list, _Yard]:
    """(stops.json, counts, the stairs for people to walk, what stands now: its `solid` are lines nobody walks
    through)."""
    plat, sheds, entrances, free, both, ways, (eg, _, tracks) = load(
        ctx, out, foot, walls, trees, water, ramps
    )
    around = [plat[["x", "z"]].to_numpy(), sheds, np.array([p for p, _ in entrances]).reshape(-1, 2)]
    pass_by = vehicle_room.transit_bodies(ctx, np.vstack(around), sp.POST_REACH_M + 12, sp.BODY_ROOM_M)
    free, both = free.also(list(pass_by), "body"), both.also(list(pass_by), "body")
    served = eg[with_buses(ctx, eg)]
    trees_of = {True: (shapely.STRtree(tracks), tracks), False: (shapely.STRtree(served), served)}

    def street(p: np.ndarray, tram: bool) -> tuple[np.ndarray, float]:
        """The point of the road or track the vehicles stop on, and its direction."""
        pt = shapely.Point(p)
        tree, lines = trees_of[bool(tram)]
        return _tangent(lines[int(tree.nearest(pt))], pt)

    yard = _Yard(free, both, ground)
    # the stairs first: they need the most room and are few
    stairs, walk, shut = _stairs(ctx, yard, entrances, ways, foot, street)
    posts, moved, miss = _posts(yard, plat, street)
    shelters, mapped, gone = _shelters(yard, sheds, posts, street)
    near_tram = {tuple(p[:2]): p[4] == 0 for p in posts}
    keys = np.array(list(near_tram)).reshape(-1, 2)

    def of_tram(r) -> bool:
        return near_tram[tuple(keys[int(np.argmin(np.hypot(*(keys - r[:2]).T)))].tolist())]

    counts = {
        "platforms": len(plat),
        "posts_askew_x_z_deg": turned(posts, 3, street, lambda r: r[4] == 0, False),
        "shelters_askew_x_z_deg": turned(shelters, 3, street, of_tram, True),
        "posts": len(posts),
        "posts_tram_bus": [sum(p[4] == k for p in posts) for k in (0, 1)],
        "posts_moved_m_p50_p95_max": [round(float(v), 1) for v in np.percentile(moved or [0], [50, 95, 100])],
        "posts_without_room": miss,
        "shelters_mapped": mapped,
        "shelters": len(shelters),
        "shelters_without_room": gone,
        "metro_entrances": len(entrances),
        "metro_in_houses": sum(s[8] == 0 for s in stairs),
        "metro_stairs": len(walk),
        "metro_without_room": shut,
        "stairs_moved_m": [round(float(np.hypot(w["x"] - w["p"][0], w["z"] - w["p"][1])), 1) for w in walk],
    }
    return sp.encode(posts, shelters, stairs), counts, walk, yard


def report(ctx: Context, dest: Path | None = None) -> int:
    """`pp.py stops`: the stops alone, against the area as packed last."""
    from ..terrain import load_dem
    from . import solids
    from .peds_rules import load_water
    from .terrain_tiles import sample_dem

    snapper = ts.ShapeSnapper(ctx)
    shapes = read_layer(ctx.paths.build("10_transit") / "transit.gpkg", "shapes")
    for g, m in zip(shapes.geometry, shapes["mode"], strict=True):
        if m in (BUS_MODE, TROLLEY_MODE):
            snapper.process(int(m), np.asarray(g.coords)[:, :2])
    print(f"buses over the kerb: {snapper.kerb_report()}", flush=True)
    out = ctx.paths.build("14_pack") / "out"
    foot = to_scene(
        read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings").geometry.to_numpy()
    )
    seg = solids.segments(json.loads((out / "solids.json").read_text(encoding="utf-8")))
    walls = [r[:4].reshape(2, 2) for r in seg[(seg[:, 6] == 1) & (seg[:, 4] >= solids.STEP_HALF_M)]]
    trees = (
        np.array(json.loads((out / "kerbs.json").read_text(encoding="utf-8"))["trees"]).reshape(-1, 2) / 10
    )
    ramps = json.loads((out / "garages.json").read_text(encoding="utf-8"))["ramps"]
    dem = load_dem(ctx, "dem2")
    data, counts, _, _ = build(
        ctx, out, foot, walls, trees, load_water(ctx), ramps, lambda x, z: sample_dem(dem, x, z)
    )
    for k, v in counts.items():
        print(f"{k}: {v}")
    if dest:
        dest.write_bytes(data)
        print(f"{len(data) / 1e3:.0f} kB -> {dest}")
    return 0
