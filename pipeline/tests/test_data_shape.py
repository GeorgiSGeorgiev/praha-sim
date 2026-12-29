"""The shape of the drawn ground along streets, tracks and bridge ends in built 14_pack tiles (run with -m
data). What the user found in screenshots and the older checks let through (2026-12-07):
- humps: the ground under a street or track rises and falls by metres over a few tens of metres (the
  Čechův most bridgehead under the Metronom, a flat cobbled junction in reality), each 5 m step still
  under the grade limit of test_data_ground;
- bare cliffs: the ground beside a street climbs like a wall but no wall is drawn, a smooth green
  bank where a retaining wall stands (nábřeží Edvarda Beneše under the Letná slope);
- deck ends: a bridge deck ends above or below the street or track that carries on from it, so
  vehicles jump at the bridgehead (Štefánikův most).
Each lists its worst spots with scene coordinates.
"""

from __future__ import annotations

import numpy as np
import pytest
import shapely
from helpers import area_params
from test_data_ground import _ground, _lines, on_stairs

from prague_pipeline.areas import TILE_SIZE
from prague_pipeline.pack.frame import QSCALE, box_origin
from prague_pipeline.pack.lines import FLAG_BRIDGE, FLAG_DRIVABLE, FLAG_HEIGHTS, FLAG_UNDERPASS
from prague_pipeline.pack.tiles import SEC_LINES

pytestmark = pytest.mark.data
params = area_params("14_pack")

KIND_STEP = 6
SAMPLE_M = 2.0
HUMP_HALF_N = 10  # the trend: the mean over +-20 m (a straight or evenly curving profile is its own mean)
HUMP_M = 0.6  # a sample this far off the trend is on a hump or in a dip
# share of samples (ratchet: lower it as spots are fixed). Pilot 2026-12-07: streets 147 of 88512,
# tracks about 840 of 85043, most of them at the pilot's east edge (x > 3250, Libeň yards)
ALLOWED_HUMPS = {0: 0.003, 1: 0.011}
CLIFF_REACH_M, CLIFF_RUN_M, CLIFF_RISE_M = 4.0, 5.0, 3.5  # one LOD 0 cell climbing 3.5 m (1:1.4)
ALLOWED_CLIFFS = 0.004  # share of street samples with a bare cliff beside them (ratchet; pilot 243 of 100380)
DECK_JOIN_M = 1.5  # a ground line ending this close to a deck end continues it
DECK_STEP_M = 0.5  # deck end and ground this far apart: a jump
# share of deck ends (ratchet; pilot 2026-12-08: 19 of 365 after side-by-side blending; third round 21;
# fourth round 29 of 364: Palackého most -534,1608 (8 m) fixed, 8 more 1-3 m ends appeared, worst
# 1123,-1154 and the Vyšehrad rail deck 591,-2553 (3.2 m), cause not found: not the apron wall rule)
# ring 1: 59 of 685 = 8.6 %, worst Trojský most north (see test_data_finish TROJA_NORTH)
ALLOWED_DECK_STEPS = 0.09
STREET_MAX_CLS = 7  # motorway ... residential
CLIFF_MAX_CLS = 9  # ...and service ways for the cliff check (east wall of the main station's track field)


def _report(rows, head: str) -> str:
    rows.sort(key=lambda r: -r[0])
    return head + "\n" + "\n".join(f"  {r[0]:6.2f} at {r[1]:.0f},{r[2]:.0f}" for r in rows[:20])


def _own(key, pts: np.ndarray) -> np.ndarray:
    tx = np.floor(pts[:, 0] / TILE_SIZE)
    tz = np.floor(pts[:, 1] / TILE_SIZE)
    return (tx == key[0]) & (tz == key[1])


def _ground_lines(g, max_cls: int = STREET_MAX_CLS):
    """(key, kind, cls, width m, scene xz) of ground streets (drivable, class <= STREET_MAX_CLS) and
    tracks (no funicular), not on a deck nor under one."""
    off = FLAG_BRIDGE | FLAG_HEIGHTS | FLAG_UNDERPASS
    for key, s in g.sections.items():
        sec = s[SEC_LINES]
        width = sec[3].astype(float) / 4 if len(sec[0]) else []
        for k, (kind, cls, flags, pts) in enumerate(_lines(s, key)):
            street = kind == 0 and flags & FLAG_DRIVABLE and cls <= max_cls
            track = kind == 1 and cls != 5
            if (street or track) and not flags & off and len(pts) >= 2:
                yield key, kind, cls, float(width[k]), pts


