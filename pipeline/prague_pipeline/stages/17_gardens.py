"""17_gardens: fences, gates, drives, paths and garden things round the houses, in squares for the renderer.

Real first (technical map, cadastre, OSM ways), generated only where they have nothing; every row says which.
Everything generated hangs on the plot's number, so it is the same at every build. Needs no new 14_pack.
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import shapely

from ..boundaries import area_bbox
from ..context import Context, StageReport
from ..era.build import load_curated
from ..gardens import (
    access,
    cells,
    colony,
    drives,
    fences,
    furnish,
    lanes,
    shrubs,
    sources,
    surfaces,
    zoo_ground,
)
from ..gardens import plots as pl
from ..gardens import things as th
from ..io import read_layer, write_csv
from ..landmarks import works
from ..pack.footbridges import MAX_LEN_M
from ..pack.frame import scene_to_krovak, to_scene
from ..pack.walls import DTM_NEAR_M, read_walls
from ..terrain import load_dem

STAGE = "17_gardens"
DEPENDS = ["01_boundaries", "02_terrain", "03_buildings", "04_era_classify", "06_roads", "07_landuse",
           "08_pois", "14_pack", "15_content", "16_plots"]  # fmt: skip
FENCE, ENTRY, WALL, RAILING, WALL_EDGE = 1, 2, 3, 4, 5  # fetch/dtm.py
BRIDGE_ROOM_M = 2.8  # from the middle of a small footbridge to past its mapped railings
ROAD, PAVEMENT, CYCLE, PARKING, RAMP = 20, 21, 22, 23, 26
STREET_KINDS = (ROAD, PAVEMENT, CYCLE, PARKING, RAMP)
ALLOTMENTS = 20
PUBLIC_POIS = (2, 3, 5, 6, 7, 8, 11, 12)  # pois.py: schools, health, police ... worship, culture
OLD_YEAR = 1949
ANCIENT = ("E01", "E02", "E03", "E04")
PATH_HALF_M = 0.9
RAIL_HALF_M = 1.9


def houses(ctx: Context) -> pd.DataFrame:
    b = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings")
    b = b[~(b.geometry.is_empty | b.geometry.isna())]
    era = pd.read_csv(ctx.paths.build("04_era_classify") / "era.csv")
    b = b.merge(era[["building_id", "era", "party_share"]], on="building_id", how="left")
    b["party"] = b["party_share"].fillna(0.0)
    b["old"] = (b["completion_year"].fillna(9999) <= OLD_YEAR) | b["era"].isin(
        [f"E{i:02d}" for i in range(1, 10)]
    )
    b["ancient"] = b["era"].isin(ANCIENT)
    b["flats"] = b["flats"].fillna(0)
    poi = read_layer(ctx.paths.build("08_pois") / "pois.gpkg", "pois")
    inside = set(poi.loc[poi["category_id"].isin(PUBLIC_POIS), "building_id"].dropna().astype("int64"))
    b["public"] = b["building_id"].isin(inside) & (b["flats"] < 3)
    return b.reset_index(drop=True)


def corridors(ctx: Context) -> tuple[np.ndarray, np.ndarray]:
    """The drawn streets and tracks, and the drawn paths, as ground they take."""
    f = ctx.paths.build("06_roads") / "roads.gpkg"
    w = read_layer(f, "ways")
    w = w[(w.geometry.geom_type == "LineString") & ~w["tunnel"].to_numpy(bool)]
    car = w["drivable"].to_numpy(bool)
    half = w["width_m"].fillna(4.0).to_numpy(float) / 2
    line = to_scene(w.geometry.to_numpy())
    r = read_layer(f, "rail")
    r = to_scene(r.geometry[~r["tunnel"].to_numpy(bool)].to_numpy())
    road = shapely.buffer(line[car], half[car], cap_style="flat", quad_segs=2)
    path = shapely.buffer(line[~car], np.minimum(half[~car], PATH_HALF_M), cap_style="flat", quad_segs=2)
    return np.concatenate([road, shapely.buffer(r, RAIL_HALF_M, cap_style="flat", quad_segs=2)]), path


def footbridges(ctx: Context) -> np.ndarray:
    """The room of the small footbridges with the railings the map has beside them."""
    w = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "ways")
    w = w[w["bridge"].to_numpy(bool) & ~w["drivable"].to_numpy(bool)]
    line = to_scene(w.geometry[w.geometry.geom_type == "LineString"].to_numpy())
    line = line[shapely.length(line) <= MAX_LEN_M]
    return shapely.buffer(line, BRIDGE_ROOM_M, quad_segs=2)


def zebras(ctx: Context) -> np.ndarray:
    w = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "ways")
    return to_scene(w.geometry[w["crossing_kind"] > 0].to_numpy())


def mapped_doors(ctx: Context, geoms: np.ndarray) -> dict[int, np.ndarray]:
    """The mapped main entrance of a house (14_pack entrances.json), by its row."""
    f = ctx.paths.build("14_pack") / "out" / "entrances.json"
    rows = [r for r in json.loads(f.read_text(encoding="utf-8"))["entrances"] if r[5] in (0, 1)]
    if not rows:
        return {}
    xy = np.array(rows, dtype=float)[:, :2]
    i, h = shapely.STRtree(geoms).query(shapely.points(xy), predicate="dwithin", distance=0.5)
    out: dict[int, np.ndarray] = {}
    for a, b in zip(i, h, strict=True):
        if int(b) not in out or rows[a][5] == 0:
            out[int(b)] = xy[a]
    return out


def steepness(ctx: Context, ground: np.ndarray) -> np.ndarray:
    """Rise per metre of each property, from its corners."""
    dem = load_dem(ctx, "dem2")
    b = shapely.bounds(ground)
    x, z = b[:, [0, 2, 0, 2]], b[:, [1, 1, 3, 3]]
    e, n = scene_to_krovak(x.ravel(), z.ravel())
    h = np.asarray(dem.sample(e, n)).reshape(x.shape)
    across = np.hypot(b[:, 2] - b[:, 0], b[:, 3] - b[:, 1])
    rise = (np.nanmax(h, axis=1) - np.nanmin(h, axis=1)) / np.maximum(across, 5.0)
    return np.nan_to_num(rise)


def run(ctx: Context) -> StageReport:
    rep = StageReport()
    f = ctx.paths.build("16_plots") / "plots.gpkg"
    lines, polys, plots = (read_layer(f, k) for k in ("lines", "areas", "plots"))
    lg, ag, pg = (d.geometry.to_numpy() for d in (lines, polys, plots))
    lk, ls, ak, asub = (v.to_numpy() for v in (lines["kind"], lines["sub"], polys["kind"], polys["sub"]))
    b = houses(ctx)
    hg = sources.scene(b.geometry)
    use = read_layer(ctx.paths.build("07_landuse") / "landuse.gpkg", "landuse")
    allot = sources.scene(use.geometry[use["class_id"] == ALLOTMENTS])
    streets = ag[np.isin(ak, STREET_KINDS)]
    road, path = corridors(ctx)
    ctx.log.info("gardens: %d plots, %d houses, %d lines, %d areas", len(plots), len(b), len(lg), len(ag))

    solid = lg[np.isin(lk, (FENCE, WALL))]
    hut = colony.huts(hg, b["footprint_m2"].to_numpy(float), allot)
    before = len(plots)
    plots, pg = colony.share_out(plots, pg, hg[hut])
    more = len(plots) - before
    ctx.log.info("gardens: %d huts in %d colonies, %d more plots shared out", hut.sum(), len(allot), more)
    p = pl.build(plots, pg, b, hg, solid, streets, hut)
    n = pl.known(p, load_curated("gardens"), fences.STYLES)
    ctx.log.info("gardens: %d properties, %d with a curated fence", len(p.ground), n)

    # what a fence may not cross
    away = np.concatenate([shapely.buffer(hg, fences.HOUSE_M, quad_segs=1, join_style="mitre"), road, path])
    entries, entry_of = access.car_gates(lg[lk == ENTRY], p, hg)
    gate_ground = shapely.buffer(entries, 0.25, cap_style="flat", quad_segs=1)
    runs = fences.Runs()
    fence, of = fences.cut_away(lg[lk == FENCE], np.concatenate([away, gate_ground]))
    fences.dress(fence, ls[lk == FENCE][of], True, p, streets, runs)
    # walls: not again where a fence stands on one, and one line of the two edges of a wall
    near = shapely.buffer(fence, fences.SAME_M, quad_segs=1)
    # (nor beside the walls that stand in the tiles)
    tall = read_walls(ctx, area_bbox(ctx))["geometry"].to_numpy()
    near = np.concatenate([near, shapely.buffer(tall, DTM_NEAR_M, quad_segs=1)])
    wall, _ = fences.cut_away(lg[lk == WALL], np.concatenate([away, gate_ground, near]))
    fences.dress(wall, np.full(len(wall), 4), True, p, streets, runs)
    # (nor on a small footbridge: it is drawn with railings of its own, pack/footbridges.py)
    rail, _ = fences.cut_away(lg[lk == RAILING], np.concatenate([hg, road, near]))
    whole = shapely.length(rail).sum()
    rail, _ = fences.cut_away(rail, footbridges(ctx))
    rep.counts["railings_at_footbridges_m"] = round(float(whole - shapely.length(rail).sum()))
    for g in rail:
        runs.add(g, fences.RAIL, fences.HEIGHT[fences.RAIL], 0, True, -1)

    paved = np.isin(ak, (surfaces.PAVED, surfaces.YARD, surfaces.TERRACE_MAP))
    pav = ag[paved]
    # streets: to the edges the map gives them; what of them lies inside a property is its drive or path
    st_row = np.flatnonzero(np.isin(ak, (surfaces.ROAD_MAP, surfaces.PAVEMENT_MAP)))
    st, si, own = surfaces.split(ag[st_row], p.ground)
    st, k = surfaces.carve(st, np.concatenate([hg, road, path]))
    si, own = si[k], own[k]
    pav = np.concatenate([pav, st[own]])
    have = np.concatenate([fence, wall, entries])
    street = np.concatenate([st[~own], ag[np.isin(ak, (CYCLE, PARKING, RAMP))]])
    stop = np.concatenate([away, gate_ground, shapely.buffer(pav, 0.05), shapely.buffer(street, -0.1)])
    gen = fences.missing(p, have, stop, street)
    fences.dress(gen, np.full(len(gen), 99), False, p, streets, runs)
    ctx.log.info("gardens: %d fences and walls, %d generated", len(fence) + len(wall), len(gen))

    has_gate = np.zeros(len(p.ground), bool)
    has_gate[entry_of] = True
    ways, n_access = access.wickets(runs, p, hg, mapped_doors(ctx, hg), pav, has_gate)
    drive, cars, n_drives = drives.drives(entries, entry_of, p, hg, pav)
    n_access |= n_drives
    for g, who in zip(entries, entry_of, strict=True):
        style, h, tone = fences.look(int(who), p, True)
        runs.add(g, style + fences.GATE, h, tone, True, int(who))
    lived_in = np.flatnonzero(np.isin(p.kind, (*pl.HOME_TYPES, pl.HUT, pl.INSTITUTION)))
    closed = access.shut(p, runs, hg, lived_in)
    n_access["shut_before"] = len(closed)
    n_access["let_in"] = access.let_in(p, runs, closed, np.concatenate([streets, road, path]))
    n_access["shut"] = len(access.shut(p, runs, hg, lived_in))

    courts = [(g, surfaces.tennis(g)) for g in shapely.get_parts(ag[ak == surfaces.PITCH])]
    courts = [(g, *t) for g, t in courts if t]
    for _, _, net in courts:
        runs.add(net, fences.MESH, 1.0, 0, False, -1)

    zoo = zoo_ground.rings(ctx.paths.build("15_content") / "out" / "zoo.json")
    zoo_m = zoo_ground.hold_back(runs, zoo)
    out = cells.Cells(zoo)
    for k in range(len(runs.line)):
        out.run(runs.line[k], runs.style[k], runs.height[k], runs.tone[k], runs.real[k])

    # the ground
    inside = np.zeros(len(ag), bool)
    inside[np.unique(shapely.STRtree(p.ground).query(ag, predicate="intersects")[0])] = True
    want = paved | ((ak == surfaces.STAIRS) & inside) | (ak == surfaces.POOL_MAP) | (ak == surfaces.ROOFED)
    row = np.flatnonzero(want)
    pieces, i = surfaces.carve(ag[row], np.concatenate([hg, road, path]))
    streets_now, k = surfaces.in_patches(st[~own])
    walked = ak[st_row[si[~own]]][k] == surfaces.PAVEMENT_MAP
    for g, foot in zip(streets_now, walked, strict=True):
        out.area(g, surfaces.PAVEMENT if foot else surfaces.ROADWAY, 0, True)
    kerb, _ = surfaces.kerbs(streets_now[walked], ag[ak == surfaces.ROAD_MAP])
    for g in kerb:
        out.area(g, surfaces.KERB, 0, True)
    paint = lanes.painted(ctx, zebras(ctx))
    for g in paint:
        out.area(g, surfaces.LANE, 0, False)
    pieces, row = np.concatenate([pieces, st[own]]), np.concatenate([row[i], st_row[si[own]]])
    lived = np.isin(p.kind, (*pl.HOME_TYPES, pl.INSTITUTION))
    by_home = np.zeros(len(pieces), bool)
    mid = shapely.point_on_surface(pieces)
    by_home[np.unique(shapely.STRtree(p.ground[lived]).query(mid, predicate="within")[0])] = True
    count: dict[str, int] = {}
    m2: dict[str, float] = {}
    for g, k, home in zip(pieces, row, by_home, strict=True):
        c = shapely.get_coordinates(g)[0]
        r = float(fences.rnd(np.array([int(c[0] * 10) * 1_000_003 + int(c[1] * 10)]), 5)[0])
        if ak[k] == surfaces.POOL_MAP:
            kind, h = surfaces.POOL, 0.0
        elif ak[k] == surfaces.ROOFED:
            kind, h = surfaces.SHED, surfaces.SHED_H * (0.9 + 0.3 * r)
        else:
            kind, h = surfaces.material(int(ak[k]), int(asub[k]), r, g.area, bool(home)), 0.0
        out.area(g, kind, int(r * 997) % 16, True, h)
        count[surfaces.KINDS[kind]] = count.get(surfaces.KINDS[kind], 0) + 1
        m2[surfaces.KINDS[kind]] = m2.get(surfaces.KINDS[kind], 0.0) + g.area
    for g, marks, _ in courts:
        out.area(g, surfaces.CLAY, 0, True)
        for m in marks:
            out.area(m, surfaces.MARK, 0, False)
    count["clay"] = len(courts)
    count["street"] = len(streets_now)
    count["kerb"] = len(kerb)
    count["lane"] = len(paint)
    strip = np.array([g for g, _ in drive], dtype=object)
    of_way = [k for _, k in drive]
    if ways:
        walk = shapely.buffer(
            np.array([w[0] for w in ways], dtype=object),
            np.array([w[1] / 2 for w in ways]),
            cap_style="flat",
            join_style="mitre",
        )
        walk, i = surfaces.carve(walk, strip)
        strip = np.concatenate([strip, walk])
        of_way += [ways[k][2] for k in i]
    if len(strip):
        laid, i = surfaces.carve(strip, np.concatenate([hg, road, path, pav]))
        for g, k in zip(laid, i, strict=True):
            ident = int(p.ident[of_way[k]])
            r = float(fences.rnd(np.array([ident]), 6)[0])
            out.area(g, surfaces.material(surfaces.PAVED, 99, r, g.area), int(r * 997) % 16, False)

    ctx.log.info("gardens: %d surfaces, %d paths", sum(count.values()), len(ways))

    # what stands in them
    trees = read_layer(ctx.paths.build("07_landuse") / "landuse.gpkg", "trees")
    trunk = shapely.buffer(to_scene(trees.geometry.to_numpy()), furnish.TREE_M, quad_segs=2)
    walls = shapely.buffer(hg, furnish.HOUSE_GAP_M, quad_segs=1, join_style="mitre")
    solid_ground = np.concatenate([walls, road, path, shapely.buffer(pieces, 0.15), strip, trunk])
    lines = np.array(runs.line, dtype=object)
    # (nor on a street or yard, nor where a works has its basins and containers: low things, not growth)
    marks = json.loads((ctx.paths.build("14_pack") / "out" / "landmarks.json").read_text(encoding="utf-8"))
    plant = works.taken(marks["landmarks"])
    bare = np.concatenate([road, path, pieces, strip, street, plant])
    green = shrubs.real(ctx, p.ground, hg, bare, lines)
    seeds = (green[:, :2] * 10).astype(np.int64) @ np.array([1_000_003, 1])
    for (x, z, h, _), seed in zip(green, (fences.rnd(seeds, 8) * 100).astype(int), strict=True):
        out.thing(x, z, th.SHRUB, 0.0, th.shrub_var(h, int(seed)), True)
    known = np.bincount(green[:, 3].astype(int), minlength=len(p.ground))
    ctx.log.info("gardens: %d shrubs the surface model shows", len(green))
    low = shapely.buffer(shapely.points(green[:, :2]), 0.7, quad_segs=1)
    parked = [th.rect(x, z, a, (1.15, 2.5)) for x, z, a, _ in cars]
    solid_ground = np.concatenate([solid_ground, plant, low, np.array(parked, dtype=object)])
    standing: dict[str, int] = {"shrub_real": len(green), "car": len(cars)}
    for k, high in p.belts.items():
        mine = lines[(np.array(runs.front) == k) & (np.array(runs.style) < fences.GATE)]
        for x, z, h, own_no in shrubs.belt(mine, p.ground[k], solid_ground, high):
            out.thing(x, z, th.SHRUB, 0.0, th.shrub_var(h, own_no), False)
            standing["belt"] = standing.get("belt", 0) + 1
    for k, (x, z) in enumerate(p.tables):
        for what in (th.TABLE, th.PARASOL):
            out.thing(x, z, what, k * 0.7, k * 137, False)
    for x, z, a, k in cars:
        out.thing(x, z, th.CAR, a, int(fences.rnd(np.array([int(p.ident[k])]), 73)[0] * 1000), False)
    for x, z, what, a, own_no in drives.at_gates(runs, p):
        out.thing(x, z, what, a, own_no, False)
        standing[th.KINDS[what]] = standing.get(th.KINDS[what], 0) + 1
    for _, g in furnish.furnish(p, hg, solid_ground, runs, steepness(ctx, p.ground), known):
        for x, z, what, angle, var in g.things:
            out.thing(x, z, what, angle, var, False)
            standing[th.KINDS[what]] = standing.get(th.KINDS[what], 0) + 1
        for poly, kind, tone, height in g.areas:
            out.area(poly, kind, tone, False, height)
            name = surfaces.KINDS[kind] + "_generated"
            standing[name] = standing.get(name, 0) + 1

    d = ctx.out(STAGE) / "out"
    d.mkdir(parents=True, exist_ok=True)
    size = []
    for name, raw in out.files().items():
        (d / name).write_bytes(raw)
        size.append(len(raw))
    table = pd.DataFrame(
        {
            "ident": p.ident,
            "kind": [pl.TYPES[k] for k in p.kind],
            "building_id": b["building_id"].to_numpy()[p.house],
            "area_m2": shapely.area(p.ground).round(1),
            "x": shapely.get_x(shapely.centroid(p.ground)).round(1),
            "z": shapely.get_y(shapely.centroid(p.ground)).round(1),
        }
    )
    rep.outputs["properties.csv"] = write_csv(table, ctx.out(STAGE) / "properties.csv")
    km = pd.DataFrame(
        {"s": runs.style, "r": runs.real, "m": shapely.length(np.array(runs.line, dtype=object))}
    )
    named = km["s"].map(
        lambda s: fences.STYLES[s & 31] + ("_gate" if s & 32 else "_wicket" if s & 64 else "")
    )
    rep.counts = {
        "properties": table["kind"].value_counts().to_dict(),
        "fence_km_real": round(float(km.loc[km["r"], "m"].sum()) / 1000, 1),
        "fence_km_generated": round(float(km.loc[~km["r"], "m"].sum()) / 1000, 1),
        "fence_km_by_style": (km.groupby(named)["m"].sum() / 1000).round(1).to_dict(),
        "car_gates": len(entries),
        **n_access,
        "surfaces": count,
        "surface_m2": {k: round(v) for k, v in m2.items()},
        "standing": dict(sorted(standing.items())),
        "zoo_enclosures": len(zoo),
        "zoo_fence_m_left_out": round(zoo_m),
        "zoo_left_out": out.barred,
        "squares": len(size),
        "kb_total": round(sum(size) / 1000),
        "kb_largest": round(max(size, default=0) / 1000),
    }
    return rep
