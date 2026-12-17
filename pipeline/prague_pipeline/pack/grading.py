"""Terrain grading under roads and rails, so the ground and the road agree.

Ground roads are draped on the terrain triangles of their tile. A 10 m terrain grid cannot hold a
road at the foot of a slope (the Letná embankment): one cell spans the road and the hill, so the
draped road tilts and rides bumps. Here every ground road and track gets a **smoothed longitudinal
profile** (DEM sampled along the centreline and across the carriageway, then a running median and
mean), and the terrain vertices under and beside it take that profile height:

- within `half width + FLAT_CELLS × cell` (capped at FLAT_MAX_M) of the centreline: the profile height;
- over the next `BLEND_CELLS × cell` (capped at BLEND_MAX_M): a smooth blend back to the DEM.

Each vertex follows its nearest line, so roads at different levels (a quay road under a street on
the retaining wall) keep their own heights. Bridges (own deck heights) and tunnels (not drawn) are
not graded. OSM `embankment` and `cutting` ways need no special case: the graded terrain raises or
cuts the ground to the smoothed road profile either way.
"""

from __future__ import annotations

import heapq
from dataclasses import dataclass

import numpy as np
import pandas as pd
import shapely
from shapely.ops import substring

from ..terrain import Grid
from . import flatten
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
    mouth_dips: int = 0  # tunnel mouths lowered under the ground over their tube (_headroom)
    aprons: list | None = None  # deck ends a ground line continues: [x, z, deck height, half width]

    def __len__(self) -> int:
        return len(self.geoms)


def _running(v: np.ndarray, n: int, fn) -> np.ndarray:
    """Centred running statistic with the window shrunk at the ends."""
    if len(v) < 3 or n < 2:
        return v.copy()
    k = n // 2
    out = np.empty_like(v)
    for i in range(len(v)):
        out[i] = fn(v[max(0, i - k) : i + k + 1])
    return out


RAIL_MEDIAN_N, RAIL_MEAN_N = 11, 15  # tracks: 44 m median, then 60 m mean (trains cannot ride bumps)


# footways: a 28 m median, then a 36 m mean: a promenade across a slope runs evenly instead of riding
# every wiggle of its OSM trace up and down the bank (Letná, user 2026-12-04)
PATH_MEDIAN_N, PATH_MEAN_N = 7, 9


def _smooth(v: np.ndarray, rail: bool = False, path: bool = False) -> np.ndarray:
    if path:
        return _running(_running(v, PATH_MEDIAN_N, np.median), PATH_MEAN_N, np.mean)
    if rail:
        return _running(_running(v, RAIL_MEDIAN_N, np.median), RAIL_MEAN_N, np.mean)
    return _running(_running(v, MEDIAN_N, np.median), MEAN_N, np.mean)


PATH_CLASSES = (10, 11, 12, 13)  # pedestrian, footway, cycleway, path: levels for terrain steps only