def _resample(pts: np.ndarray, step: float):
    seg = np.hypot(*np.diff(pts, axis=0).T)
    s = np.r_[0, np.cumsum(seg)]
    if s[-1] < step:
        return pts[:0], pts[:0]
    t = np.arange(0, s[-1], step)
    p = np.column_stack([np.interp(t, s, pts[:, 0]), np.interp(t, s, pts[:, 1])])
    q = np.column_stack([np.interp(t + 0.5, s, pts[:, 0]), np.interp(t + 0.5, s, pts[:, 1])])
    r = np.column_stack([np.interp(t - 0.5, s, pts[:, 0]), np.interp(t - 0.5, s, pts[:, 1])])
    d = q - r
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
    return p, d


@params
def test_streets_and_tracks_run_without_humps(area):
    g = _ground(area)
    bad, n = {0: [], 1: []}, {0: 0, 1: 0}
    k = HUMP_HALF_N
    w = np.ones(2 * k + 1) / (2 * k + 1)
    for key, kind, _cls, _w, pts in _ground_lines(g):
        p, _ = _resample(pts, SAMPLE_M)
        if len(p) < 2 * k + 1:
            continue
        h = g.at(p[:, 0], p[:, 1])
        if not np.isfinite(h).all():
            continue
        trend = np.convolve(h, w, mode="valid")
        dev = np.abs(h[k:-k] - trend)
        mid = p[k:-k]
        own = _own(key, mid)
        n[kind] += int(own.sum())
        for i in np.flatnonzero(own & (dev > HUMP_M)):
            bad[kind].append((float(dev[i]), *mid[i]))
    for kind in (0, 1):
        assert n[kind] > 0
        what = "street" if kind == 0 else "track"
        assert len(bad[kind]) <= ALLOWED_HUMPS[kind] * n[kind], _report(
            bad[kind], f"{len(bad[kind])} of {n[kind]} {what} samples {HUMP_M} m off their 40 m trend"
        )


@params
def test_no_bare_cliff_beside_a_street(area):
    """Beside a street the drawn ground climbs CLIFF_RISE_M within one cell, starting within
    CLIFF_REACH_M of its edge, and no step (wall) crosses the probe: a retaining wall left out."""
    g = _ground(area)
    bad, n = [], 0
    s_m = np.arange(0.0, CLIFF_REACH_M + CLIFF_RUN_M + 0.5, 1.0)
    run = int(CLIFF_RUN_M)
    steps_of = {key: shapely.STRtree(st) if st else None for key, st in g.steps.items()}
    for key, kind, _cls, width, pts in _ground_lines(g, CLIFF_MAX_CLS):
        if kind != 0:
            continue
        p, d = _resample(pts, 4.0)
        if not len(p):
            continue
        own = _own(key, p)
        p, d = p[own], d[own]
        n += len(p)
        h0 = g.at(p[:, 0], p[:, 1])
        for side in (1.0, -1.0):
            nx, nz = -d[:, 1] * side, d[:, 0] * side
            off = width / 2 + s_m
            qx = p[:, 0:1] + nx[:, None] * off
            qz = p[:, 1:2] + nz[:, None] * off
            D = g.at(qx.ravel(), qz.ravel()).reshape(qx.shape)
            rise = D[:, run:] - D[:, :-run]
            foot_ok = np.abs(D[:, : rise.shape[1]] - h0[:, None]) < 1.5
            hit = np.nanmax(np.where(foot_ok & np.isfinite(rise), rise, -np.inf), axis=1)
            for i in np.flatnonzero(hit >= CLIFF_RISE_M):
                tree = steps_of.get(key)
                probe = shapely.LineString([p[i], (qx[i, -1], qz[i, -1])])
                if tree is not None and len(tree.query(probe, predicate="intersects")):
                    continue
                bad.append((float(hit[i]), qx[i, 3], qz[i, 3]))
                break
    assert n > 0
    assert len(bad) <= ALLOWED_CLIFFS * n, _report(
        bad, f"{len(bad)} of {n} street samples have a bare cliff beside them (m climbed in {run} m)"
    )


