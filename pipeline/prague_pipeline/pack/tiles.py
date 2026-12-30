"""Assembles one tile file per (tile, LOD) from the prepared layers (section layout: docs/schemas.md)."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import shapely

from ..areas import TILE_SIZE
from ..terrain import Grid
from . import buildings_pack as bp
from .binfmt import Arr, encode_container, gzip_bytes
from .frame import QSCALE, base_elev, box_origin, quantize_h, quantize_xz
from .ground import Layer, coarser, tile_raster
from .lines import TileLine
from .rings import ring_table
from .terrain_tiles import LOD_CELL, tile_terrain

LODS = (0, 1, 2)
SEC_META, SEC_BUILDINGS, SEC_LINES, SEC_LANDUSE, SEC_TREES, SEC_TERRAIN, SEC_WATER = 0, 1, 4, 5, 6, 8, 9
SEC_FACADE, SEC_EDGES = 2, 3
FAR_TREE_M, FAR_CROWN_M = 5.0, 2.5  # smaller ones are left out of LOD 1 (from 1 km they are no pixel)
RISE_M = 0.05  # step of the water's height at a vertex over its piece's level
TREE_LODS = (0, 1)  # trees in LOD 0 and 1 tiles: parks stay visible from afar (the renderer fades them)


@dataclass
class Inputs:
    dem: Grid
    buildings: bp.Prepared
    ipr: Layer
    osm: Layer
    water: dict[tuple[int, int], list[tuple[object, float]]]
    lines: dict[int, dict[tuple[int, int], list[TileLine]]]  # lod -> tile -> lines
    rows_by_tile: dict[tuple[int, int], np.ndarray]
    trees: dict[tuple[int, int], np.ndarray] | None = None  # (n, 5): x, z, height m, flags, crown m
    facade: np.ndarray | None = None  # (len(buildings.b), 32) uint8 facade records
    edges: object | None = None  # facade_pack.EdgeLookup (05 edges in the scene frame)
    doors: object | None = None  # house_doors.HouseDoors (mapped entrances for the facades' own doors)
    profiles: object | None = None  # grading.Profiles: smoothed road and rail profiles
    vineyards: Layer | None = None  # OSM landuse=vineyard (ground class 32)
    slopes: Layer | None = None  # overgrown slopes painted as gardens (slopes.py)
    meadows: Layer | None = None  # OSM's meadows (ground.py)
    plots: Layer | None = None  # what lies on the plots (dtm_ground.py)
    yards: Layer | None = None  # asphalt of works' plots (dtm_ground.py)
    paths: tuple[Layer, Layer] | None = None  # ground beside and under the drawn paths (path_edges.py)
    over: Layer | None = None  # IPR's bridges and passages (ground.split_forms)
    terrace: object | None = None  # steps.Terrace: terrain terraced beside retaining walls
    ground0: dict | None = None  # (tx, tz) -> LOD 0 tile_terrain result, computed once (drawn_ground.py)


def near_water(inp: Inputs, tx: int, tz: int) -> list[tuple[object, float]]:
    out = []
    for dx in (-1, 0, 1):
        for dz in (-1, 0, 1):
            out.extend(inp.water.get((tx + dx, tz + dz), []))
    return out


def near_trees(inp: Inputs, tx: int, tz: int) -> np.ndarray | None:
    """The tile's trees and those of the tiles round it: crowns reach over the border."""
    if inp.trees is None:
        return None
    got = [inp.trees.get((tx + dx, tz + dz)) for dx in (-1, 0, 1) for dz in (-1, 0, 1)]
    got = [t for t in got if t is not None and len(t)]
    return np.concatenate(got) if got else None


