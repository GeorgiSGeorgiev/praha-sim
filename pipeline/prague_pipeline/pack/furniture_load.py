"""The inputs of pack/furniture.py from the built layers and OpenStreetMap; `pp.py furniture` alone."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import shapely

from .. import osm
from ..boundaries import area_bbox, area_polygon
from ..context import Context
from ..io import read_layer
from . import furniture as fu
from . import picnics, playthings, vehicle_room
from .frame import to_scene
from .reach import Reach

OLD_TOWN = ("Staré Město", "Josefov", "Malá Strana", "Hradčany")  # lanterns (and Charles Bridge between them)
PARK_CLASS = 15
PARK_LAMP_M = 1.7  # a park lamp stands this far from the middle of the way
RIVER_M = 14.0
LEAST_WAY_M = 25.0
# Who drives by is looked for round points this far apart along a street, within that of them: no gap.
EVERY_M, REACH_M = 10.0, 13.0
KERB_LAMP_M = 0.45
OUTDOOR = ("footway", "pedestrian", "path")
NOT_WALKED = ("motorway", "motorway_link", "trunk", "trunk_link")


def _points(ctx: Context, where: str):
    """Mapped points inside the area; ways and areas by their middle, with the direction along a line."""
    bbox, path = area_bbox(ctx, 20.0), osm.fetch(ctx)
    area = area_polygon(ctx)
    for layer in ("points", "lines", "multipolygons"):
        if layer != "points" and "bench" not in where:
            continue
        df = osm.read(path, layer, bbox, where, conf=osm.STREETCONF)
        g = shapely.centroid(df.geometry.to_numpy()) if layer != "points" else df.geometry.to_numpy()
        inside = shapely.contains(area, g)
        for q, row in zip(
            shapely.get_coordinates(to_scene(g))[inside], df[inside].to_dict("records"), strict=True
        ):
            deep = str(row.get("layer") or "0").startswith("-")
            if not deep and row.get("indoor") != "yes" and str(row.get("tunnel")) in ("None", "nan"):
                yield q, row


def _lamp(row: dict) -> int | None:
    kind = f"{row.get('lamp_type')} {row.get('lamp_mount')}"
    return fu.LANTERN if "gas" in kind else fu.MAST if "bent" in kind or "high" in kind else None


def mapped_lamps(ctx: Context) -> np.ndarray:
    """Where OSM has a lamp on a post, scene x, z."""
    at = [q for q, r in _points(ctx, "highway = 'street_lamp'") if not _hung(r)]
    return np.array(at, dtype=float).reshape(-1, 2)


def _crowns(ctx: Context):
    """Whether a point lies under a tree as 14_pack left them (None before it has run)."""
    path = ctx.paths.build("14_pack") / "trees.npy"
    if not path.exists():
        return None
    t = np.load(path)
    if t.shape[1] < 5 or not len(t):
        return None
    tree = shapely.STRtree(shapely.points(t[:, 0], t[:, 1]))
    r = t[:, 4] / 2 + 0.2

    def under(q: np.ndarray) -> bool:
        k = tree.query(shapely.Point(q), predicate="dwithin", distance=float(r.max()))
        return bool((np.hypot(*(t[k, :2] - q).T) < r[k]).any())

    return under


def _hung(row: dict) -> bool:
    """On a wall, a wire or a ceiling: no post stands there."""
    return any(
        q in f"{row.get('lamp_mount')} {row.get('support')}" for q in ("wall", "wire", "suspended", "ceiling")
    )


def build(ctx: Context, blocked, foot: np.ndarray, water, ground, parapets=()) -> tuple[bytes, dict, dict]:
    """(furniture.json, counts, the rows by kind). `blocked`: where nothing may stand (pack/stops_load.py)."""
    gpkg = ctx.paths.build("06_roads") / "roads.gpkg"
    seats = [
        (q, fu.heading(r["direction"]), fu.kind_of(r["material"], r["backrest"]), fu.length_of(r["seats"]))
        for q, r in _points(ctx, "amenity = 'bench'")
    ]
    baskets = [q for q, _ in _points(ctx, "amenity = 'waste_basket'")]
    lit = [(q, _lamp(r)) for q, r in _points(ctx, "highway = 'street_lamp'") if not _hung(r)]
    around = np.array([q for q, *_ in [*seats, *lit]] + baskets).reshape(-1, 2)

    edges = read_layer(gpkg, "edges")
    edges = edges[~(edges["tunnel"].fillna(False) | edges["bridge"].fillna(False)).to_numpy(dtype=bool)]
    f, b = vehicle_room.lane_counts(edges)
    half = np.maximum(vehicle_room.half_lanes(f, b), edges["width_m"].fillna(0).to_numpy(dtype=float) / 2)
    street = to_scene(edges.geometry.to_numpy())
    major = np.isin(
        edges["highway"].to_numpy(), ["motorway", "trunk", "motorway_link", "trunk_link", "service"]
    )
    ways = read_layer(gpkg, "ways", columns=["highway", "drivable", "tunnel", "bridge"])
    out = ~(ways["tunnel"].fillna(False) | ways["bridge"].fillna(False)).to_numpy(dtype=bool)
    on_foot = to_scene(ways.geometry.to_numpy()[out & ways["highway"].isin(OUTDOOR).to_numpy()])
    # no bench, bin or picnic where nobody can walk (pack/reach.py): on a pond's island without a bridge;
    # lamps line streets, also those nobody walks along
    walked = to_scene(ways.geometry.to_numpy()[~ways["highway"].isin(NOT_WALKED).to_numpy()])
    reach = Reach(walked, shapely.make_valid(np.asarray(water, dtype=object)))
    lost = {}
    for key, rows_in in (("benches", seats), ("bins", baskets)):
        ok = reach.ok([q if key == "bins" else q[0] for q in rows_in])
        lost[key] = [
            np.round(q if key == "bins" else q[0]).tolist() for q, k in zip(rows_in, ok, strict=True) if not k
        ]
        rows_in[:] = [q for q, k in zip(rows_in, ok, strict=True) if k]
    on_foot = on_foot[
        reach.ok(shapely.get_coordinates(shapely.line_interpolate_point(on_foot, 0.5, normalized=True)))
    ]
    land = read_layer(
        ctx.paths.build("07_landuse") / "landuse.gpkg", "landuse", columns=["class_id", "ground"]
    )
    parks = to_scene(land[(land["class_id"] == PARK_CLASS) & land["ground"].astype(bool)].geometry.to_numpy())
    parks = shapely.union_all(shapely.make_valid(parks))
    shapely.prepare(parks)
    river = [
        w for w in shapely.get_parts(shapely.union_all(shapely.make_valid(np.asarray(water)))) if w.area > 2e4
    ]
    shore = (
        shapely.buffer(shapely.boundary(shapely.union_all(river)), RIVER_M) if river else shapely.Polygon()
    )
    shapely.prepare(shore)
    middle = shapely.line_interpolate_point(on_foot, 0.5, normalized=True)
    long = shapely.length(on_foot) >= LEAST_WAY_M
    green = on_foot[long & shapely.contains(parks, middle)]
    quay = on_foot[long & shapely.contains(shore, middle) & ~shapely.contains(parks, middle)]
    ku = read_layer(ctx.paths.build("01_boundaries") / "boundaries.gpkg", "ku")
    name = next(c for c in ("nazev", "naz_ku", "name") if c in ku)
    old = shapely.union_all(to_scene(ku.geometry.to_numpy()[ku[name].isin(OLD_TOWN).to_numpy()]))
    # (the river belongs to several cadastral areas: Charles Bridge has the old town's lanterns)
    old = shapely.convex_hull(old)
    shapely.prepare(old)
    mine = [shapely.get_coordinates(shapely.line_interpolate_point(g, np.arange(0, g.length + 5, EVERY_M)))
            for g in [*street[~major], *green, *quay]]  # fmt: skip
    room, _ = vehicle_room.load(ctx, np.vstack([around, *mine]), REACH_M)
    yard = fu.Yard(blocked.also(list(room), "body"), ground)

    look = (
        fu.Lines(foot),
        fu.Lines(np.concatenate([on_foot, street])),
        fu.Lines(np.array(river, dtype=object)),
    )
    rows, counts = {}, {"out_of_reach_x_z": lost}
    rows["benches"], counts["benches"] = fu.benches(yard, seats, np.concatenate([green, quay]), look)
    own = [r for r in rows["benches"] if r[6]]
    rows["bins"], counts["bins"] = fu.bins(yard, baskets, own)
    rows["lamps"], counts["lamps"] = fu.lamps(
        yard,
        lit,
        [(g, h + KERB_LAMP_M) for g, h in zip(street[~major], half[~major], strict=True)],
        [(g, PARK_LAMP_M) for g in [*green, *quay]],
        [(np.asarray(xz), np.asarray(h)) for _, xz, h in parapets if len(xz) > 1],
        old,
        _crowns(ctx),
    )
    bodies = shapely.get_parts(shapely.union_all(shapely.make_valid(np.asarray(water))))
    rows["play"], counts["play"] = playthings.places(yard, playthings.load(ctx), look[1], bodies, fu.noise)
    rows["picnics"], counts["picnics"] = picnics.places(yard, shapely.get_parts(parks), on_foot)
    # (what gave way a little may have come to stand over the water)
    counts["out_of_reach"] = {}
    for key in ("benches", "bins", "picnics"):
        found = rows[key]
        ok = reach.ok([r[:2] for r in found])
        counts["out_of_reach"][key] = int((~ok).sum()) + len(lost.get(key, ()))
        found[:] = [r for r, k in zip(found, ok, strict=True) if k]
    data = fu.encode(rows)
    counts["kB"] = round(len(data) / 1e3)
    return data, counts, rows


def report(ctx: Context, dest: Path | None = None) -> int:
    """`pp.py furniture`: against the area as packed last."""
    from ..terrain import load_dem
    from . import solids, stops_load
    from .peds_rules import load_water
    from .terrain_tiles import sample_dem

    out = ctx.paths.build("14_pack") / "out"
    foot = to_scene(
        read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings").geometry.to_numpy()
    )
    if not (out / "solids.json").exists():
        print("the area is not packed: run the pack first (walls and garages are left out here)")
        seg = np.zeros((0, 7))
    else:
        seg = solids.segments(json.loads((out / "solids.json").read_text(encoding="utf-8")))
    walls = [r[:4].reshape(2, 2) for r in seg[(seg[:, 6] == 1) & (seg[:, 4] >= solids.TOP_HALF_M)]]
    trees, ramps = np.zeros((0, 2)), []
    if (out / "kerbs.json").exists():
        trees = np.array(json.loads((out / "kerbs.json").read_text(encoding="utf-8"))["trees"])
        trees = trees.reshape(-1, 2) / 10
        ramps = json.loads((out / "garages.json").read_text(encoding="utf-8"))["ramps"]
    dem, water = load_dem(ctx, "dem2"), load_water(ctx)
    both = stops_load.load(ctx, out, foot, walls, trees, water, ramps)[4]
    data, counts, _ = build(ctx, both, foot, water, lambda x, z: sample_dem(dem, x, z))
    for k, v in counts.items():
        print(f"{k}: {v}")
    if dest:
        dest.write_bytes(data)
        print(f"{len(data) / 1e3:.0f} kB -> {dest}")
    return 0
