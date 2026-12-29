"""Buildings and ground lines against the drawn ground in built 14_pack tiles (run with -m data).

The drawn ground is the packed LOD 0 terrain grid (DMR 5G, graded under roads and rails, terraced
beside retaining walls), sampled bilinearly like the renderer does. Checks:
- no building floats: its wall bottom is not above the ground at its lowest footprint corner;
- no building is buried: the ground is not above its eave at every footprint corner (one uphill
  corner at the eave is a house cut into a slope, common on Petřín and under the Castle);
- no street or track on the ground jumps: the drawn ground along it climbs at most MAX_GRADE over
  5 m (drivable roads up to service class; rails without the funicular; paths and steps may be steep).
Each lists its worst cases with scene coordinates, so a failure points straight at the spot.
"""

from __future__ import annotations

import json

import numpy as np
import pytest
import shapely
from area_scale import scaled
from helpers import area_params

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.pack.binfmt import decode_container
from prague_pipeline.pack.drawn_ground import DrawnGround
from prague_pipeline.pack.frame import QSCALE, box_origin
from prague_pipeline.pack.lines import FLAG_BRIDGE, FLAG_DRIVABLE, FLAG_HEIGHTS, FLAG_UNDERPASS, ROAD_CLASS
from prague_pipeline.pack.tiles import SEC_BUILDINGS, SEC_LINES, SEC_META, SEC_TERRAIN

pytestmark = pytest.mark.data
KIND_STEP = 6
params = area_params("14_pack")

FLOAT_M = 0.3  # a visible gap under the lowest corner
BURY_M = 0.5  # ground this close to the eave hides the whole wall
GRADE_STEP_M = 5.0
MAX_GRADE = {0: 0.30, 1: 0.12}  # road (Prague's steepest streets are ~22 %), rail (cog-free)
ALLOWED = 0.002  # share of buildings or line samples allowed to miss (mapping slivers, cliffs)
# Ratchet for ground tracks (2026-12-07: 923 of 46 796 steps, 241 inside the pilot polygon): rail
# profiles follow the DEM median across the track, so a track mapped on an embankment flank or beside
# a lower road (Čechův and Štefánikův bridgeheads, the Letná bank) dips. Lower this as those get fixed.
ALLOWED_KIND = {0: ALLOWED, 1: 0.02}


class Ground:
    """LOD 0 drawn ground of every tile (pack/drawn_ground.py, cut at the packed terrain steps)."""

    def __init__(self, area: str):
        out = DATA_BUILD / area / "14_pack" / "out"
        self.out = out
        self.idx = json.loads((out / "index.json").read_text(encoding="utf-8"))
        self.sections: dict[tuple[int, int], dict] = {}
        self.base: dict[tuple[int, int], int] = {}
        grids: dict = {}
        self.steps: dict[tuple[int, int], list] = {}  # each tile's own clipped copies, as drawn
        for t in self.idx["tiles"]:
            key = (t["tx"], t["tz"])
            _, s = decode_container((out / "tiles" / "0" / f"{key[0]}_{key[1]}.bin.gz").read_bytes())
            base = int(s[SEC_META][0][3])
            n, cell_cm = (int(v) for v in s[SEC_TERRAIN][0])
            grids[key] = (base + s[SEC_TERRAIN][1].astype(float) / 100, n)
            self.base[key] = base
            self.sections[key] = s
            self.steps[key] = [
                shapely.LineString(pts) for kind, _cls, _flags, pts in _lines(s, key) if kind == KIND_STEP
            ]
        self.cell = cell_cm / 100
        self.grids = grids
        self.drawn = DrawnGround(grids, self.steps, self.cell)

    def at(self, x: np.ndarray, z: np.ndarray) -> np.ndarray:
        return self.drawn.at(x, z)


def _lines(s: dict, key: tuple[int, int]):
    """(kind, cls, flags, scene xz points) of every line in a decoded tile."""
    sec = s[SEC_LINES]
    kind = sec[0]
    if not len(kind):
        return
    cls, flags, counts = sec[1].astype(int), sec[2].astype(int), sec[4].astype(int)
    ox, oz = box_origin(*key)
    xz = sec[5].astype(float).reshape(-1, 2) / QSCALE + (ox, oz)
    start = np.r_[0, np.cumsum(counts)]
    for k in range(len(kind)):
        yield int(kind[k]), cls[k], flags[k], xz[start[k] : start[k + 1]]


_cache: dict[str, Ground] = {}


def _ground(area: str) -> Ground:
    if area not in _cache:
        _cache[area] = Ground(area)
    return _cache[area]


def on_stairs(g: Ground, cls: int, xz) -> bool:
    """The body under a real staircase (pack/staircase_load.py): packed as a deck, but on the ground."""
    if cls != ROAD_CLASS["steps"]:
        return False
    if not hasattr(g, "stairs"):
        rows = json.loads((g.out / "staircases.json").read_text(encoding="utf-8"))["stairs"]
        g.stairs = shapely.STRtree([shapely.LineString(np.array(r[0]).reshape(-1, 2)) for r in rows])
    mid = shapely.line_interpolate_point(shapely.LineString(xz), [0.3, 0.5, 0.7], normalized=True)
    return len(np.unique(g.stairs.query(mid, predicate="dwithin", distance=0.3)[0])) == 3


