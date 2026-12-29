"""Terrain steps: retaining walls between ground at two levels (user reports 2026-12-04).

The terrain is one height grid (10 m cells at LOD 0), so a retaining wall between a street and the
tracks below or above it (Husitská under the main station's yard, Legerova over the Vinohrady tunnel
cutting, the quay walls above the Náplavka) became a slope 10-20 m wide, zig-zagging along the cell
diagonals. A step is a polyline along such a wall. The renderer cuts the terrain cells along it, so
each side keeps its own height, and closes the gap with a vertical wall (web
render/worker/terrain-steps.ts). Steps come from:

- pairs of lines side by side at different levels: a graded road or track (pack/grading.py) or a
  footway (its own DEM profile) at least STEP_MIN_M above another one, running along each other,
  where the DEM between their edges drops most of the way within WALL_RUN_M (a wall; the step stands
  at that drop) or, where the edges are under NARROW_M apart, closer than RUN_PER_RISE x the height
  difference (the step lies mid-way between them); of steps found by several pairs the nearest
  pair's is kept;
- OSM `barrier=retaining_wall` lines, with the DEM WALL_PROBE_M off each side as the two levels,
  where no line pair already put a step within DEDUPE_M;
- abutments beside roads and tracks under bridge decks (pack/abutments.py).

Pieces of one wall are joined, top and bottom are smoothed along it (a level or steadily climbing
terrace), and a step is cut where a road, path or track crosses it (a ramp between the levels). Near
a step the terrain is terraced (`Terrace`): each side level with the top or the foot for one cell,
eased back to the ground over the next ones.
Polylines run with the upper side on the left: (b - a) x (p - a) > 0 in (x, z).
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from ..areas import TILE_SIZE
from ..terrain import Grid
from . import abutments, clear_room, edge_walls, path_corners, step_grid, step_smear, wall_deck_ends
from .grading import (
    STEP_M,  # noqa: F401
    Profiles,
)
from .step_core import (  # noqa: F401
    ACROSS_OWN_M,
    BAND_CLEAR_M,
    BESIDE_SIN,
    CORNER_COS,
    CROSS_CLEAR_M,
    CROSS_MAX_RISE_M,
    CROSS_SIDE_M,
    CUT_END_M,
    DEDUPE_M,
    DUP_M,
    END_TAPER_MIN_M,
    FREE_END_M,
    GAP_BRIDGE_M,
    GAP_MAX_M,
    GAP_MIN_M,
    GAP_UNDER_DECK_M,
    GAP_WALL_SHARE,
    GRADER_M,
    GRID_CELL_M,
    JOIN_COS,
    JOIN_M,
    KIND_STEP,
    LEDGE_CELLS,
    LEVEL_N,
    MIN_LEN_M,
    NARROW_M,
    OVERLAP_M,
    OWN_BAND_M,
    PARALLEL_COS,
    PAST_END_M,
    PATH_MIN_CLS,
    REACH_M,
    ROAD_BAND_M,
    RUN_BREAK,
    RUN_PER_RISE,
    SIDE_BY_HEIGHT,
    SIMPLIFY_M,
    STEP_LODS,
    STEP_MAX_M,
    STEP_MIN_M,
    TERRACE_CELLS,
    TERRACE_FLAT_CELLS,
    TERRACE_FLAT_MIN_M,
    TERRACE_MAX_M,
    TERRACE_MIN_M,
    TWIN_JOIN_M,
    TWIN_OVERLAP_M,
    UNDER_DECK_MIN_M,
    WALK_WALL_SHARE,
    WALL_MAX_M,
    WALL_MIN_M,
    WALL_PROBE_M,
    WALL_RUN_M,
    WALL_SHARE,
    YARD_GAP_M,
    YARD_RUN_PER_RISE,
    Step,
    _dedupe,
    _dem_wall,
    _dirs,
    _join,
    _level,
    _merge,
    _orient,
    _resample,
    simplify,
)
from .step_lines import (  # noqa: F401
    clear_crossings,
    from_lines,
    from_walls,
    level_on_lines,
    read_osm_walls,
)
from .step_portals import (  # noqa: F401
    HEADWALL_PAST_M,
    RUN_OVERLAP_M,
    WALL_FOUND_M,
    from_portals,
)
from .step_terrace import (  # noqa: F401
    Terrace,
    _crossed_ends,
    free_ends,
    terrace_of,
)

WALL_HALF_M = 0.15  # as drawn, and as people walk round it (pack/solids.py)
CLS_TOP = 2  # a line of kind 6 that only tells where a wall has no parapet
ALONG_M = 1.5  # a wall this near one that stepped back runs along it: one wall is enough


def _outside(steps: list[Step], zone) -> list[Step]:
    """The parts of the walls outside `zone`."""
    out = []
    for st in steps:
        for part in shapely.get_parts(shapely.difference(shapely.LineString(st.xz), zone)):
            if part.geom_type == "LineString":
                r = _resample(st, part)
                if r is not None:
                    out.append(r)
    return out


def find(
    graded: Profiles | None,
    paths: Profiles | None,
    walls: np.ndarray,
    dem: Grid,
    lines: pd.DataFrame,
    portals: list | None = None,
    bh=None,
    room=None,
) -> tuple[list[Step], dict]:
    """All steps (line pairs, then mapped retaining walls), cut at crossings, and one behind each
    tunnel portal's headwall; with the deck heights `bh`, also the abutments under bridge decks."""
    base = graded if graded is not None and len(graded) else paths
    derived = []
    if base is not None:
        merged = _merge(base, paths if base is graded else None)
        if base is paths:
            merged.kind_of = np.zeros(len(merged), dtype=int)  # footways only
        derived = from_lines(merged, dem)
    mapped = from_walls(walls, dem, derived) if len(walls) else []
    # walls under a hill rising straight from a road's edge, with no line on top and none mapped
    # (nábřeží Edvarda Beneše under the Letná slope, user 2026-12-07; pack/edge_walls.py)
    edged = []
    if graded is not None and len(graded) and graded.row is not None:
        cls = lines["cls"].to_numpy()[graded.row]
        edged = edge_walls.find(graded, dem, derived + mapped, paths, cls)
    # a mapped wall and the line pair that found the rest of it are one wall: the dedupe left a gap
    # between them, each end tapered and a green notch split the Letná wall (user 2026-12-07)
    bridge = lines["bridge"].to_numpy(dtype=bool) & lines["kind"].isin([0, 1]).to_numpy()
    decks = shapely.union_all(
        shapely.buffer(
            lines["geometry"].to_numpy()[bridge], lines["width_m"].to_numpy(dtype=float)[bridge] / 2
        )
    )
    walls_all = [_level(s) for s in _join(derived + _join(mapped + edged, decks=decks), dem, decks)]
    if base is not None:  # a mapped wall's top and foot are the lines' running along it, not the DEM's
        dem_walls = [s for s in walls_all if s.source in ("osm", "edge")]
        on_lines = level_on_lines(dem_walls, merged)
    else:
        on_lines = 0
    walls_all, smeared = step_smear.lift_feet(walls_all, graded)
    steps, cuts = clear_crossings(walls_all, lines)
    # the abutments beside roads under decks, which no data shows (pack/abutments.py)
    under = abutments.find(graded, paths, dem, lines, bh, steps) if bh is not None else []
    if under:
        under, more = clear_crossings([_level(s) for s in under], lines)
        abutments.reach_walls(under, steps)
        steps, cuts = steps + under, cuts + more
    corners = path_corners.step_round(steps, paths, graded)
    before = len(steps)
    for k, st in enumerate(steps):  # simplified as below: a joined wall keeps the points of both pieces
        steps[k] = st if st.done else (simplify(st, SIMPLIFY_M) or st)
        steps[k].done = True
    ground = lines["kind"].isin([0, 1]).to_numpy() & ~lines["bridge"].to_numpy(dtype=bool)
    steps = _join(steps, dem, block=shapely.STRtree(lines["geometry"].to_numpy()[ground]))
    rejoined = before - len(steps)
    # a road or path over a tunnel mouth crosses the cut behind its headwall: cut there too, or the road
    # dropped 7 m at the headwall line (primary road over the tram portal at 1153, -528; user 2026-12-07)
    # no wall stands in a tunnel portal's own ground (its cutting, banks and cover): the edge walls
    # found along the approach to the Letná tunnel stood in pieces across its banks (user 2026-12-07)
    if portals:
        from . import approach
        from .portals import zone

        # walls along each tunnel approach own its cutting (pack/approach.py)
        walls_in, corridors = approach.find(portals, graded, dem)
        zones = shapely.union_all([zone(p) for p in portals if np.isfinite(p.track)] + corridors)
        kept = _outside(steps, zones)
        cut_walls = [Step(xz, t, b, "approach") for xz, t, b in walls_in]
        more = path_corners.step_round(cut_walls, paths, graded, cutting=True)
        for key in ("walls_off_paths_at_foot", "walls_off_paths_at_foot_x_z_m"):
            corners[key] += more[key]
        # a wall just behind one that stepped back would cross it: a slit in its face (-287, -722)
        back = [shapely.buffer(shapely.LineString(st.xz), ALONG_M) for st in cut_walls if st.done]
        steps = _outside(kept, shapely.union_all(back)) + cut_walls
    from .lines import KIND_ROAD

    roads = lines[lines["kind"] == KIND_ROAD]
    # a road crossing a headwall line (the magistrála over the main station's tunnel mouths) cut a
    # hole as wide as the road and took the whole headwall step: the ground sloped through the
    # openings (user 2026-12-08). The opening's own span is never cut.
    heads = from_portals(portals or [])
    at_portals, portal_cuts = clear_crossings(heads, roads, np.inf, [getattr(h, "keep", None) for h in heads])
    # headwalls first: the renderer keeps the first step line through a cell (terrain-steps.ts record),
    # and where an approach wall crossed the headwall line the wall won, the cell behind the opening's
    # corner stayed one side and the ground sloped up across the Vyšehrad opening (user 2026-12-08)
    joined = []
    if portals:
        from .approach_joins import join, over_tubes

        joined = join(steps, at_portals, lines["geometry"].to_numpy()[ground], over_tubes(portals))
    steps = at_portals + steps + joined
    moved = 0
    for k, st in enumerate(steps):
        # small wiggles (OSM walls traced vertex by vertex) would cross terrain cells back and forth;
        # simplified here, not when tiling: that undid the grid clearance below and a line passed a
        # vertex on its wrong side, a green notch in the Letná wall at 470, -921 (2026-12-07)
        steps[k] = st if st.done else (simplify(st, SIMPLIFY_M) or st)
    ends = wall_deck_ends.deck_ends(lines)
    cleared = {}
    if room is not None:
        cleared = clear_room.retaining_walls(steps, WALL_HALF_M, room, ends)
    at_decks = wall_deck_ends.settle(steps, ends)
    for st in steps:  # off the terrain grid's vertices (pack/step_grid.py)
        st.xz, st.top, st.bottom, m = step_grid.clear_all(st.xz, st.top, st.bottom, GRID_CELL_M)
        moved += m
    if room is not None:
        cleared["tops_under_a_road"] = clear_room.tops(
            steps, WALL_HALF_M, room, clear_room.OverTops(lines, bh, dem) if bh is not None else None
        )
    if portals:  # each portal shapes its ground by the side of its headwall's final step line
        from .portals import headwall

        backs = [shapely.LineString(st.xz) for st in steps if st.source == "portal"]
        tree = shapely.STRtree(backs) if backs else None
        for p in portals:
            if tree is not None and np.isfinite(p.track):
                p.back = [backs[i] for i in tree.query(headwall(p), predicate="dwithin", distance=1.5)]
        # ... and its cutting's floor by the side of each approach wall's final line (portals._floor)
        walls = [st for st in steps if st.source == "approach"]
        ends = np.array([[st.xz[0], st.xz[-1]] for st in walls]).reshape(-1, 2) if walls else np.zeros((0, 2))
        for p in portals:
            found = []
            for sx, sz in getattr(p, "wall_starts", ()):
                dd = np.hypot(ends[:, 0] - sx, ends[:, 1] - sz) if len(ends) else np.zeros(0)
                k = int(np.argmin(dd)) if len(dd) else -1
                found.append(
                    shapely.LineString(walls[k // 2].xz) if k >= 0 and dd[k] < WALL_FOUND_M else None
                )
            p.wall_lines = tuple(found)
    counts = {
        "from_lines": len(derived),
        "from_osm_walls": len(mapped),
        "from_line_edges": len(edged),
        "wall_levels_on_lines": on_lines,
        **smeared,
        "rejoined_after_cuts": rejoined,
        **corners,
        "walls_at_deck_ends_x_z": at_decks,
        "abutments_under_decks": len(under),
        "abutments_x_z_m": [
            [
                round(float(s.xz[:, 0].mean())),
                round(float(s.xz[:, 1].mean())),
                round(float((s.top - s.bottom).max()), 1),
            ]
            for s in sorted(under, key=lambda s: -float((s.top - s.bottom).max()))[:40]
        ],
        "osm_retaining_walls": len(walls),
        "crossings_cut": cuts,
        "portal_headwalls": sum(st.source == "portal" for st in at_portals),
        "portal_runs": sum(st.source == "portal_run" for st in at_portals),
        "portal_cuts_crossed": portal_cuts,
        "walls_joined_to_portals": [np.round(s.xz.mean(axis=0)).tolist() for s in joined],
        "clear_of_vehicles": cleared,
        "moved_off_grid_vertices": moved,
        "kept": len(steps),
        "length_m": round(sum(float(np.hypot(*np.diff(s.xz, axis=0).T).sum()) for s in steps)),
        "x_z_height_largest": [
            [
                round(float(s.xz[:, 0].mean())),
                round(float(s.xz[:, 1].mean())),
                round(float((s.top - s.bottom).max()), 1),
            ]
            for s in sorted(steps, key=lambda s: -float((s.top - s.bottom).max()))[:12]
        ],
    }
    return steps, counts


def as_json(steps: list[Step]) -> list[dict]:
    """Steps as plain data (scene x, z, top, bottom to 0.1 m; source)."""
    return [
        {
            "source": st.source,
            "xzt": np.round(np.column_stack([st.xz, st.top, st.bottom]), 1).tolist(),
        }
        for st in steps
    ]


def add_to_tiles(tiles: dict, steps: list[Step], lod: int, cell: float) -> int:
    """Each step, clipped to every tile it reaches (with a two-cell margin, so the bordered terrain
    grid sees it), as a kind 6 line; LOD 0 and 1 only."""
    from .lines import TileLine

    if lod not in STEP_LODS:
        return 0
    n = 0
    m = 2 * cell
    for st in steps:
        g = shapely.LineString(st.xz)  # simplified in find(), before the grid clearance
        x0, z0, x1, z1 = g.bounds
        for tx in range(int(np.floor((x0 - m) / TILE_SIZE)), int(np.floor((x1 + m) / TILE_SIZE)) + 1):
            for tz in range(int(np.floor((z0 - m) / TILE_SIZE)), int(np.floor((z1 + m) / TILE_SIZE)) + 1):
                box = shapely.box(
                    tx * TILE_SIZE - m, tz * TILE_SIZE - m, (tx + 1) * TILE_SIZE + m, (tz + 1) * TILE_SIZE + m
                )
                cls = 1 if st.source == "portal" else 0  # 1: no wall drawn (a portal's headwall)
                for part in shapely.get_parts(shapely.intersection(g, box)):
                    if part.geom_type == "LineString" and part.length > 0.5:
                        tiles.setdefault((tx, tz), []).append(
                            TileLine(KIND_STEP, cls, 0, 0.0, np.asarray(part.coords)[:, :2], None)
                        )
                        n += 1
                for g in st.under:  # not a cut: the renderer leaves the parapet off there
                    for part in shapely.get_parts(shapely.intersection(g, box)):
                        if part.geom_type == "LineString" and part.length > 0.2:
                            xz = np.asarray(part.coords)[:, :2]
                            tiles.setdefault((tx, tz), []).append(
                                TileLine(KIND_STEP, CLS_TOP, 0, 0.0, xz, None)
                            )
    return n
