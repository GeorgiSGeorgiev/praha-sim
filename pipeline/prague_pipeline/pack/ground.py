"""Per-tile land-use class raster (u8, class ids from landuse.CLASSES; 255 = no data / outside).

IPR ground-level polygons are painted first (largest first, so small features win where the
partition overlaps), then OSM polygons fill pixels that are still unknown or outside IPR coverage.
IPR's map is one partition: where a street lies over a tunnel or on a bridge its polygon carries the
form ("Tunel", "Most") and nothing else covers the place. Over a tunnel it is the surface itself
(SURFACE_FORMS); a bridge or a passage only fills what OSM leaves open. Dropped, they left pale holes:
no asphalt over the Těšnov road tunnel (user 2026-12-22).
"""

from __future__ import annotations

import numpy as np
import shapely

from ..areas import TILE_SIZE
from . import path_edges
from .dtm_ground import PLOT_IDS, WORK_IDS
from .raster import fill

SURFACE_FORMS = ("Tunel", "Podchod")  # IPR forms whose polygon is the ground above the structure
LOD_RASTER = {0: 1024, 1: 256, 2: 64}
OUTSIDE = 255
UNKNOWN = 0
WATER = 14
# Pixels under a drawn water piece (pack/water.py): coloured as water, but the renderer makes them
# see-through on the terrain, so terrain triangles that cross the shoreline are cut exactly at the
# bank instead of poking up through the water as teeth (the 10 m grid cannot follow a shore).
WATER_MESH = 31
# OSM landuse=vineyard painted over whatever class IPR gives (IPR folds vineyards into orchards), so
# the renderer can draw planted rows on vineyards only
VINEYARD = 32
# OSM landuse=meadow, natural=grassland or heath on IPR's green classes: grass left to grow, no lawn
MEADOW = 33
MEADOW_TAGS = ("landuse=meadow", "natural=grassland", "natural=heath")
# Green ground under crowns that close over it: leaves, earth and undergrowth instead of grass
WOOD_FLOOR = 34
MEADOW_ON = (15, 17, 18, 24)  # park, trees, grass, orchard
WOOD_ON = (15, 16, 17, 18, 21, 25, MEADOW)  # and forest, cemetery, wetland; gardens keep their own ground
WOOD_REACH = 2  # canopy pixels round a pixel that count: closed crowns within 10 m
WOOD_RIM = WOOD_REACH + 1  # pixels of the next tiles needed for that
WOOD_SHARE = 0.72
# Tree canopy painted into the ground of far tiles (landuse.CLASSES 30): LOD 0 tiles draw every
# tree, LOD 1 tiles draw them out to the tier's tree distance and LOD 2 tiles none, so from afar the
# crowns live on as dark green ground and parks do not turn into lawns. Drawn at CANOPY_RES and
# pooled to the LOD's raster (a pixel is canopy when at least half of it is under crowns).
#
# A flag on top of the class that lies under the crowns, not a class of its own (user 2026-12-24: "strange
# shapes below the trees"): the renderer shows the real ground near by and the crowns only where the trees
# themselves are too far away to be drawn.
CANOPY = 128
# all LODs (user 2026-12-02): with canopy only in far tiles, the ground under the trees changed colour
# when a tile swapped to LOD 0 while zooming in; now it is the same at every LOD
CANOPY_LODS = (0, 1, 2)
CANOPY_RES = 256
CANOPY_MIN_R = 2.0


class Layer:
    """Polygons with a class id, indexed for per-tile queries, in painting order (largest first)."""

    def __init__(self, geoms: np.ndarray, classes: np.ndarray):
        geoms = np.asarray(geoms, dtype=object)
        order = np.argsort(-shapely.area(geoms), kind="stable")
        self.geoms = geoms[order]
        self.classes = np.asarray(classes, dtype=np.uint8)[order]
        self.tree = shapely.STRtree(self.geoms)

    def in_box(self, box) -> np.ndarray:
        return np.sort(self.tree.query(box, predicate="intersects"))


def split_forms(ipr):
    """IPR polygons as (ground, over): the ground with the surfaces above tunnels, and the rest that
    stands over the ground (bridges, passages), for the pixels nothing else covers."""
    flat = ipr["ground"].astype(bool) | ipr["overlay"].isin(SURFACE_FORMS)
    return ipr[flat], ipr[~flat]


def canopy_mask(trees: np.ndarray, tx: int, tz: int, rim: int = 0) -> np.ndarray:
    """(CANOPY_RES, CANOPY_RES) bool, rows = z: pixel centres under a tree crown. `trees` rows:
    x, z (scene metres), height (m), flags, crown width (m). `rim`: so many pixels more on every side."""
    res = TILE_SIZE / CANOPY_RES
    n = CANOPY_RES + 2 * rim
    mask = np.zeros((n, n), dtype=bool)
    x0, z0 = tx * TILE_SIZE - rim * res, tz * TILE_SIZE - rim * res
    for x, z, _, _, crown in trees:
        r = max(CANOPY_MIN_R, 0.5 * float(crown))
        c0 = max(0, int((x - r - x0) / res))
        c1 = min(n, int((x + r - x0) / res) + 1)
        r0 = max(0, int((z - r - z0) / res))
        r1 = min(n, int((z + r - z0) / res) + 1)
        if c0 >= c1 or r0 >= r1:
            continue
        cx = x0 + (np.arange(c0, c1) + 0.5) * res - x
        cz = z0 + (np.arange(r0, r1) + 0.5) * res - z
        mask[r0:r1, c0:c1] |= cz[:, None] ** 2 + cx[None, :] ** 2 <= r * r
    return mask