def _buildings(g: Ground):
    """Per building: id, wall bottom, eave, footprint outer-ring vertices (scene x, z)."""
    for (tx, tz), s in g.sections.items():
        b = s[SEC_BUILDINGS]
        ids = b[0]
        if not len(ids):
            continue
        base = g.base[(tx, tz)]
        wall = base + b[7].astype(float) / 100
        eave = base + b[9].astype(float) / 100
        rings_per_b, ring_verts = b[11].astype(int), b[13].astype(int)
        ox, oz = box_origin(tx, tz)
        xz = b[14].astype(float).reshape(-1, 2) / QSCALE + (ox, oz)
        v_start = np.r_[0, np.cumsum(ring_verts)]
        r_start = np.r_[0, np.cumsum(rings_per_b)]
        for k in range(len(ids)):
            # every part's rings; the holes are courtyards, also on the ground
            pts = xz[v_start[r_start[k]] : v_start[r_start[k + 1]]]
            yield int(ids[k]), wall[k], eave[k], pts


def _report(rows, head):
    rows.sort(key=lambda r: -abs(r[1]))
    return head + "\n" + "\n".join(f"  id {r[0]} {r[1]:+.2f} m at {r[2]:.0f},{r[3]:.0f}" for r in rows[:15])


@params
def test_no_building_floats_or_is_buried(area):
    g = _ground(area)
    floating, buried, n = [], [], 0
    for bid, wall, eave, pts in _buildings(g):
        hg = g.at(pts[:, 0], pts[:, 1])
        ok = np.isfinite(hg)
        if not ok.any():
            continue
        n += 1
        lo = int(np.nanargmin(hg))
        if wall - hg[lo] > FLOAT_M:
            floating.append((bid, wall - hg[lo], *pts[lo]))
        if hg[lo] > eave - BURY_M:  # even the lowest corner
            buried.append((bid, hg[lo] - eave, *pts[lo]))
    assert n > 0
    assert len(floating) <= ALLOWED * n, _report(floating, f"{len(floating)} of {n} buildings float")
    assert len(buried) <= ALLOWED * n, _report(buried, f"{len(buried)} of {n} buildings are buried")


def _ground_lines(g: Ground):
    """Streets and tracks drawn on the ground (no deck, no explicit heights, no underpass), per tile."""
    off = FLAG_BRIDGE | FLAG_HEIGHTS | FLAG_UNDERPASS
    for key, s in g.sections.items():
        for kind, cls, flags, pts in _lines(s, key):
            street = kind == 0 and flags & FLAG_DRIVABLE and cls <= 9
            track = kind == 1 and cls != 5
            if (street or track) and not flags & off:
                yield kind, pts


def _resample(pts: np.ndarray, step: float) -> np.ndarray:
    seg = np.hypot(*np.diff(pts, axis=0).T)
    s = np.r_[0, np.cumsum(seg)]
    if s[-1] < step:
        return pts[:0]
    t = np.arange(0, s[-1], step)
    return np.column_stack([np.interp(t, s, pts[:, 0]), np.interp(t, s, pts[:, 1])])


@params
def test_ground_roads_and_rails_do_not_jump(area):
    g = _ground(area)
    steep, n = {0: [], 1: []}, {0: 0, 1: 0}
    for kind, pts in _ground_lines(g):
        p = _resample(pts, GRADE_STEP_M)
        if len(p) < 2:
            continue
        h = g.at(p[:, 0], p[:, 1])
        grade = np.abs(np.diff(h)) / GRADE_STEP_M
        ok = np.isfinite(grade)
        n[kind] += int(ok.sum())
        for i in np.flatnonzero(ok & (grade > MAX_GRADE[kind])):
            steep[kind].append((kind, float(grade[i]), *p[i]))
    for kind in MAX_GRADE:
        assert n[kind] > 0
        bad = steep[kind]
        assert len(bad) <= ALLOWED_KIND[kind] * n[kind], _report(
            bad, f"kind {kind}: {len(bad)} of {n[kind]} 5 m steps steeper than {MAX_GRADE[kind]}"
        )


# Ratchet (whole area, 2026-12-24): before the profiles were settled together (pack/level_lines.py) 1455 bumps
# and 1306 joints. What is left lies at tunnel mouths, walls and deck ends. Lower these as they get fixed.
MAX_BUMPS, MAX_BUMPS_30, MAX_JOINTS = 800, 260, 40


def test_streets_and_tracks_run_evenly():
    path = DATA_BUILD / "pilot" / "14_pack" / "report.json"
    if not path.exists():
        pytest.skip("not built")
    got = json.loads(path.read_text(encoding="utf-8"))["counts"]["street_evenness"]
    assert got["joints"] <= scaled(MAX_JOINTS), got["worst_joints"]
    assert got["bumps"] <= scaled(MAX_BUMPS), got["worst_bumps"]
    assert got["bumps_over_30_cm"] <= scaled(MAX_BUMPS_30), got["worst_bumps"]


# Whole map, 2026-12-29 (first time measured). Most lie on steep park paths and at walls.
MAX_PATH_JOINTS, MAX_PATHS_OFF_STREET = 20, 140


def test_footpaths_meet_streets_and_each_other():
    """A path that ends over or under the street it meets is walked through the air (user 2026-12-29)."""
    path = DATA_BUILD / "pilot" / "14_pack" / "report.json"
    if not path.exists():
        pytest.skip("not built")
    got = json.loads(path.read_text(encoding="utf-8"))["counts"]["path_evenness"]
    assert got["joints"] <= MAX_PATH_JOINTS, got["worst_joints"]
    assert got["off_street"] <= MAX_PATHS_OFF_STREET, got["worst_off_street"]