def _lines_section(lines: list[TileLine], tx: int, tz: int, base: int) -> list[Arr]:
    if not lines:
        return [Arr(np.empty(0, np.uint8))] * 4 + [Arr(np.empty(0, np.uint16))] * 3
    xz = np.concatenate([ln.xz for ln in lines])
    hs = [ln.h for ln in lines if ln.h is not None]
    return [
        Arr(np.array([ln.kind for ln in lines], np.uint8)),
        Arr(np.array([ln.cls for ln in lines], np.uint8)),
        Arr(np.array([ln.flags for ln in lines], np.uint8)),
        Arr(np.array([min(round(ln.width_m * 4), 255) for ln in lines], np.uint8)),
        Arr(np.array([len(ln.xz) for ln in lines], np.uint16)),
        Arr(quantize_xz(xz, tx, tz).reshape(-1), delta=2),
        Arr(quantize_h(np.concatenate(hs), base) if hs else np.empty(0, np.uint16), delta=1),
    ]


def _trees_section(t: np.ndarray | None, tx: int, tz: int, lod: int) -> list[Arr]:
    """u16 xz Δ2 · u8 height (½ m) · u8 flags (tree_kinds.py: kind, estimated, pruned) · u8 crown (¼ m).
    In the order of their squares: neighbours differ little, so they pack small."""
    if t is None or not len(t) or lod not in TREE_LODS:
        return [Arr(np.empty(0, np.uint16), delta=2), *(Arr(np.empty(0, np.uint8)) for _ in range(3))]
    if lod:
        t = t[(t[:, 2] >= FAR_TREE_M) & (t[:, 4] >= FAR_CROWN_M)]
    square = np.floor(t[:, 1] / 50.0) * 10_000 + np.floor(t[:, 0] / 50.0)
    t = t[np.lexsort((t[:, 0], square))]
    return [
        Arr(quantize_xz(t[:, :2], tx, tz).reshape(-1), delta=2),
        Arr(np.clip(np.rint(t[:, 2] * 2), 1, 255).astype(np.uint8)),
        Arr(t[:, 3].astype(np.uint8)),
        Arr(np.clip(np.rint(t[:, 4] * 4), 1, 255).astype(np.uint8)),
    ]


def _water_section(pieces: list[tuple[object, float]], tx: int, tz: int, base: int) -> list[Arr]:
    if not pieces:
        return [Arr(np.empty(0, np.uint16))] * 4 + [Arr(np.empty(0, np.uint8))] * 2
    polys = np.array([p for p, _ in pieces], dtype=object)
    tab, kept = ring_table(polys, tx, tz)
    levels = np.array([pieces[i][1] for i in kept])
    return [
        Arr(tab.poly_rings),
        Arr(tab.ring_verts),
        Arr(tab.xz.reshape(-1), delta=2),
        Arr(quantize_h(levels, base)),
        Arr(np.array([getattr(pieces[i][1], "kind", 0) for i in kept], np.uint8)),
        Arr(_rises(tab, [pieces[i][1] for i in kept], tx, tz)),
    ]


def _rises(tab, levels: list, tx: int, tz: int) -> np.ndarray:
    """u8 per vertex: how far (RISE_M) the water stands there over the piece's own level (water_level.py)."""
    n = tab.ring_verts.astype(int)
    of = np.repeat(np.repeat(np.arange(len(levels)), tab.poly_rings.astype(int)), n)
    out = np.zeros(int(n.sum()), np.uint8)
    ox, oz = box_origin(tx, tz)
    xz = tab.xz.reshape(-1, 2) / QSCALE + [ox, oz]
    for i, lv in enumerate(levels):
        if getattr(lv, "xz", None) is not None:
            m = of == i
            up = lv.at(xz[m, 0], xz[m, 1]) - float(lv)
            out[m] = np.clip(np.rint(up / RISE_M), 0, 255)
    return out