def paint_canopy(canvas: np.ndarray, mask: np.ndarray) -> int:
    """Flag CANOPY where at least half of a canvas pixel is under crowns (not on water or outside)."""
    if canvas.shape[0] > mask.shape[0]:  # a finer canvas (LOD 0): each mask pixel covers k x k of it
        up = canvas.shape[0] // mask.shape[0]
        mask = np.repeat(np.repeat(mask, up, axis=0), up, axis=1)
    k = mask.shape[0] // canvas.shape[0]
    cover = mask.reshape(canvas.shape[0], k, canvas.shape[1], k).mean(axis=(1, 3)) >= 0.5 if k > 1 else mask
    hit = cover & (canvas != WATER) & (canvas != OUTSIDE)
    canvas[hit] |= CANOPY
    return int(hit.sum())


def closed_canopy(mask: np.ndarray, size: int) -> np.ndarray:
    """(size, size) bool: ground under crowns that close, with a smooth border. `mask`: canopy_mask with a rim
    of WOOD_RIM, so that the trees of the next tile count (a straight line along the border, 2026-12-30)."""
    k = 2 * WOOD_REACH + 1
    c = np.pad(mask.astype(np.float32), ((1, 0), (1, 0))).cumsum(axis=0).cumsum(axis=1)
    share = (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / k**2  # with one pixel of rim
    n = mask.shape[0] - 2 * WOOD_RIM
    at = np.clip((np.arange(size) + 0.5) * n / size - 0.5 + 1, 0, n + 1 - 1e-6)
    i = at.astype(int)
    f = (at - i).astype(np.float32)
    rows = share[i] * (1 - f[:, None]) + share[i + 1] * f[:, None]
    return rows[:, i] * (1 - f) + rows[:, i + 1] * f >= WOOD_SHARE


def coarser(fine: np.ndarray, lod: int) -> np.ndarray:
    """The raster of a farther LOD: the LOD 0 one at its pixels' middles."""
    k = fine.shape[0] // LOD_RASTER[lod]
    return fine[k // 2 :: k, k // 2 :: k].copy()


def tile_raster(
    tx: int,
    tz: int,
    lod: int,
    ipr: Layer,
    osm: Layer,
    trees: np.ndarray | None = None,
    water: list[tuple[object, float]] | None = None,
    vineyards: Layer | None = None,
    over: Layer | None = None,
    slopes: Layer | None = None,
    meadows: Layer | None = None,
    plots: Layer | None = None,
    paths: tuple[Layer, Layer] | None = None,
    yards: Layer | None = None,
) -> np.ndarray:
    size = LOD_RASTER[lod]
    res = TILE_SIZE / size
    x0, z0 = tx * TILE_SIZE, tz * TILE_SIZE
    box = shapely.box(x0, z0, x0 + TILE_SIZE, z0 + TILE_SIZE)
    canvas = np.full((size, size), OUTSIDE, dtype=np.uint8)
    for i in ipr.in_box(box):
        fill(canvas, shapely.intersection(ipr.geoms[i], box), int(ipr.classes[i]), x0, z0, res)
    open_px = (canvas == OUTSIDE) | (canvas == UNKNOWN)
    if open_px.any():
        for i in osm.in_box(box):
            fill(canvas, shapely.intersection(osm.geoms[i], box), int(osm.classes[i]), x0, z0, res, open_px)
    open_px = (canvas == OUTSIDE) | (canvas == UNKNOWN)
    if over is not None and open_px.any():
        for i in over.in_box(box):
            fill(canvas, shapely.intersection(over.geoms[i], box), int(over.classes[i]), x0, z0, res, open_px)
    if plots is not None:  # what really lies on a plot (pack/dtm_ground.py)
        on, at_work = np.isin(canvas, PLOT_IDS), np.isin(canvas, WORK_IDS)
        for i in plots.in_box(box):
            fill(canvas, shapely.intersection(plots.geoms[i], box), int(plots.classes[i]), x0, z0, res, on)
        for i in yards.in_box(box) if yards is not None and at_work.any() else ():
            hard = shapely.intersection(yards.geoms[i], box)
            fill(canvas, hard, int(yards.classes[i]), x0, z0, res, at_work)
    if slopes is not None:
        for i in slopes.in_box(box):
            fill(canvas, shapely.intersection(slopes.geoms[i], box), int(slopes.classes[i]), x0, z0, res)
    if paths is not None and lod == 0:  # no strip of IPR's path beside the drawn one (path_edges.py)
        masks = []
        for ribbon in paths:
            m = np.zeros((size, size), dtype=np.uint8)
            for i in ribbon.in_box(box):
                fill(m, shapely.intersection(ribbon.geoms[i], box), 1, x0, z0, res)
            masks.append(m.astype(bool))
        path_edges.clean(canvas, *masks)
    if meadows is not None:
        on = np.isin(canvas, MEADOW_ON)
        for i in meadows.in_box(box):
            fill(canvas, shapely.intersection(meadows.geoms[i], box), MEADOW, x0, z0, res, on)
    if lod in CANOPY_LODS and trees is not None and len(trees):
        mask = canopy_mask(trees, tx, tz, WOOD_RIM)
        canvas[closed_canopy(mask, size) & np.isin(canvas, WOOD_ON)] = WOOD_FLOOR
        paint_canopy(canvas, mask[WOOD_RIM:-WOOD_RIM, WOOD_RIM:-WOOD_RIM])
    if vineyards is not None:
        for i in vineyards.in_box(box):
            fill(canvas, shapely.intersection(vineyards.geoms[i], box), VINEYARD, x0, z0, res)
    for piece, _level in water or []:
        fill(canvas, piece, WATER_MESH, x0, z0, res)
    return canvas