def profiles(lines: pd.DataFrame, dem: Grid, paths: bool = False) -> Profiles:
    """Profiles for ground roads (class <= GRADE_MAX_ROAD_CLASS) and all ground rail lines; with
    `paths`, for ground footways and paths instead (not graded: pack/steps.py uses them as levels).

    `lines` is the prepared table of pack/lines.py (scene geometry, kind, cls, bridge, width_m).
    """
    kind = lines["kind"].to_numpy()
    cls = lines["cls"].to_numpy()
    if paths:
        sel = ~lines["bridge"].to_numpy(dtype=bool) & (kind == KIND_ROAD) & np.isin(cls, PATH_CLASSES)
    else:
        sel = ~lines["bridge"].to_numpy(dtype=bool) & (
            ((kind == KIND_ROAD) & (cls <= GRADE_MAX_ROAD_CLASS)) | (kind == KIND_RAIL)
        )
    geoms = lines["geometry"].to_numpy()[sel]
    width = lines["width_m"].to_numpy(dtype=float)[sel]
    ok = ~shapely.is_empty(geoms) & (shapely.length(geoms) > 0.5)
    geoms, width = geoms[ok], width[ok]
    length = shapely.length(geoms)
    count = (np.ceil(length / STEP_M).astype(np.int64) + 1).clip(2)
    start = np.r_[0, np.cumsum(count)[:-1]]
    line_of = np.repeat(np.arange(len(geoms)), count)
    k = np.arange(count.sum()) - start[line_of]
    dist = np.minimum(k * STEP_M, length[line_of])
    pts = shapely.line_interpolate_point(geoms[line_of], dist)
    px, pz = shapely.get_x(pts), shapely.get_y(pts)
    # direction at each sample (from a point just ahead or behind) for the lateral offsets
    ahead = shapely.line_interpolate_point(geoms[line_of], np.minimum(dist + 1.0, length[line_of]))
    behind = shapely.line_interpolate_point(geoms[line_of], np.maximum(dist - 1.0, 0.0))
    dx = shapely.get_x(ahead) - shapely.get_x(behind)
    dz = shapely.get_y(ahead) - shapely.get_y(behind)
    dl = np.hypot(dx, dz)
    dl[dl == 0] = 1.0
    nx, nz = -dz / dl, dx / dl
    w = width[line_of]
    samples = np.stack([sample_dem(dem, px + a * w * nx, pz + a * w * nz) for a in ACROSS])
    raw = np.nanmedian(samples, axis=0)
    h = np.empty_like(raw)
    is_rail = (kind[sel] == KIND_RAIL)[ok]
    flat_ok = ~is_rail & (cls[sel][ok] <= FLATTEN_MAX_ROAD_CLASS)
    tol = np.full(len(geoms), flatten.TOL_M)
    mouth_loose = 0
    if not paths and "portal_start" in lines and "portal_end" in lines:
        # Wilsonova dipped 2.5 m into the Těšnov tram cutting beside the tube's mouth and the cover
        # over the tube stood through it, with the cars (user 2026-12-17)
        lg = lines["geometry"].to_numpy()
        mouths = np.concatenate(
            [
                shapely.get_point(lg[lines["portal_start"].to_numpy(dtype=bool)], 0),
                shapely.get_point(lg[lines["portal_end"].to_numpy(dtype=bool)], -1),
            ]
        )
        own = (lines["portal_start"].to_numpy(dtype=bool) | lines["portal_end"].to_numpy(dtype=bool))[sel][ok]
        if len(mouths):
            near, _ = shapely.STRtree(mouths).query(geoms, predicate="dwithin", distance=MOUTH_NEAR_M)
            close = np.zeros(len(geoms), dtype=bool)
            close[np.unique(near)] = True
            tol[close & ~own] = MOUTH_TOL_M
            mouth_loose = int((close & ~own & flat_ok).sum())
    humps = 0
    for i in range(len(geoms)):
        s, n = start[i], count[i]
        h[s : s + n] = _smooth(raw[s : s + n], bool(is_rail[i]), paths)
        if not paths and flat_ok[i]:  # streets and tracks run on an even grade (pack/flatten.py)
            humps += flatten.flatten(h[s : s + n], STEP_M, float(tol[i]))
    portal = None
    dips = 0
    if paths:
        P = Profiles(geoms, width / 2, start, count, length, h, shapely.STRtree(geoms))
        P.rail = is_rail
        P.row = np.flatnonzero(sel)[ok]
        return P
    if "portal_start" in lines and "portal_end" in lines:
        ps = lines["portal_start"].to_numpy(dtype=bool)[sel][ok]
        pe = lines["portal_end"].to_numpy(dtype=bool)[sel][ok]
        portal = np.column_stack([ps, pe])
        grade_max = np.where(lines["kind"].to_numpy()[sel][ok] == KIND_RAIL, RAIL_GRADE_MAX, ROAD_GRADE_MAX)
        # deck ends: a track by a bridge keeps the deck's level (no dip at the Vyšehrad and Vítkov rail
        # mouths beside their bridges: the decks ended metres above the dipped tracks, 2026-12-08)
        brg = lines["bridge"].to_numpy(dtype=bool) & np.isin(kind, (KIND_ROAD, KIND_RAIL))
        bg = lines["geometry"].to_numpy()[brg]
        deck_ends = shapely.STRtree(np.concatenate([shapely.get_point(bg, 0), shapely.get_point(bg, -1)]))
        ends = shapely.STRtree(np.concatenate([shapely.get_point(geoms, 0), shapely.get_point(geoms, -1)]))
        for i in np.flatnonzero(ps | pe):
            seg = h[start[i] : start[i] + count[i]]
            for at_end in (False, True):
                if (pe[i] if at_end else ps[i]) and len(seg) >= 2:
                    # tracks dip only as far as the least clearance needs (an underpass under a street:
                    # the Těšnov trams entered at 186 m under a junction at 188.5, user 2026-12-08);
                    # dipped to the full 7 m opening they put humps into the rails by the metro mouths
                    cap = _headroom(geoms[i], at_end, dem, bool(is_rail[i]))
                    if is_rail[i] and _track_from_deck(i, at_end, geoms, length, is_rail, ends, deck_ends):
                        cap = float("inf")  # (a deck beside the mouth, not on its track, still dips)
                    if np.isfinite(cap):
                        dips += _dip(seg, at_end, cap, float(grade_max[i]))
                    _approach(seg, at_end, float(grade_max[i]), flat=bool(grade_max[i] == RAIL_GRADE_MAX))
        dips += _shared_mouths(geoms, start, count, h, ps, pe, is_rail, grade_max)
    P = Profiles(geoms, width / 2, start, count, length, h, shapely.STRtree(geoms), portal)
    P.rail = is_rail
    P.row = np.flatnonzero(sel)[ok]
    P.portals = _portals(lines, P, dem)
    P.humps = humps
    P.mouth_loose = mouth_loose
    P.flat_tol = np.where(flat_ok, tol, np.nan)  # per line: its flatten band, NaN where not flattened
    P.mouth_dips = dips
    return P


def _portals(lines: pd.DataFrame, P: Profiles, dem: Grid) -> list:
    """Portals (pack/portals.py) with the graded track height at each mouth and the terrace level
    behind each headwall."""
    from .portals import find_portals, terrace_level

    out = find_portals(lines)
    from .portals import mark_cover

    # every road and track counts, bridges too (yard tracks over a tram underpass are mapped as bridges)
    surface = lines["kind"].isin([KIND_ROAD, KIND_RAIL]).to_numpy()
    mark_cover(out, lines["geometry"].to_numpy()[surface])
    rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
    for p in out:
        pt = shapely.Point(p.x, p.z)
        # the nearest line of the portal's own kind: a service road ending at the Těšnov tram mouths,
        # 0.1 m from the centre, gave the trams' portal its undipped street level (user 2026-12-08)
        i = P.tree.query(pt, predicate="dwithin", distance=20.0)
        i = i[rail[i] == (p.kind == KIND_RAIL)]
        if len(i):
            i = i[np.argsort(shapely.distance(P.geoms[i], pt), kind="stable")]
            line = np.array([int(i[0])])
            p.track = float(
                profile_height(P, line, np.array([shapely.line_locate_point(P.geoms[line[0]], pt)]))[0]
            )
            p.level = terrace_level(p, lambda x, z: sample_dem(dem, x, z))
    return out


