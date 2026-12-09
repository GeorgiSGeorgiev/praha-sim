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

from .. import landmarks
from ..areas import ORIGIN_LAT, ORIGIN_LON, TILE_SIZE
from ..boundaries import area_bbox, area_polygon, layer
from ..context import Context, StageReport
from ..era.build import load_curated
from ..fetch.common import ensure
from ..fetch.sources import IPR_BRIDGES_3D
from ..io import read_layer, write_json
from ..pack import (
    alignment,
    bridge_lift,
    crossings,
    deck_caps,
    deck_ends,
    deck_outline,
    deck_surface,
    drawn_ground,
    extras,
    facade_pack,
    grading,
    meta,
    overpass,
    passages,
    rail_prune,
    sidewalks,
    sim_pack,
    slabs,
    steps,
    tram_join,
    underpass,
    wall_gates,
    walls,
    water,
)
from ..pack import buildings_pack as bp
from ..pack import lines as ln
from ..pack.classes import use_from_places
from ..pack.frame import scene_to_krovak, to_scene
from ..pack.ground import Layer
from ..pack.terrain_tiles import LOD_CELL, tile_terrain
from ..pack.tiles import LODS, Inputs, build_tile, near_water, tiles_for_area
from ..terrain import load_dem

WALL_CLEAR_M = 0.5  # a wall cut back for a road keeps this far from its drawn edge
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
]
TILE_BUFFER = 300.0  # metres of terrain/ground around the area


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


