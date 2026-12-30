"""14_pack: everything the web renderer loads, in the scene frame (formats: docs/schemas.md).

Writes `out/` inside the stage directory: index.json, districts.json, codes.json, search.json.gz,
tiles/{lod}/{tx}_{tz}.bin.gz and attrs/{tx}_{tz}.json.gz. `pp publish --area A` copies `out/` to
web/public/data, so building another area never overwrites the published data by accident.
"""

from __future__ import annotations

import gzip
import hashlib
import json

import numpy as np
import pandas as pd
import shapely

from .. import landmarks, tree_kinds
from ..areas import ORIGIN_LAT, ORIGIN_LON, TILE_SIZE
from ..boundaries import area_polygon
from ..content import greens
from ..context import Context, StageReport
from ..era.build import load_curated
from ..fetch.common import ensure
from ..fetch.sources import IPR_BRIDGES_3D
from ..io import read_layer, write_json
from ..landuse import CLASS_ID
from ..pack import (
    alignment,
    drawn_ground,
    dtm_ground,
    evenness,
    facade_pack,
    furniture_load,
    meta,
    path_edges,
    path_level,
    path_slabs,
    sim_pack,
    slopes,
    stage_globals,
    stage_lines,
    staircase_load,
    steps,
    street_trees,
    vehicle_room,
    water,
    water_level,
    wet_trees,
)
from ..pack import buildings_pack as bp
from ..pack import lines as ln
from ..pack.aside import fork_map
from ..pack.classes import USE_CLASSES, use_classes
from ..pack.frame import scene_to_krovak, to_scene
from ..pack.ground import MEADOW, MEADOW_TAGS, Layer, split_forms
from ..pack.stage_globals import write_bytes as _write_bytes
from ..pack.stage_lines import TILE_BUFFER
from ..pack.terrain_tiles import tile_terrain
from ..pack.tiles import LODS, Inputs, build_tile, near_water, tiles_for_area
from ..terrain import load_dem

STAGE = "14_pack"
DEPENDS = [
    "01_boundaries",
    "02_terrain",
    "03_buildings",
    "04_era_classify",
    "05_facade_params",
    "06_roads",
    "07_landuse",
    "08_pois",
    "09_population",
    "10_transit",
    "11_demand_assignment",
    "12_flood",
    "13_use",
    "16_plots",  # (what lies on the plots: pack/dtm_ground.py)
]


def fetch(ctx: Context) -> list:
    return [ensure(ctx, "ipr_bridges_3d", IPR_BRIDGES_3D)]


LOD_DISTANCES = [1500, 6000]
INITIAL_BUDGET = 20 * 1024 * 1024
TOTAL_BUDGET = 250 * 1024 * 1024
ATTRIBUTION = [
    "© OpenStreetMap contributors (ODbL)",
    "data base © IPR Praha (CC BY 4.0)",
    "ČÚZK: RÚIAN, DMR 5G (CC BY 4.0)",
    "ČSÚ: SLDB 2021",
]
START = {"x": 0.0, "z": 0.0, "distance": 1400.0, "heading": 250.0, "pitch": 38.0}  # Old Town Square


def _initial_tiles(infos: list[dict]) -> int:
    """Bytes the default view loads: LOD by distance from the start target, like the renderer."""
    total = 0
    for t in infos:
        cx, cz = (t["tx"] + 0.5) * TILE_SIZE, (t["tz"] + 0.5) * TILE_SIZE
        d = max(np.hypot(cx - START["x"], cz - START["z"]) - TILE_SIZE / 2, 0)
        lod = 0 if d < LOD_DISTANCES[0] else 1 if d < LOD_DISTANCES[1] else 2
        total += t["bytes"][lod]
    return total