RAIL_GRADE_MAX = 0.035  # a track never climbs faster than this towards a tunnel mouth
ROAD_GRADE_MAX = 0.08
APPROACH_M = 60.0
RAIL_LEVEL_M = 16.0  # a track runs level this far before its tunnel mouth (user, 2026-12-04) ...
RAIL_EASE_M = 16.0  # ... and eases back to its approach grade over this distance
PORTAL_APRON_M = 6.0  # graded ground past a tunnel mouth (at least one terrain cell)


def _track_from_deck(i, at_end, geoms, length, is_rail, ends, deck_ends) -> bool:
    """True if a bridge deck end lies on the track within RAIL_DIP_DECK_M of the mouth at line i's
    end (`at_end`) or start, following joined tracks (the Vyšehrad mouth's track reached its deck
    through a second short line)."""
    n = len(geoms)
    todo = [(i, at_end, RAIL_DIP_DECK_M)]
    seen = {i}
    while todo:
        j, from_end, budget = todo.pop()
        g, d = geoms[j], min(budget, float(length[j]))
        near = substring(g, g.length - d, g.length) if from_end else substring(g, 0, d)
        if len(deck_ends.query(near, predicate="dwithin", distance=1.5)):
            return True
        if budget <= length[j]:
            continue
        far = shapely.get_point(g, 0 if from_end else -1)
        for k in ends.query(far, predicate="dwithin", distance=0.5):
            m = int(k % n)
            if m not in seen and is_rail[m]:
                seen.add(m)
                todo.append((m, k >= n, budget - float(length[j])))  # entered at its end: walk from it
    return False


SHARED_MOUTH_M = 8.0  # a road mouth this close to a track's mouth shares its tunnel (trams in the road)


def _shared_mouths(geoms, start, count, h, ps, pe, is_rail, grade_max) -> int:
    """Road mouths no higher than the tracks entering the same tunnel (in place): the Vyšehrad road
    line, 20 m long, rose 1.6 m onto the rock at its mouth while the trams in the same tunnel stayed
    level with the embankment, and the two portals stood at different levels (user 2026-12-08)."""
    mouths = [
        (int(i), e)
        for i in np.flatnonzero(ps | pe)
        for e in (False, True)
        if (pe[i] if e else ps[i]) and count[i] >= 2
    ]

    def at(i: int, e: bool) -> tuple[shapely.Point, int]:
        return shapely.get_point(geoms[i], -1 if e else 0), int(start[i] + (count[i] - 1 if e else 0))

    rail = [at(i, e) for i, e in mouths if is_rail[i]]
    if not rail:
        return 0
    tree = shapely.STRtree([p for p, _ in rail])
    level = np.array([h[k] for _, k in rail])
    n = 0
    for i, e in mouths:
        if is_rail[i]:
            continue
        j = tree.query(at(i, e)[0], predicate="dwithin", distance=SHARED_MOUTH_M)
        if len(j):
            n += _dip(h[start[i] : start[i] + count[i]], e, float(level[j].min()), float(grade_max[i]))
    return n


HEADROOM_BEHIND_M = (6.0, 24.0)  # the ground over the tube this far past the mouth ...
HEADROOM_COVER_M = 0.5  # ... stands at least the opening's height and this above the mouth's level
RAIL_DIP_DECK_M = 40.0  # no track dips at a mouth its line reaches from a deck end within this
DIP_MAX_M = 5.0  # a mouth is lowered at most this much (more: a tunnel tag starting in an open trough)


def _headroom(g, at_end: bool, dem: Grid, rail: bool) -> float:
    """Highest level of a tunnel mouth at the end of line `g` (m): the opening fits under the ground
    over the tube behind it. On flat ground the profile drapes on the surface, so the Těšnov tunnel's
    mouth stood at street level and its headwall and backfill rose 5 m over the junction it runs
    under (user 2026-12-07). Hillside tunnels have high ground behind: no limit."""
    from .portals import DECK_M, HEIGHT, KIND_RAIL, KIND_ROAD, MIN_OPEN

    L = float(shapely.length(g))
    if L < 2.0:
        return float("inf")
    a, b = (L, L - 1.0) if at_end else (0.0, 1.0)
    p0, p1 = shapely.line_interpolate_point(g, a), shapely.line_interpolate_point(g, b)
    dx, dz = shapely.get_x(p0) - shapely.get_x(p1), shapely.get_y(p0) - shapely.get_y(p1)
    dl = float(np.hypot(dx, dz)) or 1.0
    s = np.arange(HEADROOM_BEHIND_M[0], HEADROOM_BEHIND_M[1] + 0.1, 2.0)
    over = sample_dem(dem, shapely.get_x(p0) + dx / dl * s, shapely.get_y(p0) + dz / dl * s)
    if not np.isfinite(over).any():
        return float("inf")
    clear = MIN_OPEN[KIND_RAIL] + DECK_M if rail else HEIGHT[KIND_ROAD] + HEADROOM_COVER_M
    return float(np.nanmin(over)) - clear