def _write_bytes(path, data: bytes) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return hashlib.sha256(data).hexdigest()[:16]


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
    ctx.log.info(
        "[%s] %s: %d buildings, %d roof faces prepared", ctx.area.name, STAGE, len(prep.b), len(prep.faces)
    )

    lgpkg = ctx.paths.build("07_landuse") / "landuse.gpkg"
    ipr = read_layer(lgpkg, "landuse")
    ipr = ipr[ipr["ground"].astype(bool)]
    osm = read_layer(lgpkg, "osm_landuse")
    ipr_scene = to_scene(ipr.geometry.to_numpy())
    osm_scene = to_scene(osm.geometry.to_numpy())
    wb = water.bodies(
        ipr_scene[ipr["class_id"].to_numpy() == water.WATER_CLASS],
        osm_scene[osm["class_id"].to_numpy() == water.WATER_CLASS],
    )
    pieces = water.split_by_tiles(wb, dem)

    rgpkg = ctx.paths.build("06_roads") / "roads.gpkg"
    ways = meta.scene_frame(read_layer(rgpkg, "ways"))
    rail = meta.scene_frame(read_layer(rgpkg, "rail"))
    rail, rep.counts["rail_stubs_pruned"] = rail_prune.prune_stubs(rail)
    lines, tj = tram_join.join_gaps(ln.prepare(ways, rail, dem))
    rep.counts["tram_gaps"] = tj
    # decks over cuttings a ground surface cannot hold (pack/overpass.py)
    lines, rep.counts["overpass"] = overpass.span_cuttings(lines, dem)
    lines, ext = overpass.extend_decks(lines, dem)
    rep.counts["overpass"].update(ext)
    lines, landed = overpass.land_hanging_ends(lines, dem)
    rep.counts["overpass"].update(landed)
    lines = ln.bridge_neighbours(lines)
    is_tram = (lines["kind"] == ln.KIND_RAIL) & (lines["cls"] == 2)
    tj["tram_ways_deck_dropped"] = int((is_tram & lines["deck_drop"]).sum())
    tj["tram_ways_underpass"] = int((is_tram & lines["underpass"]).sum())
    tj["tram_tunnel_ways"] = int(((lines["kind"] == ln.KIND_RAIL_TUNNEL) & (lines["cls"] == 2)).sum())
    # historic and garden walls join as line kind 4 (pack/walls.py; height in cls, thickness in width)
    wl = walls.read_walls(ctx, area_bbox(ctx, TILE_BUFFER))
    rep.counts["walls_read"] = [len(wl), int(wl["city_wall"].sum()) if len(wl) else 0]
    wl, gates_doc, wcount = extras.walls(wl, prep.b["fp"].to_numpy(), ways, dem, rail)
    rep.counts["walls"] = [len(wl), int(wl["city_wall"].sum()) if len(wl) else 0]
    # no wall stays across the drawn width of a ground road, track or path (pack/crossings.py)
    wl, wcount["across_lines_cut"] = crossings.cut_walls(wl, lines, WALL_CLEAR_M, wall_gates.MIN_PIECE_M)
    rep.counts["wall_cuts"] = wcount
    if len(wl):
        wl = wl.assign(deck_drop=False, deck_flags=0, underpass=False, layer=0)[list(lines.columns)]
        lines = pd.concat([lines, wl], ignore_index=True)
    lines, rep.counts["submerged_dropped"] = water.drop_submerged(lines, pieces, dem)
    rep.counts["bridge_decks_merged"] = int(lines["deck_drop"].sum())
    profiles = grading.profiles(lines, dem)
    rep.counts["graded_lines"] = len(profiles)
    rep.counts["profile_humps_flattened"] = profiles.humps
    rep.counts["tunnel_mouths_lowered"] = profiles.mouth_dips
    mouths = []
    for col, k in (("portal_start", 0), ("portal_end", -1)):
        for g, kind in zip(lines.loc[lines[col], "geometry"], lines.loc[lines[col], "kind"], strict=True):
            c = g.coords[k]
            mouths.append([int(kind), round(c[0]), round(c[1])])
    rep.counts["tunnel_portals"] = len(mouths)
    rep.counts["tunnel_portals_kind_x_z"] = sorted(mouths)[:60]
    rep.counts["rail_decks_widened"] = ln.close_rail_deck_gaps(lines)
    bh = ln.bridge_heights(lines, dem)
    # land ends at the foot of a quay wall take the height at its top (pack/deck_ends.py)
    rep.counts["deck_land_ends"] = deck_ends.probe_land_ends(lines, bh, dem, wb)
    # decks on IPR's 3D bridge model; Metro C hung inside the Nusle bridge (pack/deck_surface.py)
    rep.counts["deck_hung"] = deck_surface.hang_decks(lines, bh, dem)
    surf, rep.counts["ipr_bridges_3d"] = deck_surface.read_surface(
        ensure(ctx, "ipr_bridges_3d", IPR_BRIDGES_3D), area_bbox(ctx, TILE_BUFFER)
    )
    rep.counts["deck_fit"] = deck_surface.fit_decks(lines, bh, dem, surf, wb)
    # roads run straight under decks (no DTM hump) and decks clear a van over them (pack/underpass.py)
    rep.counts["underpass"] = underpass.lower_roads_under_decks(profiles, lines, bh, dem)
    # streets crossing right behind an underpass headwall lie over the tube's crown (pack/grading.py);
    # before the deck ends meet, so a deck end never stands off the street going on
    rep.counts["roads_over_underpasses"] = grading.raise_roads_over_underpasses(profiles)
    rep.counts["deck_road_clearance"] = underpass.road_clearance(profiles, lines, bh, dem)
    rep.counts["line_ends_met_slab_decks"] = grading.meet_slab_decks(profiles, lines, bh, dem)
    rep.counts["deck_ends_met"] = deck_ends.meet_deck_ends(profiles, lines, bh, dem)
    # retaining walls between ground at two levels: the terrain is cut along them (pack/steps.py)
    # footways and paths: levels for the steps, and graded where no road grades the ground
    profiles.paths = grading.profiles(lines, dem, paths=True)
    rep.counts["graded_paths"] = len(profiles.paths)
    # a pavement beside a street or track is at its level (pack/sidewalks.py)
    rep.counts["path_samples_at_street_level"] = sidewalks.follow_streets(profiles.paths, profiles)
    step_list, rep.counts["terrain_steps"] = steps.find(
        profiles,
        profiles.paths,
        steps.read_osm_walls(ctx, area_bbox(ctx, TILE_BUFFER)),
        dem,
        lines,
        getattr(profiles, "portals", None),
    )
    # each wall's planned top and foot, for the data checks (tests/test_data_walls.py); not published
    (out.parent / "steps.json").write_text(json.dumps(steps.as_json(step_list)), encoding="utf-8")
    row_of = pd.Series(np.arange(len(prep.b)), index=prep.b["building_id"].to_numpy())
    notable_rows: dict[str, list[int]] = {}
    for bid, nid in zip(era["building_id"], era["notable_id"], strict=True):
        if isinstance(nid, str) and bid in row_of.index:
            notable_rows.setdefault(nid, []).append(int(row_of[bid]))

    # IPR bodies a landmark model replaces or clips lift no deck: the deck by the 1970s station hall
    # was raised 5.5 m over the hall's IPR body, which the landmark's deck hall hides (user 2026-12-03)
    def dem_at(x: float, z: float) -> float:
        return float(grading.sample_dem(dem, np.array([x]), np.array([z]))[0])

    _, pre_flags, _ = landmarks.build(
        load_curated("landmark_models"), prep.b, notable_rows, dem_at, None, (prep.faces, prep.face_start)
    )
    by_landmark = (pre_flags & (landmarks.FLAG_LM_HIDE | landmarks.FLAG_LM_CLIP)) != 0
    rep.counts["deck_lift_skips_landmark_bodies"] = int(by_landmark.sum())

    def lift_tops() -> np.ndarray:
        return np.where(by_landmark, -np.inf, prep.b["ridge_abs"].to_numpy(dtype=float))

    # buildings under a deck stay below it (pack/deck_caps.py); a deck over a low house is raised instead
    rep.counts["deck_caps_before_lift"] = deck_caps.apply(lines, bh, dem, prep)
    # car and rail decks clear the roofs of buildings standing under them (pack/bridge_lift.py)
    rep.counts |= bridge_lift.building_lifts(lines, bh, dem, prep.b["fp"].to_numpy(), lift_tops())
    # whatever still stands within 0.6 m of the deck as drawn (a lift is tapered at the land ends)
    rep.counts["deck_caps_after_lift"] = deck_caps.apply(lines, bh, dem, prep, lifted=True)
    # a building that cannot be capped (the main-station hall) gets the deck raised over its footprint
    rep.counts["deck_clearance"] = bridge_lift.building_clearance(
        lines, bh, dem, prep.b["fp"].to_numpy(), lift_tops()
    )
    for r in rep.counts["deck_clearance"]["clearance_largest_area"]:
        r[0] = int(prep.b["building_id"].iat[r[0]])
    th = ln.tunnel_heights(lines, profiles, dem)
    rep.counts["tunnel_lines"] = int(lines["kind"].isin([ln.KIND_ROAD_TUNNEL, ln.KIND_RAIL_TUNNEL]).sum())
    # one slab under each multi-track railway bridge, filling between the track decks (pack/slabs.py)
    slab_list = slabs.slab_outlines(lines, bh, dem)
    rep.counts["deck_slab_railings_cleared"] = slabs.clear_inner_railings(lines, bh, slab_list)
    # one railing along each whole deck's outline, decks side by side at one level (pack/deck_outline.py)
    outline = deck_outline.build(lines, bh, dem, profiles)
    deck_outline.switch_off_parapets(lines, outline)
    per_lod = {lod: ln.tile_lines(lines, lod, bh, dem, th, outline) for lod in LODS}
    rep.counts["deck_outline"] = {
        "decks": len(outline.rows),
        "railing_runs": len(outline.runs),
        "railing_m": round(sum(float(np.hypot(*np.diff(x, axis=0).T).sum()) for _, x, _ in outline.runs)),
        "holes_paved": len(outline.fills),
    }
    for lod, per_tile in per_lod.items():
        deck_outline.add_to_tiles(per_tile, outline)
        slabs.add_to_tiles(per_tile, slab_list, lod)
        steps.add_to_tiles(per_tile, step_list, lod, LOD_CELL[lod])
    rep.counts["deck_slabs"] = {
        "count": len(slab_list),
        "x_z_verts": [[round(float(c)) for c in r.mean(axis=0)] + [len(r)] for _, r, _ in slab_list][:30],
    }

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
    inp.terrace = steps.Terrace(
        step_list,
        np.concatenate([profiles.geoms, profiles.paths.geoms]),
        np.concatenate([profiles.half, profiles.paths.half]),
        np.concatenate([profiles.rail, np.zeros(len(profiles.paths), dtype=bool)]),
        (
            np.concatenate([profiles.start, profiles.paths.start + len(profiles.h)]),
            np.concatenate([profiles.count, profiles.paths.count]),
            np.concatenate([profiles.h, profiles.paths.h]),
            grading.STEP_M,
        ),
    )
    # LOD 0 drawn ground once; wall bottoms settle onto it (cuttings and terraces under corners)
    inp.ground0 = {
        (tx, tz): tile_terrain(dem, tx, tz, 0, near_water(inp, tx, tz), profiles, inp.terrace)
        for tx, tz in tiles
    }
    rep.counts["wall_bottom_settled"] = drawn_ground.settle(
        prep.b,
        drawn_ground.DrawnGround(inp.ground0, [shapely.LineString(st.xz) for st in step_list]),
        bp.SKIRT_M,
    )
    vine = (osm["tag"] == "landuse=vineyard").to_numpy() if "tag" in osm else np.zeros(len(osm), bool)
    inp.vineyards = Layer(osm_scene[vine], np.full(int(vine.sum()), 32)) if vine.any() else None
    rep.counts["vineyards"] = int(vine.sum())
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
    rep.counts["landmark_hidden_buildings"] = int(((lm_flags & landmarks.FLAG_LM_HIDE) > 0).sum())
    rep.counts["landmark_clipped_buildings"] = int(((lm_flags & landmarks.FLAG_LM_CLIP) > 0).sum())

    inp.facade = facade_pack.records(prep.b, era)
    fdir = ctx.paths.build("05_facade_params")
    fac = pd.read_csv(fdir / "facade.csv")
    facade_pack.fill_params(inp.facade, prep.b, fac)
    edges = pd.read_csv(fdir / "edges.csv")
    for a in ("0", "1"):
        pts = to_scene(shapely.points(edges[f"x{a}"].to_numpy(), edges[f"y{a}"].to_numpy()))
        edges[f"sx{a}"], edges[f"sz{a}"] = shapely.get_x(pts), shapely.get_y(pts)
    inp.edges = facade_pack.EdgeLookup(edges, fac)
    tr = meta.scene_frame(read_layer(lgpkg, "trees"))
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
        flags = tr["kind"].to_numpy(dtype=int) | np.where(tr["estimate"].astype(bool), 2, 0)
        if "fruit" in tr:
            flags = flags | np.where(tr["fruit"].fillna(False).astype(bool), 4, 0)
        arr = np.column_stack(
            [
                shapely.get_x(tr.geometry.to_numpy()),
                shapely.get_y(tr.geometry.to_numpy()),
                tr["height_m"],
                flags,
            ]
        )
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
    # unknown use from the places inside (pack/classes.py use_from_places)
    unknown_before = int((prep.b["use_class"] == 0).sum())
    filled, sights = use_from_places(prep.b["use_class"].to_numpy(), prep.b["building_id"].to_numpy(), pois)
    prep.b["use_class"] = filled
    rep.counts["use_unknown_before_after"] = [unknown_before, int((filled == 0).sum())]
    if "name" in named:
        nm = named.set_index("building_id")["name"]
        found = [
            str(nm.get(int(b))) for b in prep.b["building_id"].to_numpy()[sights] if pd.notna(nm.get(int(b)))
        ]
        rep.counts["use_from_sights"] = int(sights.sum())
        rep.counts["use_from_sights_named"] = sorted(set(found))[:80]
    attr_rows = meta.attrs_rows(named, pop, meta.pois_by_building(pois))
    infos = []
    hashes = hashlib.sha256()
    for tx, tz in tiles:
        files, info = build_tile(inp, tx, tz)
        for lod, data in files.items():
            h = _write_bytes(out / "tiles" / str(lod) / f"{tx}_{tz}.bin.gz", data)
            hashes.update(h.encode())
        rows = inp.rows_by_tile.get((tx, tz), np.empty(0, np.int64))
        ids = prep.b["building_id"].to_numpy()[rows]
        attrs = meta.attrs_file([attr_rows[int(b)] for b in ids])
        info["attrBytes"] = len(attrs)
        hashes.update(_write_bytes(out / "attrs" / f"{tx}_{tz}.json.gz", attrs).encode())
        infos.append(info)
        ctx.log.info(
            "[%s] tile %d,%d: %s bytes, %s buildings", ctx.area.name, tx, tz, info["bytes"], info["buildings"]
        )

    # globals ------------------------------------------------------------------------------------
    momc = meta.scene_frame(layer(ctx, "momc"))
    ku = meta.scene_frame(layer(ctx, "ku"))
    zsj = meta.scene_frame(layer(ctx, "zsj"))
    momc = momc[momc["in_area"].astype(bool)]
    ku = ku[ku["in_area"].astype(bool)]
    zc = pd.read_csv(ctx.paths.build("09_population") / "zsj_check.csv", dtype={"zsj": str})
    mc = pd.read_csv(ctx.paths.build("09_population") / "momc_check.csv", dtype={"momc": str})
    dist = meta.districts(
        area_scene,
        momc,
        ku,
        zsj,
        dict(zip(zc["zsj"], zc["census"], strict=True)),
        dict(zip(mc["momc"], mc["census"], strict=True)),
        [p for p in wb if p.area >= 5000],
    )
    rep.outputs["districts.json"] = write_json(dist, out / "districts.json")
    codes = pd.read_csv(ctx.paths.build("03_buildings") / "codes.csv", dtype={"kod": str})
    codes["kod"] = pd.to_numeric(codes["kod"], errors="coerce")
    codes = codes[codes["kod"].notna()]
    rep.outputs["codes.json"] = write_json(meta.codes_json(codes), out / "codes.json")
    search = meta.search_index(dist, ways, pois)
    rep.outputs["search.json.gz"] = _write_bytes(out / "search.json.gz", search)
    rep.outputs["landmarks.json"] = write_json(lm_json, out / "landmarks.json")
    # tunnel portals (pack/portals.py), for the visual check (web/tests/visual/hotspots.mjs --set portals)
    pj = [
        {
            "x": round(p.x, 1),
            "z": round(p.z, 1),
            "dx": round(p.dx, 3),
            "dz": round(p.dz, 3),
            "half": round(p.half, 1),
            "kind": p.kind,
            "cover": p.cover,
            # track height at the mouth and the crown of the opening (m Bpv): the web ground shader
            # drops the terrain inside the tube up to the crown (web render/tiles/portal-mask.ts)
            "y": round(float(p.track), 2) if np.isfinite(p.track) else None,
            "crown": round(float(p.crown), 2) if np.isfinite(p.track) else None,
            # the headwall's top and the level terrace behind it (pack/portals.py Portal.top)
            "top": round(float(p.top), 2) if np.isfinite(p.track) else None,
            # the median ground behind the headwall (DEM; for an underpass the street over the tube)
            "level": round(float(p.level), 2) if np.isfinite(p.level) else None,
        }
        for p in (profiles.portals or [])
    ]
    rep.outputs["portals.json"] = write_json({"version": 1, "portals": pj}, out / "portals.json")
    pas, rep.counts["passages"] = passages.find(lines, prep.b, dem)
    rep.outputs["passages.json"] = write_json({"version": 1, "passages": pas}, out / "passages.json")

    rep.outputs["wallGates.json"] = write_json(gates_doc, out / "wallGates.json")
    fp_all = prep.b["fp"].to_numpy()
    ent_doc, ent_counts = extras.entrances(ctx, fp_all, ways, dem, passages.openings(pas, fp_all))
    rep.counts["entrances"] = ent_counts
    rep.outputs["entrances.json"] = write_json(ent_doc, out / "entrances.json")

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
