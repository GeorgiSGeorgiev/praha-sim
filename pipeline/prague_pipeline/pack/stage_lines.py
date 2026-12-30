"""Roads, rail, walls and their decks for the pack stage (split out of stages/14_pack.py).

Reads the roads and walls, joins tram gaps, spans cuttings, grades the lines (pack/grading.py), lays
the bridge decks (land ends, IPR's 3D bridges, underpasses, building lifts and caps), the tunnels,
the terrain steps and the deck outlines, and cuts it all into per-tile lines for each LOD.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
import shapely

from .. import landmarks
from ..areas import DATA_CURATED
from ..boundaries import area_bbox
from ..context import Context, StageReport
from ..era.build import load_curated
from ..fetch.common import ensure
from ..fetch.sources import IPR_BRIDGES_3D
from ..io import read_layer
from . import (
    abutments,
    bridge_lift,
    clear_room,
    crossings,
    deck_caps,
    deck_ends,
    deck_level,
    deck_outline,
    deck_surface,
    edge_walls,
    extras,
    footbridges,
    grading,
    level_lines,
    meta,
    mouth_shift,
    overpass,
    portal_levels,
    rail_prune,
    sidewalks,
    slabs,
    steps,
    tram_join,
    underpass,
    wall_gates,
    walls,
    water,
)
from . import lines as ln
from .frame import scene_to_krovak
from .terrain_tiles import LOD_CELL
from .tiles import LODS

WALL_CLEAR_M = 0.5  # a wall cut back for a road keeps this far from its drawn edge
TILE_BUFFER = 300.0  # metres of terrain/ground around the area


@dataclass
class PackedLines:
    ways: pd.DataFrame
    lines: pd.DataFrame
    profiles: Any
    bh: Any
    th: Any
    step_list: list
    per_lod: dict
    gates_doc: dict
    notable_rows: dict[str, list[int]]
    dem_at: Callable[[float, float], float]
    parapets: list  # (class, xz, height) along the decks' outer edges


@dataclass
class GroundLines:
    ways: pd.DataFrame
    lines: pd.DataFrame
    profiles: Any
    bh: Any
    step_list: list
    gates_doc: dict
    room: clear_room.Room


def vehicles_room(ctx: Context, lines: pd.DataFrame, wl: pd.DataFrame) -> clear_room.Room:
    """What drives past the mapped walls, the drawn streets' edges and the decks."""
    kind = lines["kind"].isin([ln.KIND_ROAD, ln.KIND_RAIL]).to_numpy()
    deck = lines["bridge"].to_numpy(dtype=bool) & kind & ~lines["deck_drop"].to_numpy(dtype=bool)
    geoms, half = lines["geometry"].to_numpy(), lines["width_m"].to_numpy(dtype=float) / 2
    drives = (
        kind & ((lines["cls"] <= edge_walls.EDGE_MAX_ROAD_CLASS) | (lines["kind"] == ln.KIND_RAIL)).to_numpy()
    )
    near = [
        shapely.get_coordinates(shapely.segmentize(g, 8.0))
        for g in (wl["geometry"].to_numpy(), geoms[drives])
    ]
    return clear_room.Room(ctx, np.vstack(near), clear_room.Decks(geoms[deck], half[deck]))