def _dip(seg: np.ndarray, at_end: bool, cap: float, grade: float) -> bool:
    """The profile no higher than `cap` at the mouth, falling to it at most at `grade` (in place);
    True if it was lowered."""
    v = seg[::-1] if at_end else seg  # v[0] is the mouth
    cap = max(cap, float(v[0]) - DIP_MAX_M)
    if v[0] <= cap:
        return False
    lim = cap + grade * STEP_M * np.arange(len(v))
    np.minimum(v, lim, out=v)
    return True


def _approach(seg: np.ndarray, at_end: bool, grade: float, flat: bool = False) -> None:
    """Approach to a tunnel mouth (in place): the DEM there is the hill over the tunnel, so the profile
    rose up the slope; from APPROACH_M before the mouth it may only climb at the line's grade limit,
    so the track runs on at its approach grade into a cutting."""
    v = seg[::-1] if at_end else seg  # v[0] is the mouth
    n = len(v)
    k = min(n - 1, int(APPROACH_M / STEP_M))
    ref = v[k]
    for j in range(k - 1, -1, -1):
        v[j] = min(v[j], ref + grade * (k - j) * STEP_M)
    if flat:  # tracks: level into the portal, so the rails inside the tube run flat
        a, b = int(RAIL_LEVEL_M / STEP_M), int((RAIL_LEVEL_M + RAIL_EASE_M) / STEP_M)
        for j in range(1, min(n, b)):
            t = 0.0 if j <= a else (j - a) / (b - a)
            v[j] = v[0] + (v[j] - v[0]) * t


DECK_JOIN_M = 3.0  # a ground line ending this close to a slab deck's end meets it
DECK_BLEND_MIN_M = 50.0  # the profile eases to the deck height over at least this distance ...
DECK_GRADE_MAX = 0.025  # ... and over as far as the height gap needs at this grade (rail yard approach)
DECK_BLEND_MAX_M = 150.0


def _end_key(p) -> tuple[float, float]:
    return (round(p.x, 1), round(p.y, 1))


CONTINUE_COS = 0.7  # a ground line continues a deck when it heads along it at its end


def continues_deck(P: Profiles, i: int, at_end: bool, lines: pd.DataFrame, row: int) -> bool:
    """Ground line `i` (its start or end) carries on deck `row`: same kind and class, heading along it.
    A tram passing under the main station throat had a node within DECK_JOIN_M of a slab end and was
    ramped 9 m up to the railway deck (2026-12-03)."""
    if P.row is not None:
        src = int(P.row[i])
        for col in ("kind", "cls"):
            if col in lines and lines[col].iat[src] != lines[col].iat[row]:
                return False
    g = P.geoms[i]
    L = float(g.length)
    a = g.interpolate(L if at_end else 0.0)
    b = g.interpolate(max(L - 4.0, 0.0) if at_end else min(4.0, L))
    d = lines["geometry"].iat[row]
    q = d.project(a)
    u = d.interpolate(max(q - 2.0, 0.0))
    v = d.interpolate(min(q + 2.0, d.length))
    ax, az = a.x - b.x, a.y - b.y
    dx, dz = v.x - u.x, v.y - u.y
    n = float(np.hypot(ax, az) * np.hypot(dx, dz))
    return n == 0.0 or abs(ax * dx + az * dz) / n >= CONTINUE_COS


APRON_EXTRA_M = 1.5  # the ground stands at the deck end's height this far past the line's half width ...
APRON_BLEND_CELLS = 1.0  # ... and eases back over this many cells
APRON_WALL_M = 12.0  # ... but not on the lower side of a wall this close, above its foot ...
APRON_FOOT_M = 1.0  # ... by more than this (a deck end hanging past a quay wall over the lower quay)


def add_apron(P: Profiles, x: float, z: float, h: float, half: float) -> None:
    if P.aprons is None:
        P.aprons = []
    P.aprons.append([x, z, h, half])