def run(ctx: Context) -> StageReport:
    out = ctx.out(STAGE) / "out"
    out.mkdir(parents=True, exist_ok=True)
    rep = StageReport()
    dem = load_dem(ctx, "dem2")

    bgpkg = ctx.paths.build("03_buildings") / "buildings.gpkg"
    bld = read_layer(bgpkg, "buildings")
    faces = read_layer(bgpkg, "roof_faces")
    pop = pd.read_csv(
        ctx.paths.build("09_population") / "population.csv", dtype={"zsj_kod": str, "momc_kod": str}
    )
    prep = bp.prepare(bld, faces, pop, dem)
    era = pd.read_csv(ctx.paths.build("04_era_classify") / "era.csv")
    bld = bld.merge(
        era.drop(columns=["ku", "floors", "footprint_m2", "roof_shape"]), on="building_id", how="left"
    )
    bld["what"] = meta.what_it_is(ctx.paths.build("13_use") / "use.csv", bld["building_id"])
    ctx.log.info(
        "[%s] %s: %d buildings, %d roof faces prepared", ctx.area.name, STAGE, len(prep.b), len(prep.faces)
    )

    lgpkg = ctx.paths.build("07_landuse") / "landuse.gpkg"
    ipr = read_layer(lgpkg, "landuse")
    ipr, over = split_forms(ipr)
    osm = read_layer(lgpkg, "osm_landuse")
    ipr_scene = to_scene(ipr.geometry.to_numpy())
    osm_scene = to_scene(osm.geometry.to_numpy())
    wb = water.bodies(
        ipr_scene[ipr["class_id"].to_numpy() == water.WATER_CLASS],
        osm_scene[osm["class_id"].to_numpy() == water.WATER_CLASS],
    )
    wb = water.without_fountains(wb, greens.fountain_shapes(ctx))
    tr = meta.scene_frame(read_layer(lgpkg, "trees"))
    dry = ipr_scene[(ipr["class_id"].to_numpy() != water.WATER_CLASS) & ipr["ground"].to_numpy(dtype=bool)]
    isles = wet_trees.islets(
        wb, dry, shapely.get_coordinates(tr.geometry), tr["crown_m"].to_numpy(dtype=float)
    )
    rep.counts["islets_with_trees"] = [len(isles), round(float(shapely.area(isles).sum()))]
    wb = wet_trees.with_islets(wb, isles, water.MIN_M2)
    pieces = water.split_by_tiles(wb, dem)

    pk = stage_lines.build(ctx, rep, out, dem, prep, era, wb, pieces)
    ways, lines, profiles, bh, th = pk.ways, pk.lines, pk.profiles, pk.bh, pk.th
    step_list, per_lod, gates_doc, notable_rows, dem_at = (
        pk.step_list,
        pk.per_lod,
        pk.gates_doc,
        pk.notable_rows,
        pk.dem_at,
    )

    area_scene = to_scene(np.array([area_polygon(ctx)], dtype=object))[0]
    tiles = tiles_for_area(area_scene, TILE_BUFFER)
    keyed = list(zip(prep.b["tx"], prep.b["tz"], strict=True))
    rows_by_tile: dict[tuple[int, int], list[int]] = {}
    for i, k in enumerate(keyed):
        rows_by_tile.setdefault((int(k[0]), int(k[1])), []).append(i)
    missing = set(rows_by_tile) - set(tiles)
    if missing:
        raise RuntimeError(f"buildings fall in tiles outside the packed set: {sorted(missing)[:5]}")
    inp = Inputs(
        dem,
        prep,
        Layer(ipr_scene, ipr["class_id"].to_numpy()),
        Layer(osm_scene, osm["class_id"].to_numpy()),
        pieces,
        per_lod,
        {k: np.array(v, dtype=np.int64) for k, v in rows_by_tile.items()},
    )
    inp.profiles = profiles
    inp.over = Layer(to_scene(over.geometry.to_numpy()), over["class_id"].to_numpy())
    inp.terrace = steps.terrace_of(step_list, profiles)
    dry = fork_map(
        lambda t: tile_terrain(dem, *t, 0, [], profiles, inp.terrace), [t for t in tiles if pieces.get(t)]
    )
    bare = drawn_ground.DrawnGround(
        dict(zip([t for t in tiles if pieces.get(t)], dry, strict=True)),
        [shapely.LineString(st.xz) for st in step_list],
    )
    inp.water, rep.counts["water_levels"] = water_level.settle(pieces, wb, dem, bare.at)
    pieces = inp.water
    rep.counts["water_floating"] = water_level.floating(pieces, bare.at)[:20]
    # LOD 0 drawn ground once; wall bottoms settle onto it (cuttings and terraces under corners)
    grounds = fork_map(lambda t: tile_terrain(dem, *t, 0, near_water(inp, *t), profiles, inp.terrace), tiles)
    inp.ground0 = dict(zip(tiles, grounds, strict=True))
    drawn_now = drawn_ground.DrawnGround(inp.ground0, [shapely.LineString(st.xz) for st in step_list])
    # single corners of the ground off the ways over them, beside walls (pack/path_level.py)
    slabs, rep.counts["ways_beside_walls"] = path_level.settle(
        profiles, drawn_now, [shapely.LineString(st.xz) for st in step_list], lines
    )
    path_slabs.add_to_tiles(per_lod[0], slabs, lines)
    rep.counts["wall_bottom_settled"] = drawn_ground.settle(prep.b, drawn_now, bp.SKIRT_M)
    # streets and tracks that ride humps or step where they meet (tests/test_data_ground.py)
    rep.counts["street_evenness"] = evenness.report(
        profiles, lines["cls"].to_numpy()[profiles.row], drawn_now.at
    )
    Q = profiles.paths
    rep.counts["path_evenness"] = evenness.paths_report(
        profiles, Q, lines["cls"].to_numpy()[Q.row], path_level.STAIRS, drawn_now.at
    )
    # real steps where there are staircases (pack/staircases.py)
    prints = to_scene(bld.geometry.to_numpy())
    steps_built, rep.counts["staircases"] = staircase_load.into_tiles(
        ctx,
        per_lod[0],
        lines,
        prints,
        [shapely.LineString(st.xz) for st in step_list],
        drawn_now.at,
        ln.deck_height(lines, bh, dem),
    )
    vine = (osm["tag"] == "landuse=vineyard").to_numpy() if "tag" in osm else np.zeros(len(osm), bool)
    inp.vineyards = Layer(osm_scene[vine], np.full(int(vine.sum()), 32)) if vine.any() else None
    rep.counts["vineyards"] = int(vine.sum())
    left = osm["tag"].isin(MEADOW_TAGS).to_numpy() if "tag" in osm else np.zeros(len(osm), bool)
    inp.meadows = Layer(osm_scene[left], np.full(int(left.sum()), MEADOW)) if left.any() else None
    rep.counts["meadows"] = int(left.sum())
    inp.paths = tuple(Layer(g, np.ones(len(g), np.uint8)) for g in path_edges.ribbons(lines))
    ctx.log.info("pack: ground of the plots")
    known = dtm_ground.shapes(ctx)
    inp.plots = Layer(*known[:2]) if known else None
    inp.yards = Layer(*known[2:]) if known and len(known[2]) else None
    rep.counts["plot_surfaces"] = len(known[0]) if known else 0
    # steep unbuilt ground inside building plots is an overgrown garden slope, no paving (pack/slopes.py)
    green = slopes.patches(ipr_scene, ipr["class_id"].to_numpy(), dem, prints)
    inp.slopes = Layer(green, np.full(len(green), CLASS_ID["garden"])) if len(green) else None
    rep.counts["overgrown_slopes"] = [len(green), round(float(shapely.area(green).sum()))]
    check = [t for t in [(0, 0), (0, 1), (-1, 0), (1, 0), (1, 1), (0, -1)] if t in set(tiles)]
    rep.counts["ground_alignment"] = alignment.offsets(check, inp.ipr, inp.osm, lines)

    # landmarks: own parametric models replace or clip the generic massing (pack/landmarks.py)
    lm_json, lm_flags, lm_owner = landmarks.build(
        load_curated("landmark_models"),
        prep.b,
        notable_rows,
        dem_at,
        ln.deck_height(lines, bh, dem),
        (prep.faces, prep.face_start),
        ln.deck_snapper(lines, bh, dem),
    )
    prep.b["flags"] = prep.b["flags"].to_numpy() | lm_flags
    # the mapped roofs end at the models' walls (landmarks/cut.py); then every landmark is measured for
    # holes, left-over towers and doubled parts (landmarks/audit.py; tests/test_data_landmarks.py)
    measured = (prep.faces, prep.face_start)
    rep.counts["landmark_roofs_cut"] = landmarks.cut_clipped(prep, lm_json)
    rep.counts["landmark_audit"] = landmarks.audit(
        lm_json, prep.b["building_id"].to_numpy(), measured, (prep.faces, prep.face_start)
    )
    rep.counts["landmarks"] = len(lm_json["landmarks"])
    # tower parts raised to the IPR body inside their outline (they would have sunk into it)
    rep.counts["landmark_parts_raised_to_ipr"] = lm_json.pop("lowerThanIpr")
    rep.counts["landmark_parts_left_to_ipr"] = lm_json.pop("keptIpr")
    # tower parts moved onto the IPR model's own tower (OSM points a few metres off it)
    rep.counts["landmark_parts_snapped_to_ipr"] = lm_json.pop("snappedToIpr")
    # keep_heights records: sourced heights kept, the taller IPR body inside the plan clipped instead
    rep.counts["landmark_parts_kept_heights"] = lm_json.pop("keptHeights")
    # fit_ipr parts moved onto the IPR model's round tower and sized to it: [dx, dz, old w, new w, roundness]
    rep.counts["landmark_parts_fitted_to_ipr"] = lm_json.pop("fittedToIpr")
    rep.counts["landmark_parts_on_roof"] = lm_json.pop("onRoof")
    rep.counts["landmark_decks"] = lm_json.pop("decks")
    rep.counts["landmark_stairs"] = [
        [lm["id"], *(q[k] for k in ("x", "z", "az", "y0", "bodyTop"))]
        for lm in lm_json["landmarks"]
        for q in lm["parts"]
        if q.get("type") == "stairs"
    ]
    # galleries moved onto the IPR corner turrets, and pointed IPR roofs still standing at a tower part
    rep.counts["landmark_turrets_fitted_to_ipr"] = lm_json.pop("turretFits")
    rep.counts["landmark_towers_fitted_to_ipr"] = lm_json.pop("towerFits")
    rep.counts["landmark_ipr_tops_beside_parts"] = lm_json.pop("iprBeside")
    # composed fronts moved out over a mapped wall that stood in front of them, and those still behind one
    rep.counts["landmark_fronts_moved_out"] = lm_json.pop("movedOut")
    rep.counts["landmark_fronts_behind_walls"] = lm_json.pop("behindWalls")
    painted = lm_json.pop("painted")
    rep.counts["landmark_bodies_painted"] = len(painted)
    rep.counts["landmark_hidden_buildings"] = int(((lm_flags & landmarks.FLAG_LM_HIDE) > 0).sum())
    rep.counts["landmark_clipped_buildings"] = int(((lm_flags & landmarks.FLAG_LM_CLIP) > 0).sum())

    inp.facade = facade_pack.records(prep.b, era)
    fdir = ctx.paths.build("05_facade_params")
    fac = pd.read_csv(fdir / "facade.csv")
    for key in ("wall", "trim"):  # bodies with composed fronts: one colour with them
        own = fac["building_id"].map({bid: c.get(key) for bid, c in painted.items()})
        fac[key] = own.where(own.notna(), fac[key])
    facade_pack.fill_params(inp.facade, prep.b, fac)
    edges = pd.read_csv(fdir / "edges.csv")
    for a in ("0", "1"):
        pts = to_scene(shapely.points(edges[f"x{a}"].to_numpy(), edges[f"y{a}"].to_numpy()))
        edges[f"sx{a}"], edges[f"sz{a}"] = shapely.get_x(pts), shapely.get_y(pts)
    inp.edges = facade_pack.EdgeLookup(edges, fac)
    # no tree stands in a tunnel portal's cutting or on its headwall (pack/portals.py)
    if profiles.portals and len(tr):
        from ..pack.portals import footprint

        clear = shapely.contains(footprint(profiles.portals), tr.geometry.to_numpy())
        rep.counts["trees_cleared_at_portals"] = int(clear.sum())
        tr = tr[~clear]
    rep.counts["portals"] = len(profiles.portals or [])
    if len(tr):
        tx_, tz_ = (
            np.floor(shapely.get_x(tr.geometry.to_numpy()) / TILE_SIZE).astype(int),
            np.floor(shapely.get_y(tr.geometry.to_numpy()) / TILE_SIZE).astype(int),
        )
        guessed = ~tr["kind_known"].to_numpy(dtype=bool) | tr["estimate"].to_numpy(dtype=bool)
        flags = tr["kind"].to_numpy(dtype=int) | np.where(guessed, tree_kinds.ESTIMATED, 0)
        arr = np.column_stack(
            [
                shapely.get_x(tr.geometry.to_numpy()),
                shapely.get_y(tr.geometry.to_numpy()),
                tr["height_m"],
                flags,
                tr["crown_m"],
            ]
        )
        width = pd.to_numeric(ways["width_m"], errors="coerce").fillna(2.0).to_numpy()
        drawn = shapely.buffer(ways.geometry.to_numpy(), width / 2)
        more = slopes.bushes(green, prints, drawn, shapely.points(arr[:, 0], arr[:, 1]))
        rep.counts["bushes_on_slopes"] = len(more)
        arr = np.concatenate([arr, more])
        arr, rep.counts["trees_cleared_at_works"] = landmarks.works.clear_trees(arr, lm_json["landmarks"])
        # no trunk stands where a body passes, no crown hangs into a lorry (pack/street_trees.py)
        ctx.log.info("pack: trees and the vehicles' room")
        room, rep.counts["vehicle_room"] = vehicle_room.load(ctx, arr[:, :2])
        keep_off = np.concatenate([street_trees.others(ctx, prints), steps_built.room])
        arr, rep.counts["street_trees"] = street_trees.settle(arr, room, prints, keep_off)
        arr, rep.counts["trees_at_lamps"] = street_trees.clear_lamps(arr, furniture_load.mapped_lamps(ctx))
        arr, rep.counts["trees_in_water"] = wet_trees.clear(arr, wb)
        np.save(out.parent / "trees.npy", arr)  # as they stand, for the fairs and film sets
        tx_, tz_ = (np.floor(arr[:, k] / TILE_SIZE).astype(int) for k in (0, 1))
        inp.trees = {}
        for key in set(zip(tx_.tolist(), tz_.tolist(), strict=True)):
            sel = (tx_ == key[0]) & (tz_ == key[1])
            inp.trees[key] = arr[sel]

    pois = meta.scene_frame(read_layer(ctx.paths.build("08_pois") / "pois.gpkg", "pois"))
    # an unnamed building takes the name of the place mapped as an area in it (a mall, a school)
    named = bld.copy()
    if "name" in named:
        area_names = named["building_id"].map(meta.area_poi_names(pois))
        named["name"] = named["name"].where(named["name"].notna(), area_names)
        # … else the name of its only named public place (a town hall, a museum, a school)
        sole = named["building_id"].map(meta.sole_place_names(pois))
        rep.counts["named_from_sole_place"] = int((named["name"].isna() & sole.notna()).sum())
        named["name"] = named["name"].where(named["name"].notna(), sole)
    named["landmark_id"] = named["building_id"].map(lm_owner)
    # the use from all that is known: the registry, OSM, flats, the places inside (pack/classes.py)
    unknown_before = int((prep.b["use_class"] == 0).sum())
    uses, sights = use_classes(bld, pois)
    by_id = pd.Series(np.arange(len(bld)), index=bld["building_id"].to_numpy())
    rows = by_id.loc[prep.b["building_id"].to_numpy()].to_numpy()
    filled, sights = uses[rows], sights[rows]
    prep.b["use_class"] = filled
    rep.counts["use_by_class"] = {n: int((filled == c).sum()) for c, n in USE_CLASSES.items()}
    rep.counts["use_unknown_before_after"] = [unknown_before, int((filled == 0).sum())]
    if "name" in named:
        nm = named.set_index("building_id")["name"]
        found = [
            str(nm.get(int(b))) for b in prep.b["building_id"].to_numpy()[sights] if pd.notna(nm.get(int(b)))
        ]
        rep.counts["use_from_sights"] = int(sights.sum())
        rep.counts["use_from_sights_named"] = sorted(set(found))[:80]
    attr_rows = meta.attrs_rows(named, pop, meta.pois_by_building(pois))
    pas, inp.doors = stage_globals.doors(ctx, rep, dem, prep, ways, lines, lm_json)
    infos = []
    hashes = hashlib.sha256()
    ids_all = prep.b["building_id"].to_numpy()

    def pack(tile: tuple[int, int]) -> tuple:
        tx, tz = tile
        before = inp.doors.fate.copy(), inp.doors.R.copy()
        files, info = build_tile(inp, tx, tz)
        wrote = [
            _write_bytes(out / "tiles" / str(lod) / f"{tx}_{tz}.bin.gz", data) for lod, data in files.items()
        ]
        ids = ids_all[inp.rows_by_tile.get(tile, np.empty(0, np.int64))]
        attrs = meta.attrs_file([attr_rows[int(b)] for b in ids])
        info["attrBytes"] = len(attrs)
        wrote.append(_write_bytes(out / "attrs" / f"{tx}_{tz}.json.gz", attrs))
        return info, wrote, inp.doors.changed(before)

    for (tx, tz), (info, wrote, settled) in zip(tiles, fork_map(pack, tiles), strict=True):
        inp.doors.take(settled)
        hashes.update("".join(wrote).encode())
        infos.append(info)
        ctx.log.info(
            "[%s] tile %d,%d: %s bytes, %s buildings", ctx.area.name, tx, tz, info["bytes"], info["buildings"]
        )

    # globals ------------------------------------------------------------------------------------
    search = stage_globals.write(
        ctx,
        rep,
        out,
        dem,
        prep,
        area_scene,
        wb,
        ways,
        pois,
        lines,
        profiles,
        lm_json,
        gates_doc,
        pas,
        inp.doors,
    )

    sim_globals = sim_pack.write(
        ctx,
        out,
        lines,
        bh,
        th,
        dem,
        rep,
        prep.b["fp"].to_numpy(),
        profiles.portals if profiles else None,
        # every wall, a portal's headwall too: a car parked beside one stood on its top (user 2026-12-09)
        [st.xz for st in step_list],
        profiles,
        drawn_now.at,
        (step_list, pk.parapets),
        np.concatenate([t[:, :2] for t in inp.trees.values()]) if inp.trees else None,
        slabs,
        lm_json["landmarks"],
        steps_built,
        per_lod[0],
        inp.doors.openings,
    )  # network + transit (pack/sim_pack.py)

    minx, minz, maxx, maxz = shapely.bounds(area_scene)
    e0, n0 = scene_to_krovak(np.array([0.0]), np.array([0.0]))
    index = {
        "version": 1,
        "format": 1,
        "area": ctx.area.name,
        "origin": {
            "lat": ORIGIN_LAT,
            "lon": ORIGIN_LON,
            "epsg5514": [round(float(e0[0]), 2), round(float(n0[0]), 2)],
        },
        "tileSize": TILE_SIZE,
        "lodDistances": LOD_DISTANCES,
        "bounds": {
            "minX": round(minx, 1),
            "minZ": round(minz, 1),
            "maxX": round(maxx, 1),
            "maxZ": round(maxz, 1),
        },
        "elevation": {
            "min": min(t["groundMinY"] for t in infos),
            "max": max(t["maxY"] for t in infos),
        },
        "start": START,
        "tiles": infos,
        "tilePath": "tiles/{lod}/{tx}_{tz}.bin.gz",
        "attrPath": "attrs/{tx}_{tz}.json.gz",
        "globals": {
            "districts": "districts.json",
            "codes": "codes.json",
            "search": "search.json.gz",
            "landmarks": "landmarks.json",
            "wallGates": "wallGates.json",
            "entrances": "entrances.json",
            "portals": "portals.json",
            "passages": "passages.json",
            **sim_globals,
        },
        "attribution": ATTRIBUTION,
        "content": hashes.hexdigest()[:16],
    }
    rep.outputs["index.json"] = write_json(index, out / "index.json")
    rep.outputs["tiles"] = hashes.hexdigest()[:16]

    by_lod = [sum(t["bytes"][lod] for t in infos) for lod in LODS]
    globals_bytes = sum((out / f).stat().st_size for f in ("index.json", "districts.json", "codes.json"))
    total = sum(by_lod) + sum(t["attrBytes"] for t in infos) + globals_bytes + len(search)
    initial = _initial_tiles(infos) + globals_bytes
    packed0 = sum(t["buildings"][0] for t in infos)
    if packed0 != len(prep.b):
        raise RuntimeError(f"LOD0 packs {packed0} buildings, expected {len(prep.b)}")
    if initial > INITIAL_BUDGET or total > TOTAL_BUDGET:
        ctx.warn(f"size budget exceeded: initial {initial / 1e6:.1f} MB, total {total / 1e6:.1f} MB")
    rep.counts |= {
        "tiles": len(tiles),
        "buildings_lod": [sum(t["buildings"][lod] for t in infos) for lod in LODS],
        "roof_faces": len(prep.faces),
        "lines_lod": [sum(len(v) for v in per_lod[lod].values()) for lod in LODS],
        "bridge_groups": len(bh.ends),
        "trees": len(tr),
        "water_bodies": len(wb),
        "water_pieces": sum(len(v) for v in pieces.values()),
        "water_levels_m": sorted({round(lv, 1) for v in pieces.values() for g, lv in v if g.area > 20000}),
        "search_entries": len(json.loads(gzip.decompress(search))["entries"]),
        "bytes_by_lod": by_lod,
        "bytes_attrs": sum(t["attrBytes"] for t in infos),
        "bytes_total": total,
        "bytes_initial_estimate": initial,
    }
    return rep


def stats(ctx: Context) -> list[str]:
    p = ctx.paths.build(STAGE) / "out" / "index.json"
    if not p.exists():
        return []
    idx = json.loads(p.read_text(encoding="utf-8"))
    by_lod = [sum(t["bytes"][lod] for t in idx["tiles"]) for lod in LODS]
    return [
        "SIZE  " + " · ".join(f"LOD{lod} {b / 1e6:.1f} MB" for lod, b in zip(LODS, by_lod, strict=True)),
        f"BUDGET initial ≤ {INITIAL_BUDGET / 2**20:.0f} MiB, total ≤ {TOTAL_BUDGET / 2**20:.0f} MiB",
    ]
