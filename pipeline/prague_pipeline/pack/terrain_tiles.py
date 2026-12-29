"""Per-tile terrain grids in the scene frame, sampled from the 2 m DEM (DMR 5G), with water carving.

A LOD with cell size `cell` has n = 1000 / cell + 1 vertices per tile side. The packed grid has a
one-cell border: (n + 2)² samples for i, j in [-1, n] at x = 1000 tx + i·cell, z = 1000 tz + j·cell,
row-major over j (z) then i (x). Neighbouring tiles therefore share identical edge heights.
"""

from __future__ import annotations

import numpy as np
import shapely

from ..areas import TILE_SIZE
from ..terrain import Grid
from . import terrace_spikes
from .frame import scene_to_krovak
from .grading import Profiles, deck_aprons, grade

# LOD 0 at 5 m since DMR 5G (2 m): the 10 m mesh averaged embankment walls and road beds into slopes
LOD_CELL = {0: 5.0, 1: 20.0, 2: 50.0}
CARVE_M = 1.0  # terrain under water sits this far below the water surface
# Vertices inside the water but this close (in cells) to the shore are not carved: the renderer cuts
# the terrain exactly at the shoreline (the water-mesh class in the ground raster is see-through)
# and closes it with a quay wall, so the land surface keeps its height up to the bank.
SHORE_KEEP_CELLS = 1.0


def grid_xz(tx: int, tz: int, cell: float) -> tuple[np.ndarray, np.ndarray, int]:
    n = int(round(TILE_SIZE / cell)) + 1
    idx = np.arange(-1, n + 1, dtype=float)
    xs = tx * TILE_SIZE + idx * cell
    zs = tz * TILE_SIZE + idx * cell
    x, z = np.meshgrid(xs, zs)  # rows = z
    return x.ravel(), z.ravel(), n


def sample_dem(dem: Grid, x: np.ndarray, z: np.ndarray) -> np.ndarray:
    """Bilinear DEM elevation at scene points; points beyond the DEM take its nearest edge value."""
    e, n = scene_to_krovak(x, z)
    w, s, ea, no = dem.bounds
    half = dem.cell / 2
    e = np.clip(e, w + half, ea - half)
    n = np.clip(n, s + half, no - half)
    return dem.sample(e, n)


def carve(
    h: np.ndarray, x: np.ndarray, z: np.ndarray, pieces: list[tuple[object, float]], keep_m: float = 0.0
) -> int:
    """Lower terrain inside each water piece (scene polygon, level m) to level - CARVE_M, except
    vertices within `keep_m` of the shore."""
    carved = 0
    for geom, level in pieces:
        minx, minz, maxx, maxz = shapely.bounds(geom)
        cand = np.flatnonzero((x >= minx) & (x <= maxx) & (z >= minz) & (z <= maxz))
        if not len(cand):
            continue
        inside = cand[shapely.contains_xy(geom, x[cand], z[cand])]
        if keep_m > 0 and len(inside):
            shore = shapely.distance(geom.boundary, shapely.points(x[inside], z[inside]))
            inside = inside[shore >= keep_m]
        bed = (level.at(x[inside], z[inside]) if hasattr(level, "at") else float(level)) - CARVE_M
        low = h[inside] > bed
        lower = inside[low]
        h[lower] = bed[low] if np.ndim(bed) else bed
        carved += len(lower)
    return carved


def tile_terrain(
    dem: Grid,
    tx: int,
    tz: int,
    lod: int,
    pieces: list[tuple[object, float]],
    profiles: Profiles | None = None,
    terrace: object | None = None,
) -> tuple[np.ndarray, int]:
    """Heights (m Bpv, float) of the bordered grid and n (vertices per side, without border):
    DEM, graded under roads and rails (pack/grading.py), terraced beside retaining walls (pack/steps.py),
    carved under water away from the shore."""
    cell = LOD_CELL[lod]
    x, z, n = grid_xz(tx, tz, cell)
    h = sample_dem(dem, x, z)
    grade(profiles, h, x, z, cell)
    if terrace is not None:  # pack/steps.py: each side of a retaining wall at its own level
        terrace.apply(h, x, z, cell)
        if lod == 0:  # no single vertex stands up among close terraces (pack/terrace_spikes.py)
            terrace_spikes.level(h, n + 2, terrace_spikes.crowded(terrace.tree, x, z, profiles))
    deck_aprons(profiles, h, x, z, cell, terrace)  # decks land on ground at their height, not across a wall
    low = getattr(profiles, "low", None)  # lines under decks keep their ground (pack/abutments.py)
    if profiles is not None and profiles.portals:
        # last of the ground passes: the approach stays at the mouth's level. A terrace beside it lifted
        # spikes in front of the Letná mouth, and the apron of the street deck over the Blanka mouths
        # at Sparta raised a hump 2-3 m high in front of them (user 2026-12-07)
        from .grading import roads_on_their_level
        from .portals import trenches

        # roads at an underpass lie on their own profile (a terrace or a wall's level beside them made
        # the streets over the Těšnov tram tube humpy, user 2026-12-08); the trenches cut after
        roads = np.zeros(len(h), dtype=bool)
        roads_on_their_level(profiles, h, x, z, cell, roads)
        if low is not None:
            low.keep(h, x, z)
        trenches(profiles.portals, h, x, z, cell, roads)
        if low is not None:  # a tunnel's cover raised beside it is not raised over a road under a deck
            low.keep(h, x, z, down=True)
    elif low is not None:
        low.keep(h, x, z)
    under = getattr(profiles, "under", None)  # no ground stands over a deck (pack/deck_level.py)
    if under is not None:
        under.cap(h, x, z, cell)
    carve(h, x, z, pieces, SHORE_KEEP_CELLS * cell)
    return h, n