def deck_aprons(
    P: Profiles | None, h: np.ndarray, x: np.ndarray, z: np.ndarray, cell: float, terrace=None
) -> int:
    """The ground at a deck end that a ground street or track continues stands at the deck's height
    (in place; after grading and the terraces). Each vertex follows its nearest graded line, and at a
    crowded bridgehead that was often another line or a wall's terrace: the Čechův most deck ended 3 m
    above the junction it lands on and the trams jumped (user 2026-12-07)."""
    if P is None or not P.aprons or not len(h):
        return 0
    a = np.asarray(P.aprons, dtype=float)
    r0 = a[:, 3] + APRON_EXTRA_M
    r1 = r0 + APRON_BLEND_CELLS * cell
    tree = shapely.STRtree(shapely.buffer(shapely.points(a[:, 0], a[:, 1]), r1))
    vi, ai = tree.query(shapely.points(x, z), predicate="intersects")
    if not len(vi):
        return 0
    d = np.hypot(x[vi] - a[ai, 0], z[vi] - a[ai, 1])
    order = np.lexsort((d - r0[ai], vi))  # each vertex takes its nearest apron
    first = np.r_[True, vi[order][1:] != vi[order][:-1]]
    v, k, d = vi[order][first], ai[order][first], d[order][first]
    t = ((d - r0[k]) / (r1[k] - r0[k])).clip(0, 1)
    w = 1 - t * t * (3 - 2 * t)
    ok = np.isfinite(h[v]) & (w > 0)
    v, k, w = v[ok], k[ok], w[ok]
    # never across a retaining wall (`terrace`: pack/steps.Terrace): the Palackého most apron raised a
    # mound to the deck on the Náplavka side of the quay wall under the bridge (user 2026-12-08)
    if terrace is not None and getattr(terrace, "tree", None) is not None and len(v):
        # a deck end hanging past a quay wall over the lower quay lands on the wall's top: the Palackého
        # most deck ends 4 m out over Náplavka, and its apron raised the quay into a 9 m mound
        hang, onto = _wall_side(terrace, a[:, 0], a[:, 1], a[:, 2])
        if hang.any():
            a = a.copy()
            a[hang, :2] = onto[hang]
        reach = shapely.linestrings(np.stack([np.column_stack([x[v], z[v]]), a[k, :2]], axis=1))
        ri, _ = terrace.tree.query(reach, predicate="crosses")
        keep = np.ones(len(v), dtype=bool)
        keep[ri] = False
        v, k, w = v[keep], k[keep], w[keep]
        # nor on the lower side of a wall near it, above the wall's foot (user 2026-12-08)
        low, _ = _wall_side(terrace, x[v], z[v], a[k, 2])
        v, k, w = v[~low], k[~low], w[~low]
    h[v] = h[v] * (1 - w) + a[k, 2] * w
    return len(v)


def _wall_side(terrace, x: np.ndarray, z: np.ndarray, level: np.ndarray):
    """Per point: on the lower side of its nearest wall within APRON_WALL_M (beside it, not past its
    ends) with `level` more than APRON_FOOT_M over the wall's foot; and for those, the point 0.5 m onto
    the wall's upper side (nan elsewhere)."""
    out = np.zeros(len(x), dtype=bool)
    onto = np.full((len(x), 2), np.nan)
    if not len(x):
        return out, onto
    q = shapely.points(x, z)
    qi, si = terrace.tree.query(q, predicate="dwithin", distance=APRON_WALL_M)
    if not len(qi):
        return out, onto
    d = shapely.distance(q[qi], terrace.geoms[si])
    o = np.lexsort((d, qi))
    first = np.r_[True, qi[o][1:] != qi[o][:-1]]
    qi, si = qi[o][first], si[o][first]
    g = terrace.geoms[si]
    length = shapely.length(g)
    along = shapely.line_locate_point(g, q[qi])
    inner = (along > 0.05) & (along < length - 0.05)
    p0 = shapely.line_interpolate_point(g, np.maximum(along - 0.5, 0.0))
    p1 = shapely.line_interpolate_point(g, np.minimum(along + 0.5, length))
    p = shapely.line_interpolate_point(g, along)
    ux, uz = shapely.get_x(p1) - shapely.get_x(p0), shapely.get_y(p1) - shapely.get_y(p0)
    n = np.maximum(np.hypot(ux, uz), 1e-9)
    ux, uz = ux / n, uz / n
    rx, rz = x[qi] - shapely.get_x(p), z[qi] - shapely.get_y(p)
    lower = ux * rz - uz * rx < 0  # steps.Step: the upper side is on the left
    foot = np.array(
        [np.interp(t, terrace.cum[s], terrace.steps[s].bottom) for t, s in zip(along, si, strict=True)]
    )
    hit = inner & lower & (level[qi] > foot + APRON_FOOT_M)
    out[qi] = hit
    onto[qi[hit]] = np.column_stack([shapely.get_x(p) - uz * 0.5, shapely.get_y(p) + ux * 0.5])[hit]
    return out, onto