def ground(
    ctx: Context, rep: StageReport, dem, footprints: np.ndarray, wb, pieces, within=None
) -> GroundLines:
    """The lines with the levels the ground takes from them: graded profiles, bridge decks and terrain
    steps. Shared with `pp ground` (pack/ground_probe.py), which rebuilds them without the pack,
    or only those `within` a box (scene) to try a change at one place."""
    rgpkg = ctx.paths.build("06_roads") / "roads.gpkg"
    bbox = area_bbox(ctx, TILE_BUFFER)
    if within is not None:
        x0, z0, x1, z1 = within.bounds
        e, n = scene_to_krovak(np.array([x0, x0, x1, x1]), np.array([z0, z1, z0, z1]))
        bbox = (float(e.min()), float(n.min()), float(e.max()), float(n.max()))

    def here(df: pd.DataFrame) -> pd.DataFrame:
        if within is None:
            return df
        return df[shapely.intersects(df.geometry.to_numpy(), within)].reset_index(drop=True)

    ways = here(meta.scene_frame(read_layer(rgpkg, "ways")))
    loose = water.loose_ways(ways, ways.geometry.to_numpy(), wb)
    at = [ways.geometry.iloc[k].centroid for k in np.flatnonzero(loose)]
    rep.counts["gangways_dropped_x_z"] = [[round(p.x), round(p.y)] for p in at]
    ways = ways[~loose].reset_index(drop=True)
    rail = here(meta.scene_frame(read_layer(rgpkg, "rail")))
    rail, rep.counts["rail_stubs_pruned"] = rail_prune.prune_stubs(rail)
    ways = ways.assign(wood=footbridges.wood_class(ways, DATA_CURATED))
    rep.counts["wooden_bridges"] = int((ways["wood"] > 0).sum())
    lines, tj = tram_join.join_gaps(footbridges.widen(ln.prepare(ways, rail, dem)))
    rep.counts["tram_gaps"] = tj
    # a mouth stands clear of the street crossing behind it (pack/mouth_shift.py)
    lines, rep.counts["tunnel_mouths_cleared"] = mouth_shift.clear_mouths(lines)
    # decks over cuttings a ground surface cannot hold (pack/overpass.py)
    lines, rep.counts["overpass"] = overpass.span_cuttings(lines, dem)
    lines, ext = overpass.extend_decks(lines, dem)
    rep.counts["overpass"].update(ext)
    lines, landed = overpass.land_hanging_ends(lines, dem)
    rep.counts["overpass"].update(landed)
    lines, landed = overpass.land_full_width(lines, dem)
    rep.counts["overpass"].update(landed)
    lines = ln.bridge_neighbours(lines)
    is_tram = (lines["kind"] == ln.KIND_RAIL) & (lines["cls"] == 2)
    tj["tram_ways_deck_dropped"] = int((is_tram & lines["deck_drop"]).sum())
    tj["tram_ways_underpass"] = int((is_tram & lines["underpass"]).sum())
    tj["tram_tunnel_ways"] = int(((lines["kind"] == ln.KIND_RAIL_TUNNEL) & (lines["cls"] == 2)).sum())
    # historic and garden walls join as line kind 4 (pack/walls.py; height in cls, thickness in width)
    wl = walls.read_walls(ctx, bbox)
    rep.counts["walls_read"] = [len(wl), int(wl["city_wall"].sum()) if len(wl) else 0]
    wl, in_water = water.cut_low_walls(wl, pieces)
    # nothing drives through a wall: they step back from the lanes, and decks are wide enough for theirs
    room = vehicles_room(ctx, lines, wl)
    wl, wclear = clear_room.garden_walls(wl, room)
    wl, gates_doc, wcount = extras.walls(wl, footprints, ways, dem, rail)
    rep.counts["walls"] = [len(wl), int(wl["city_wall"].sum()) if len(wl) else 0]
    # no wall stays across the drawn width of a ground road, track or path (pack/crossings.py)
    wl, wcount["across_lines_cut"] = crossings.cut_walls(wl, lines, WALL_CLEAR_M, wall_gates.MIN_PIECE_M)
    wcount |= {"in_water_m": in_water, "vehicles_room": room.counts, "clear_of_vehicles": wclear}
    rep.counts["wall_cuts"] = wcount
    if len(wl):
        wl = wl.assign(deck_drop=False, deck_flags=0, underpass=False, layer=0, wood=0)[list(lines.columns)]
        lines = pd.concat([lines, wl], ignore_index=True)
    lines, rep.counts["submerged_dropped"] = water.drop_submerged(lines, pieces, dem)
    rep.counts["bridge_decks_merged"] = int(lines["deck_drop"].sum())
    profiles = grading.profiles(lines, dem)
    as_graded = profiles.h.copy()
    rep.counts["graded_lines"] = len(profiles)
    rep.counts["profile_humps_flattened"] = profiles.humps
    rep.counts["tunnel_mouths_lowered"] = profiles.mouth_dips
    rep.counts["tunnel_approach_pieces_carried_on"] = profiles.mouths_carried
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
        ensure(ctx, "ipr_bridges_3d", IPR_BRIDGES_3D), bbox
    )
    rep.counts["deck_model_ends"] = deck_ends.lift_model_ends(lines, bh, dem, surf, wb)
    rep.counts["deck_ends_on_model"] = deck_ends.model_land_ends(lines, bh, dem, surf, wb)
    rep.counts["deck_fit"] = deck_surface.fit_decks(lines, bh, dem, surf, wb)
    # roads run straight under decks (no DTM hump) and decks clear a van over them (pack/underpass.py)
    rep.counts["underpass"] = underpass.lower_roads_under_decks(profiles, lines, bh, dem)
    # streets crossing right behind an underpass headwall lie over the tube's crown (pack/grading.py);
    # before the deck ends meet, so a deck end never stands off the street going on
    rep.counts["roads_over_underpasses"] = grading.raise_roads_over_underpasses(profiles)
    rep.counts["deck_road_clearance"] = underpass.road_clearance(profiles, lines, bh, dem)
    # decks that meet lie on one surface, tracks on top of the roads (pack/deck_level.py)
    rep.counts["decks_even"] = deck_level.even_decks(lines, bh, dem)
    rep.counts["line_ends_met_slab_decks"] = grading.meet_slab_decks(profiles, lines, bh, dem)
    rep.counts["deck_ends_met"] = deck_ends.meet_deck_ends(profiles, lines, bh, dem)
    # an underpass's terrace rises with a street a deck end lifted over its tube (pack/portal_levels.py)
    rep.counts["portals_under_raised_streets"] = portal_levels.follow_streets(profiles)
    # streets and tracks that meet, overlap or go on in each other: one even surface (pack/level_lines.py)
    rep.counts["lines_settled"] = level_lines.settle(profiles, as_graded)
    # retaining walls between ground at two levels: the terrain is cut along them (pack/steps.py)
    # footways and paths: levels for the steps, and graded where no road grades the ground
    profiles.paths = grading.profiles(lines, dem, paths=True)
    rep.counts["graded_paths"] = len(profiles.paths)
    as_graded = profiles.paths.h.copy()
    # footways run straight under decks like the streets (no DTM hump)
    pu = underpass.lower_roads_under_decks(profiles.paths, lines, bh, dem)
    rep.counts["underpass_footways"] = pu["underpass_roads"]
    # a pavement beside a street or track is at its level (pack/sidewalks.py)
    rep.counts["path_samples_at_street_level"] = sidewalks.follow_streets(profiles.paths, profiles)
    # ... and paths meet each other and the streets at one height (pack/level_lines.py)
    stairs = lines["cls"].to_numpy()[profiles.paths.row] == ln.ROAD_CLASS["steps"]
    rep.counts["paths_settled"] = level_lines.settle_paths(profiles.paths, profiles, as_graded, stairs)
    # a path meeting a street in an underpass starts at its level now, not on the bank beside the bridge
    # (people walked on the tracks over Mlýnská, user 2026-12-29)
    underpass.lower_roads_under_decks(profiles.paths, lines, bh, dem)
    profiles.under = deck_level.Under(lines, bh, dem)
    profiles.low = abutments.LowBands(profiles, profiles.paths, lines, bh, dem)
    step_list, rep.counts["terrain_steps"] = steps.find(
        profiles,
        profiles.paths,
        steps.read_osm_walls(ctx, bbox),
        dem,
        lines,
        getattr(profiles, "portals", None),
        bh,
        room,
    )
    return GroundLines(ways, lines, profiles, bh, step_list, gates_doc, room)