def build_tile(inp: Inputs, tx: int, tz: int) -> tuple[dict[int, bytes], dict]:
    """Returns {lod: gzip bytes} and summary info for index.json."""
    water_here = inp.water.get((tx, tz), [])
    near = near_water(inp, tx, tz)
    terrain = {}
    for lod in LODS:
        pre = inp.ground0.get((tx, tz)) if lod == 0 and inp.ground0 else None
        terrain[lod] = (
            pre if pre is not None else tile_terrain(inp.dem, tx, tz, lod, near, inp.profiles, inp.terrace)
        )
    rows = inp.rows_by_tile.get((tx, tz), np.empty(0, dtype=np.int64))
    rows_lod = {lod: bp.select(inp.buildings, rows, lod) for lod in LODS}
    elev = [terrain[lod][0] for lod in LODS]
    elev.append(bp.heights_for(inp.buildings, rows_lod[0], 0))
    elev.append(np.array([lv for _, lv in water_here]))
    for lod in LODS:
        hs = [ln.h for ln in inp.lines[lod].get((tx, tz), []) if ln.h is not None]
        elev.extend(hs)
    allh = np.concatenate([e for e in elev if len(e)])
    base = base_elev(allh)
    ox, oz = box_origin(tx, tz)
    out: dict[int, bytes] = {}
    fine = tile_raster(
        tx,
        tz,
        0,
        inp.ipr,
        inp.osm,
        near_trees(inp, tx, tz),
        water_here,
        inp.vineyards,
        inp.over,
        inp.slopes,
        inp.meadows,
        inp.plots,
        inp.paths,
        inp.yards,
    )
    for lod in LODS:
        h, n = terrain[lod]
        extra: dict = {}
        sections = {
            SEC_META: [
                Arr(np.array([tx, tz, lod, base], np.int32)),
                Arr(np.array([ox, oz, 1.0 / QSCALE, TILE_SIZE], np.float32)),
            ],
            SEC_TERRAIN: [
                Arr(np.array([n, round(LOD_CELL[lod] * 100)], np.uint32)),
                Arr(quantize_h(h, base), delta=1),
            ],
            SEC_WATER: _water_section(water_here, tx, tz, base),
            SEC_TREES: _trees_section((inp.trees or {}).get((tx, tz)), tx, tz, lod),
            SEC_LINES: _lines_section(inp.lines[lod].get((tx, tz), []), tx, tz, base),
            SEC_BUILDINGS: bp.encode(inp.buildings, rows_lod[lod], lod, tx, tz, base, extra),
        }
        raster = fine if lod == 0 else coarser(fine, lod)
        if inp.facade is not None:
            sections[SEC_FACADE] = [Arr(inp.facade[rows_lod[lod]].reshape(-1))]
        if inp.edges is not None and "fp_tab" in extra:
            from .facade_pack import edge_section

            ids_lod = inp.buildings.b["building_id"].to_numpy()[rows_lod[lod]]
            sections[SEC_EDGES] = [Arr(edge_section(extra, ids_lod, inp.edges, ox, oz, inp.doors, lod == 0))]
        sections[SEC_LANDUSE] = [Arr(np.array([raster.shape[0]], np.uint32)), Arr(raster.reshape(-1))]
        out[lod] = gzip_bytes(encode_container(sections))
    t0 = terrain[0][0]
    info = {
        "tx": tx,
        "tz": tz,
        "lods": list(LODS),
        "bytes": [len(out[lod]) for lod in LODS],
        "buildings": [int(len(rows_lod[lod])) for lod in LODS],
        "minY": round(float(np.nanmin(allh)), 1),
        "maxY": round(float(np.nanmax(allh)), 1),
        "groundMinY": round(float(t0.min()), 1),
    }
    return out, info


def tiles_for_area(area_scene, buffer_m: float) -> list[tuple[int, int]]:
    g = shapely.buffer(area_scene, buffer_m)
    minx, minz, maxx, maxz = shapely.bounds(g)
    out = []
    for tx in range(int(np.floor(minx / TILE_SIZE)), int(np.floor(maxx / TILE_SIZE)) + 1):
        for tz in range(int(np.floor(minz / TILE_SIZE)), int(np.floor(maxz / TILE_SIZE)) + 1):
            sq = shapely.box(tx * TILE_SIZE, tz * TILE_SIZE, (tx + 1) * TILE_SIZE, (tz + 1) * TILE_SIZE)
            if shapely.intersects(sq, g):
                out.append((tx, tz))
    return out