def meet_slab_decks(P: Profiles, lines: pd.DataFrame, bh, dem: Grid) -> int:
    """Ground tracks and roads that run onto a slab bridge (a short multi-track deck that is one
    plane, lines.BridgeHeights.planes) take the deck's height at their end and ease into it, so the
    bridge and the yard meet without steps (in place; returns how many line ends were moved).

    The ease runs along the connected ground network of the same kind (rail or road), not only along
    the line that touches the deck: a yard throat is many short lines, and easing each in isolation left
    a step at every joint further out. The offset at a point is the average of the offsets of the decks
    whose ramp reaches it, each fading linearly with the distance along the network (a blend towards the deck
    height: a point already near it barely moves)."""
    if P is None or not len(P) or not getattr(bh, "planes", None):
        return 0
    rows = np.flatnonzero(np.isin(bh.group, list(bh.planes)))
    if not len(rows):
        return 0
    geoms = lines["geometry"].to_numpy()
    ends = np.concatenate([shapely.get_point(geoms[rows], 0), shapely.get_point(geoms[rows], -1)])
    end_rows = np.concatenate([rows, rows])
    tree = shapely.STRtree(ends)
    rail = P.rail if P.rail is not None else np.zeros(len(P), dtype=bool)
    keys = [(_end_key(shapely.get_point(g, 0)), _end_key(shapely.get_point(g, -1))) for g in P.geoms]
    at_node: dict[tuple[tuple[float, float], bool], list[int]] = {}
    for i, (ka, kb) in enumerate(keys):
        at_node.setdefault((ka, bool(rail[i])), []).append(i)
        at_node.setdefault((kb, bool(rail[i])), []).append(i)
    # sources: (line, end index 0/1, offset at the deck end)
    sources = []
    for i, g in enumerate(P.geoms):
        for at_end in (False, True):
            p = shapely.get_point(g, -1 if at_end else 0)
            hit = tree.query_nearest(p, max_distance=DECK_JOIN_M)
            if not len(hit):
                continue
            row = int(end_rows[int(hit[0])])
            if not continues_deck(P, i, at_end, lines, row):
                continue
            target = float(bh.heights(row, np.array([[p.x, p.y]]), dem)[0])
            seg = P.h[P.start[i] : P.start[i] + P.count[i]]
            v0 = seg[-1] if at_end else seg[0]
            if np.isfinite(target) and np.isfinite(v0):
                sources.append((i, int(at_end), target, target - v0))
                add_apron(P, p.x, p.y, target, float(P.half[i]))
    # ramps[line] = (entry end, distance from the deck to that end, deck height, ramp length)
    ramps: dict[int, list[tuple[int, float, float, float]]] = {}
    for i0, e0, target, delta in sources:
        ramp = float(np.clip(abs(delta) / DECK_GRADE_MAX, DECK_BLEND_MIN_M, DECK_BLEND_MAX_M))
        done: set[tuple[int, int]] = set()  # (line, entry end) reached, nearest first
        heap = [(0.0, i0, e0)]
        while heap:
            d, i, e = heapq.heappop(heap)
            if d >= ramp or (i, e) in done:
                continue
            done.add((i, e))
            ramps.setdefault(i, []).append((e, d, target, ramp))
            far = d + float(P.length[i])
            other = keys[i][0 if e else 1]  # the node at the line's far end
            if far < ramp:
                for j in at_node.get((other, bool(rail[i])), []):
                    if j != i:
                        heapq.heappush(heap, (far, j, 0 if keys[j][0] == other else 1))
    # each point blends towards the deck height, not by the gap at the deck end: a track end in a street
    # cutting (203 m) under a slab at 212 m added +9 m along a ramp whose track was already at 210 m, and
    # the throat tracks stood up to 4 m apart side by side (user 2026-12-03)
    for i, rs in ramps.items():
        n, length = int(P.count[i]), float(P.length[i])
        s = np.minimum(np.arange(n) * STEP_M, length)
        seg = P.h[P.start[i] : P.start[i] + n]
        num, den = np.zeros(n), np.zeros(n)
        for e, d, target, ramp in rs:
            w = np.clip(1.0 - (d + (length - s if e else s)) / ramp, 0.0, 1.0)
            num += w * (target - seg)
            den += w
        seg += np.where(den > 0, num / np.maximum(den, 1.0), 0.0)
    return len(sources)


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


def grade(P: Profiles | None, h: np.ndarray, x: np.ndarray, z: np.ndarray, cell: float) -> int:
    """Grade terrain heights `h` (in place) at scene points (x, z) of a grid with this cell size,
    then shape the ground around tunnel portals (pack/portals.py).

    Returns the number of vertices changed.
    """
    if P is None or not len(P) or not len(h):
        return 0
    v, target, wgt, edge = _grade_lines(P, h, x, z, cell, apply=False)
    if P.paths is not None and len(P.paths):
        # a footway takes the vertices nearer its edge than any road's, outside the roads' flat margins
        # (a pavement beside a street stays on the street; a path on the bank above the embankment road
        # is no longer pulled down by the road's blend, user 2026-12-04)
        pv, pt, pw, pe = _grade_lines(
            P.paths,
            h,
            x,
            z,
            cell,
            PATH_FLAT_CELLS,
            PATH_FLAT_MAX_M,
            PATH_BLEND_CELLS,
            PATH_BLEND_MAX_M,
            apply=False,
        )
        road_e = np.full(len(h), np.inf)
        road_w = np.zeros(len(h))
        road_e[v], road_w[v] = edge, wgt
        mine = (pe < road_e[pv]) & (road_w[pv] < 1.0)
        pv, pt, pw = pv[mine], pt[mine], pw[mine]
        taken = np.zeros(len(h), dtype=bool)
        taken[pv] = True
        keep = ~taken[v]
        v, target, wgt = v[keep], target[keep], wgt[keep]
        h[pv] = h[pv] * (1 - pw) + pt * pw
    h[v] = h[v] * (1 - wgt) + target * wgt
    n = len(v) + (len(pv) if P.paths is not None and len(P.paths) else 0)
    if P.portals:
        from .portals import BANK_LINE_GAP_M, shape_terrain

        def on_line(px: np.ndarray, pz: np.ndarray) -> np.ndarray:
            (src, line), dist = P.tree.query_nearest(
                shapely.points(px, pz), max_distance=20.0, return_distance=True, all_matches=False
            )
            out = np.zeros(len(px), dtype=bool)
            out[src] = dist - P.half[line] < BANK_LINE_GAP_M
            return out

        n += shape_terrain(P.portals, h, x, z, cell, on_line)
    return n


