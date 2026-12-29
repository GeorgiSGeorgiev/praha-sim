"""Grading basics: the line profiles, the DEM sampler and the shared constants (pack/grading.py)."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import shapely

from ..terrain import Grid
from .frame import scene_to_krovak

KIND_ROAD, KIND_RAIL = 0, 1  # line kinds of pack/lines.py (not imported: lines imports terrain_tiles)
GRADE_MAX_ROAD_CLASS = 9  # motorway … service (footways and paths follow the ground as it is)
FLATTEN_MAX_ROAD_CLASS = 7  # motorway … residential lose their humps and dips (tracks: 60 m smoothing)
MOUTH_NEAR_M = 30.0  # a street passing this near a tunnel mouth (not its own approach) ...
MOUTH_TOL_M = 3.0  # ... is evened out within this: the DEM there is the cutting, not the street
STEP_M = 4.0  # profile sample spacing along a line
ACROSS = (-0.35, 0.0, 0.35)  # lateral sample offsets as a share of the line width
MEDIAN_N = 5  # running median over 20 m removes single bumps (a wall cell, a kerb)
MEAN_N = 5  # then a running mean over 20 m
FLAT_CELLS, FLAT_MAX_M = 0.75, 10.0
BLEND_CELLS, BLEND_MAX_M = 1.0, 15.0
BLEND_MIN_M = 10.0  # the blend at the former 10 m LOD 0 cell
# footways and paths: a narrower bench, so a path across a hillside runs level from side to side and
# smooth along (the promenade across the Letná slope rode the 10 m cells, user 2026-12-04)
PATH_FLAT_CELLS, PATH_FLAT_MAX_M = 0.5, 5.0
PATH_BLEND_CELLS, PATH_BLEND_MAX_M = 1.0, 10.0


def sample_dem(dem: Grid, x: np.ndarray, z: np.ndarray) -> np.ndarray:
    """Bilinear DEM elevation at scene points (NaN outside the DEM)."""
    e, n = scene_to_krovak(x, z)
    return dem.sample(e, n)


def sample_dem_on(dem: Grid, x: np.ndarray, z: np.ndarray) -> np.ndarray:
    """`sample_dem`, but beyond the DEM its nearest edge value, as the terrain has it (terrain_tiles.py): a
    street that runs on over the edge keeps a level (without one a tile at the edge could not be written)."""
    e, n = scene_to_krovak(x, z)
    w, s, ea, no = dem.bounds
    half = dem.cell / 2
    return dem.sample(np.clip(e, w + half, ea - half), np.clip(n, s + half, no - half))


@dataclass
class Profiles:
    """Graded lines (scene frame) with their smoothed height profiles, indexed for nearest queries."""

    geoms: np.ndarray  # LineString per line
    half: np.ndarray  # half width (m)
    start: np.ndarray  # offset of each line's first sample in `h`
    count: np.ndarray  # samples per line (spaced STEP_M, the last one at the line end)
    length: np.ndarray
    h: np.ndarray  # smoothed heights (m Bpv)
    tree: shapely.STRtree
    portal: np.ndarray | None = None  # (n, 2) bool: the line enters a tunnel at its start / end
    portals: list | None = None  # pack/portals.py Portal objects, with their track heights
    rail: np.ndarray | None = None  # per line: a track (else a road)
    row: np.ndarray | None = None  # per line: its row in the prepared line table
    paths: Profiles | None = None  # footways and paths, graded where no road or track grades the ground
    humps: int = 0  # humps and dips flattened (pack/flatten.py)
    mouths_carried: int = 0  # road pieces held down behind a mouth's first one (carry_approaches)
    mouth_dips: int = 0  # tunnel mouths lowered under the ground over their tube (_headroom)
    aprons: list | None = None  # deck ends a ground line continues: [x, z, deck height, half width]

    def __len__(self) -> int:
        return len(self.geoms)


def profile_height(P: Profiles, line: np.ndarray, along: np.ndarray) -> np.ndarray:
    """Profile height of `line[i]` at distance `along[i]` from its start (linear between samples)."""
    f = np.clip(along / STEP_M, 0, None)
    i0 = np.minimum(np.floor(f).astype(np.int64), P.count[line] - 1)
    i1 = np.minimum(i0 + 1, P.count[line] - 1)
    s0 = np.minimum(i0 * STEP_M, P.length[line])
    s1 = np.minimum(i1 * STEP_M, P.length[line])
    t = np.where(s1 > s0, (along - s0) / np.maximum(s1 - s0, 1e-9), 0.0).clip(0, 1)
    a = P.h[P.start[line] + i0]
    b = P.h[P.start[line] + i1]
    return a + (b - a) * t