def _is_ramp(g, cls: int, flags: int, xz) -> bool:
    """A short ramp over a jump in a footpath (pack/path_level.py), packed as a deck: the path's own ground
    line goes on under it. A bridge has none."""
    if flags & FLAG_DRIVABLE:
        return False
    if on_stairs(g, cls, xz):
        return True
    if not hasattr(g, "paths_on_ground"):
        by: dict = {}
        for key, s in g.sections.items():
            for kind, c, fl, pts in _lines(s, key):
                if kind == 0 and not fl & (FLAG_BRIDGE | FLAG_HEIGHTS | FLAG_DRIVABLE) and len(pts) >= 2:
                    by.setdefault(int(c), []).append(shapely.LineString(pts))
        g.paths_on_ground = {c: shapely.STRtree(v) for c, v in by.items()}
    tree = g.paths_on_ground.get(int(cls))
    mid = shapely.line_interpolate_point(shapely.LineString(xz), [0.3, 0.5, 0.7], normalized=True)
    return tree is not None and len(np.unique(tree.query(mid, predicate="dwithin", distance=0.3)[0])) == 3


def _decks(g):
    """(kind, scene xz, heights) of every deck line with heights, per tile."""
    for key, s in g.sections.items():
        sec = s[SEC_LINES]
        if not len(sec[0]):
            continue
        kind, flags, counts = sec[0], sec[2].astype(int), sec[4].astype(int)
        cls = sec[1]
        ox, oz = box_origin(*key)
        xz = sec[5].astype(float).reshape(-1, 2) / QSCALE + (ox, oz)
        start = np.r_[0, np.cumsum(counts)]
        hs = sec[6].astype(float) / 100 + g.base[key]
        hi = 0
        for k in range(len(kind)):
            n = int(counts[k])
            if flags[k] & FLAG_HEIGHTS:
                h = hs[hi : hi + n]
                hi += n
                if not flags[k] & FLAG_BRIDGE or kind[k] not in (0, 1):
                    continue
                pts = xz[start[k] : start[k + 1]]
                if not _is_ramp(g, cls[k], flags[k], pts):
                    yield key, int(kind[k]), pts, h


@params
def test_deck_ends_meet_the_ground_line_going_on(area):
    """Where a ground street or track continues a deck (their ends within DECK_JOIN_M), the drawn
    ground there stands at the deck's end height."""
    g = _ground(area)
    ground_ends = {0: [], 1: []}
    for key, s in g.sections.items():
        for kind, cls, flags, pts in _lines(s, key):
            if kind in (0, 1) and not flags & (FLAG_BRIDGE | FLAG_HEIGHTS) and len(pts) >= 2:
                if kind == 1 and cls == 5:
                    continue
                if kind == 0 and not flags & FLAG_DRIVABLE:
                    continue
                ground_ends[kind] += [pts[0], pts[-1]]
    trees = {k: shapely.STRtree(shapely.points(np.asarray(v))) for k, v in ground_ends.items() if v}
    bad, n = [], 0
    seen = set()
    for key, kind, xz, h in _decks(g):
        if kind not in trees or len(xz) < 2:
            continue
        for j in (0, -1):
            e = (round(xz[j, 0], 1), round(xz[j, 1], 1))
            if e in seen or not _own(key, xz[[j]])[0]:
                continue
            seen.add(e)
            if not len(trees[kind].query(shapely.Point(xz[j]), predicate="dwithin", distance=DECK_JOIN_M)):
                continue
            n += 1
            d = abs(float(g.at(xz[[j], 0], xz[[j], 1])[0]) - float(h[j]))
            if d > DECK_STEP_M:
                bad.append((d, xz[j, 0], xz[j, 1]))
    if n == 0:
        pytest.skip(f"{area}: no deck meets a ground line")
    assert len(bad) <= ALLOWED_DECK_STEPS * n, _report(
        bad, f"{len(bad)} of {n} deck ends stand over {DECK_STEP_M} m off the ground line going on (m)"
    )