def _grade_lines(
    P: Profiles,
    h: np.ndarray,
    x: np.ndarray,
    z: np.ndarray,
    cell: float,
    flat_cells: float = FLAT_CELLS,
    flat_max: float = FLAT_MAX_M,
    blend_cells: float = BLEND_CELLS,
    blend_max: float = BLEND_MAX_M,
    skip: np.ndarray | None = None,
    apply: bool = True,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Vertices within reach of the profiles with their target height, weight and distance beyond the
    nearest line's edge; with `apply`, `h` is graded towards them in place."""
    none = (np.empty(0, dtype=np.int64), np.empty(0), np.empty(0), np.empty(0))
    flat = min(flat_cells * cell, flat_max)
    # the side slope of a road bed keeps its width in metres since LOD 0 went from 10 to 5 m cells
    # (2026-12-07): narrower blends made short steep ramps beside every road
    blend = min(max(blend_cells * cell, BLEND_MIN_M), blend_max)
    reach = float(P.half.max()) + flat + blend
    pts = shapely.points(x, z)
    # each vertex follows the line whose edge is nearest (not its centreline): a wide road beside a
    # narrow track keeps its whole carriageway, and the switch between them lies mid-way between their
    # edges, where pack/steps.py puts a terrain step when they are at different levels
    vi, li = P.tree.query(pts, predicate="dwithin", distance=reach)
    if skip is not None and len(vi):
        keep = ~skip[vi]
        vi, li = vi[keep], li[keep]
    if not len(vi):
        return none
    e = shapely.distance(pts[vi], P.geoms[li]) - P.half[li]
    order = np.lexsort((e, vi))
    first = np.r_[True, vi[order][1:] != vi[order][:-1]]
    v, line = vi[order][first], li[order][first]
    edge = e[order][first]  # distance beyond the carriageway edge (negative on the road)
    near = edge <= flat + blend
    v, line, edge = v[near], line[near], edge[near]
    if not len(v):
        return none
    along = shapely.line_locate_point(P.geoms[line], pts[v])
    if P.portal is not None:
        # past a tunnel mouth the ground is the hill over the tunnel: keep it, so the portal stands in
        # its cutting instead of a notch graded into the hillside
        past = np.zeros(len(v), dtype=bool)
        for k, at_end in ((0, False), (1, True)):
            m = P.portal[line, k] & ((along >= P.length[line] - 0.05) if at_end else (along <= 0.05))
            if not m.any():
                continue
            g = P.geoms[line[m]]
            e = shapely.get_point(g, -1 if at_end else 0)
            f = shapely.line_interpolate_point(
                g, np.maximum(P.length[line[m]] - 1.0, 0) if at_end else np.minimum(1.0, P.length[line[m]])
            )
            dx, dz = shapely.get_x(e) - shapely.get_x(f), shapely.get_y(e) - shapely.get_y(f)
            vx, vz = shapely.get_x(pts[v[m]]) - shapely.get_x(e), shapely.get_y(pts[v[m]]) - shapely.get_y(e)
            # the cutting runs one cell past the mouth, so the hill rises behind the portal's headwall
            past[np.flatnonzero(m)[(vx * dx + vz * dz) > max(cell, PORTAL_APRON_M)]] = True
        v, line, edge, along = v[~past], line[~past], edge[~past], along[~past]
        if not len(v):
            return none
    target = profile_height(P, line, along)
    t = ((edge - flat) / blend).clip(0, 1)
    wgt = 1 - t * t * (3 - 2 * t)  # 1 on the road and the flat margin, smoothstep to 0
    ok = np.isfinite(target)
    v, target, wgt, edge = v[ok], target[ok], wgt[ok], edge[ok]
    if apply:
        h[v] = h[v] * (1 - wgt) + target * wgt
    return v, target, wgt, edge


# Roads at an underpass (a tube under the streets, pack/portals.py Portal.under; the tram underpass at
# Těšnov, user 2026-12-08: "the road on the upper level is still very humpy ... should lay on the level
# above the top of the tunnel section and should be flat"). The street behind the north tram mouth was
# graded 2.7 m under the tube's crown, so the terrace behind the headwall (at its top) and the street's
# own level alternated under the carriageway and the cars rode bumps of up to 2.7 m.
UNDER_RAISE_GRADE = 0.06  # a road raised over a tube eases back to its own profile at this grade
UNDER_NEAR_M = 40.0  # roads this close to an underpass mouth lie on their own profile (last pass)
UNDER_MARGIN_TOP_M = 0.3  # over the tube a road's margin claims up to the headwall top plus this


def _under(P: Profiles) -> list:
    return [p for p in (P.portals or []) if p.under and np.isfinite(p.track)]


def raise_roads_over_underpasses(P: Profiles | None) -> dict:
    """Road profiles (not tracks, not the portal's own approach) crossing the tube right behind an
    underpass headwall (out to the backfill) lie at least on the tube's crown plus its deck there,
    easing back at UNDER_RAISE_GRADE (in place on P.h). Only raised: rails and the mouths keep their
    levels."""
    from .portals import BACKFILL_BLEND_M, BACKFILL_M, DECK_M, WALL_SIDE_M

    out = {"roads": 0, "raised_max_m": 0.0, "x_z_m": []}
    if P is None or not len(P):
        return out
    rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
    for p in _under(P):
        rx, rz = -p.dz, p.dx
        w = p.half + WALL_SIDE_M
        a1 = BACKFILL_M + BACKFILL_BLEND_M
        tube = shapely.Polygon(
            [
                (p.x + p.dx * a + rx * s * w, p.z + p.dz * a + rz * s * w)
                for a, s in ((0, -1), (0, 1), (a1, 1), (a1, -1))
            ]
        )
        mouth = shapely.Point(p.x, p.z)
        need = p.crown + DECK_M
        for i in P.tree.query(tube, predicate="intersects"):
            i = int(i)
            g = P.geoms[i]
            if (
                rail[i]
                or min(mouth.distance(shapely.get_point(g, 0)), mouth.distance(shapely.get_point(g, -1)))
                <= p.half + 1.0
            ):
                continue  # a track, or a line entering this mouth (a service road ending at it)
            part = shapely.intersection(g, shapely.buffer(tube, float(P.half[i])))
            if part.is_empty:
                continue
            ends = shapely.line_locate_point(g, shapely.points(shapely.get_coordinates(part)))
            a, b = float(ends.min()), float(ends.max())
            seg = P.h[P.start[i] : P.start[i] + P.count[i]]
            s = np.minimum(np.arange(len(seg)) * STEP_M, P.length[i])
            off = np.maximum(np.maximum(a - s, s - b), 0.0)
            lift = need - UNDER_RAISE_GRADE * off - seg
            if lift.max() <= 0.02:
                continue
            np.maximum(seg, need - UNDER_RAISE_GRADE * off, out=seg)
            out["roads"] += 1
            out["raised_max_m"] = max(out["raised_max_m"], round(float(lift.max()), 2))
            if len(out["x_z_m"]) < 20:
                m = g.interpolate((a + b) / 2)
                out["x_z_m"].append([round(m.x), round(m.y), round(float(lift.max()), 1)])
    return out


def roads_on_their_level(
    P: Profiles | None,
    h: np.ndarray,
    x: np.ndarray,
    z: np.ndarray,
    cell: float,
    claimed: np.ndarray | None = None,
) -> int:
    """Near an underpass mouth, every vertex whose nearest graded line (by its edge) is a road and that
    lies on the road or its flat margin (not on a deck end's apron; over the tube its margin only up
    to the headwall top) takes the road's profile height (in place; the last ground pass before the
    trenches, so a terrace or a wall's level beside it never bumps the carriageway). Tracks keep
    theirs. Returns how many changed."""
    from .portals import BACKFILL_BLEND_M, BACKFILL_M

    if P is None or not len(P) or not len(h):
        return 0
    under = _under(P)
    if not under:
        return 0
    near = np.zeros(len(h), dtype=bool)
    for p in under:
        near |= np.hypot(x - p.x, z - p.z) < UNDER_NEAR_M
    # a deck end's apron keeps the deck's height (Letná: deck ends 1.2 m off their street)
    for ax, az, _ah, ahalf in P.aprons or []:
        near &= np.hypot(x - ax, z - az) >= ahalf + APRON_EXTRA_M + APRON_BLEND_CELLS * cell
    idx = np.flatnonzero(near)
    if not len(idx):
        return 0
    flat = min(FLAT_CELLS * cell, FLAT_MAX_M)
    pts = shapely.points(x[idx], z[idx])
    vi, li = P.tree.query(pts, predicate="dwithin", distance=float(P.half.max()) + flat)
    if not len(vi):
        return 0
    e = shapely.distance(pts[vi], P.geoms[li]) - P.half[li]
    order = np.lexsort((e, vi))
    first = np.r_[True, vi[order][1:] != vi[order][:-1]]
    v, line, edge = vi[order][first], li[order][first], e[order][first]
    rail = P.rail if P.rail is not None else np.zeros(len(P.geoms), dtype=bool)
    # over the tube behind a headwall a road's margin claims only up to the headwall top: a road
    # alongside at the higher street lifted the backfill 2.25 m (Těšnov north mouth), while the street
    # crossing the south mouth needs its margin (a 2.2 m step at the approach wall's run behind it)
    xs, zs = x[idx[v]], z[idx[v]]
    cap = np.full(len(v), np.inf)
    for p in under:
        a = (xs - p.x) * p.dx + (zs - p.z) * p.dz
        sd = (xs - p.x) * -p.dz + (zs - p.z) * p.dx
        over = (a >= 0) & (a <= BACKFILL_M + BACKFILL_BLEND_M) & (np.abs(sd) <= p.half)
        cap[over] = np.minimum(cap[over], p.top + UNDER_MARGIN_TOP_M)
    # a mouth's own approach (a line ending at it) lies in the cutting: its margin reached over the
    # approach walls and pulled their tops down to the road (wall gaps by the road tunnels, 2026-12-09)
    own = np.zeros(len(P.geoms), dtype=bool)
    for p in under:
        mouth = shapely.Point(p.x, p.z)
        for li in P.tree.query(mouth, predicate="dwithin", distance=p.half + 1.0):
            g = P.geoms[int(li)]
            if (
                min(mouth.distance(shapely.get_point(g, 0)), mouth.distance(shapely.get_point(g, -1)))
                <= p.half + 1.0
            ):
                own[int(li)] = True
    ok = (edge <= flat) & ~rail[line] & ~own[line]
    v, line, cap, edge = v[ok], line[ok], cap[ok], edge[ok]
    if not len(v):
        return 0
    target = profile_height(P, line, shapely.line_locate_point(P.geoms[line], pts[v]))
    keep = (edge <= 0.0) | (target <= cap)
    v, target = v[keep], target[keep]
    fin = np.isfinite(target)
    k = idx[v[fin]]
    changed = int((np.abs(h[k] - target[fin]) > 0.01).sum())
    h[k] = target[fin]
    if claimed is not None:
        claimed[k] = True  # (portals.trenches leaves them beside an opening)
    return changed