def build(ctx: Context, rep: StageReport, out, dem, prep, era: pd.DataFrame, wb, pieces) -> PackedLines:
    gl = ground(ctx, rep, dem, prep.b["fp"].to_numpy(), wb, pieces)
    ways, lines, profiles, bh, step_list, gates_doc = (
        gl.ways,
        gl.lines,
        gl.profiles,
        gl.bh,
        gl.step_list,
        gl.gates_doc,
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
    th = ln.tunnel_heights(lines, profiles, dem, bh)
    rep.counts["road_tunnel_ends_at_ground"] = th.loose
    rep.counts["tunnel_lines"] = int(lines["kind"].isin([ln.KIND_ROAD_TUNNEL, ln.KIND_RAIL_TUNNEL]).sum())
    # one slab under each multi-track railway bridge, filling between the track decks (pack/slabs.py)
    slab_list = slabs.slab_outlines(lines, bh, dem)
    rep.counts["deck_slab_railings_cleared"] = slabs.clear_inner_railings(lines, bh, slab_list)
    # one railing along each whole deck's outline, decks side by side at one level (pack/deck_outline.py)
    outline = deck_outline.build(lines, bh, dem, profiles, slab_list, gl.room)
    deck_outline.switch_off_parapets(lines, outline)
    per_lod = {lod: ln.tile_lines(lines, lod, bh, dem, th, outline) for lod in LODS}
    rep.counts["deck_outline"] = {
        "decks": len(outline.rows),
        "railing_runs": len(outline.runs),
        "straightened_x_z_len": outline.straight,
        "long_left_x_z_len_why": outline.curved[:30],
        "railing_m": round(sum(float(np.hypot(*np.diff(x, axis=0).T).sum()) for _, x, _ in outline.runs)),
        "holes_paved": len(outline.fills),
        "gaps_left_m2_x_z_heights": sorted(outline.gaps_left, reverse=True)[:20],
    }
    for lod, per_tile in per_lod.items():
        deck_outline.add_to_tiles(per_tile, outline)
        slabs.add_to_tiles(per_tile, slab_list, lod)
        steps.add_to_tiles(per_tile, step_list, lod, LOD_CELL[lod])
    rep.counts["deck_slabs"] = {
        "count": len(slab_list),
        "x_z_verts": [[round(float(c)) for c in r.mean(axis=0)] + [len(r)] for _, r, _ in slab_list][:30],
    }
    return PackedLines(
        ways, lines, profiles, bh, th, step_list, per_lod, gates_doc, notable_rows, dem_at, outline.runs
    )
