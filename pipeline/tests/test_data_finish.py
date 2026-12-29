"""Finish of walls, bridges, portals and open ground in built 14_pack tiles (run with -m data).

What the user still found in screenshots after the shape checks (2026-12-07, second round), each as a
rule that catches the whole class of fault, not one spot:
- wall tops in teeth: the ground right behind a wall kept the hillside's heights, so the coping ran
  in a saw blade and pyramids stood behind it (the main station's east wall, Vítkov, Letná);
- holes in walls: two pieces of one wall end within GAP_M of each other with a bare cliff between and
  no line crossing there (the old split check looked only 14 m far);
- railings inside a bridge: a railing standing on a deck where another deck goes on at its level
  (curved slip-lane and tram decks at the Štefánikův and Hlávkův bridgeheads, Jiráskův most);
- decks side by side a step apart (a pavement deck below its carriageway);
- portal approaches off the mouth's level (spikes in front of the Letná tunnel);
- closed pits in open ground (a construction pit still in the DEM: Letná plain);
- deck ends standing metres over the line going on (the viaduct by Bubny, 8 m).
More in test_data_bridges.py.
Each lists its worst spots with scene coordinates.
"""

from __future__ import annotations

import json

import numpy as np
import pytest
import shapely
from helpers import area_params
from test_data_ground import _ground, _lines, on_stairs
from test_data_shape import _decks, _is_ramp, _own, _report
from test_data_walls import WALL_MIN_M, _along, _planned

from prague_pipeline.areas import DATA_BUILD, TILE_SIZE
from prague_pipeline.pack import steps
from prague_pipeline.pack.frame import QSCALE, box_origin
from prague_pipeline.pack.lines import FLAG_BRIDGE, FLAG_DRIVABLE, FLAG_HEIGHTS, FLAG_UNDERPASS
from prague_pipeline.pack.tiles import SEC_LINES

pytestmark = pytest.mark.data
params = area_params("14_pack")

KIND_PARAPET = 7
NO_PARAPET = 32 | 64
# wall tops: the ground just behind the wall line against its own running mean
TOP_OFF_M = 0.6
TOP_WINDOW = 9  # samples (1 m apart)
TOOTH_M = 0.4
# share of wall-top samples (ratchet; 2026-12-08: local 1524 of 35209, CI 1602 of 35440; third round: local
# 1927 of 36362, wall tops now come down at free ends and walls go on under bridges; sixth round: local
# 2096 of 37259, 2040 before: tunnel headwalls now win the corner cells they share with approach walls,
# whose tops notch there instead of the ground sloping across the opening; CI 2128 of 37305 = 5.70 % with
# the headwall runs past walled sides kept uncut by crossing roads; CI 2180 of 37352 = 5.84 % once step
# pieces meeting at a corner across a short gap were joined (Hlavní nádraží, 2026-12-17): their tops
# meet at the corner; fix round 2026-12-23: local 2290 of 37922 = 6.04 %, 52 new walls under bridge ends
# (one sample in eight of theirs is a tooth) and more walls kept to the drawn ground. The worst are old:
# walls with stretches drawn with their upper side on the wrong hand, docs/FIX_ROUND_REPORT.md "Open")
# 0.062 until 2026-12-24: walls beside tunnel mouths climb to the street and the headwall since then, and
# the climb counts (CI 2477 of 38888; looked at: the worst places draw as before)
# (0.066 until 2026-12-29: 6.604 % with the railway banks of the east, on the newer map data CI builds from)
ALLOWED_TEETH = 0.07
# holes: free ends of two tall pieces heading on within GAP_M, a cliff between, nothing crossing
GAP_M = steps.GAP_BRIDGE_M
HOLE_SHARE = 0.5  # the drawn ground across the gap still differs by this share of the wall's height
ALLOWED_HOLES = 10  # (ratchet)
# railings: a point OUT_M outside a railing lies on another deck within LEVEL_M of the railing's base
OUT_M = 1.0
LEVEL_M = 1.0
ALLOWED_INNER_RAILING = 0.012  # share of railing vertices (ratchet; 107 of 12739 on 2026-12-08)
# decks side by side: pads closer than PAD_GAP_M at similar heights differ by more than STEP_M
PAD_GAP_M, SIMILAR_M, STEP_M = 2.0, 1.5, 0.3
ALLOWED_DECK_PAIRS = 0.03  # share of deck vertices beside another deck (ratchet)
# portals: the drawn ground on the approach, 2-12 m in front of the headwall, at the mouth's level
APPROACH_M = (6.0, 14.0)  # from one LOD 0 cell out: the headwall step cuts the cell at the mouth
APPROACH_TOL_M = 0.5
ROAD_RAMP = 0.09  # the steepest a road is graded towards a tunnel (pack/under.py BURY_GRADE)
# (ratchet; ring 1: two more at Pankrác by 0.6 m; pilot 2026-12-22: 4, worst two rail mouths 20 m apart at
# 1124, 1986, 2.6 m)
ALLOWED_PORTALS = 6
# pits: ground this much below the lowest point of a ring around it, in every direction
PIT_RING_M = (30.0, 60.0)
PIT_DEPTH_M = 3.0
PIT_GRID_M = 5.0
PIT_MIN_M2 = 1000.0  # smaller: a sunken courtyard, an underpass ramp (the Letná works pit: about 1 ha)
ALLOWED_PITS = 6  # clusters (ratchet)
# the junction at the north end of Trojský most is a building pit in DMR 5G, 8 m under the bridge; what it
# was filled up to later is not known (docs/m9-todo.md)
TROJA_NORTH = (1030.0, -2911.0)
DECK_END_MAX_M = 3.5  # no deck end stands more than this off the line going on (shape check: share)


def _tile_lines(g, kinds):
    """(key, kind, cls, flags, width m, scene xz, heights or None) of lines of the given kinds."""
    for key, s in g.sections.items():
        sec = s[SEC_LINES]
        if not len(sec[0]):
            continue
        kind, cls, flags, width, counts = sec[0], sec[1], sec[2].astype(int), sec[3], sec[4].astype(int)
        ox, oz = box_origin(*key)
        xz = sec[5].astype(float).reshape(-1, 2) / QSCALE + (ox, oz)
        start = np.r_[0, np.cumsum(counts)]
        hs = sec[6].astype(float) / 100 + g.base[key]
        hi = 0
        for k in range(len(kind)):
            n = int(counts[k])
            h = None
            if flags[k] & FLAG_HEIGHTS:
                h = hs[hi : hi + n]
                hi += n
            if int(kind[k]) in kinds:
                yield (
                    key,
                    int(kind[k]),
                    int(cls[k]),
                    int(flags[k]),
                    float(width[k]) / 4,
                    xz[start[k] : start[k + 1]],
                    h,
                )


@params
def test_wall_tops_run_smooth(area):
    """The ground just behind each wall (its coping) follows a smooth line, not teeth."""
    g = _ground(area)
    planned = [a for a in _planned(area) if (a[:, 2] - a[:, 3]).max() >= WALL_MIN_M]
    free = steps.free_ends(np.array([shapely.LineString(a[:, :2]) for a in planned], dtype=object))
    teeth, total = [], 0
    k = np.ones(TOP_WINDOW) / TOP_WINDOW
    for a, (fs, fe) in zip(planned, free, strict=True):
        trim = 2.0 + g.cell
        p, d = _along(shapely.LineString(a[:, :2]), 1.0, trim if fs else 0.0, trim if fe else 0.0)
        if len(p) < TOP_WINDOW + 2:
            continue
        nrm = np.column_stack([-d[:, 1], d[:, 0]])  # the upper side is on the left
        h = g.at(*(p + nrm * TOP_OFF_M).T)
        if not np.isfinite(h).all():
            continue
        pad = TOP_WINDOW // 2
        mean = np.convolve(np.pad(h, pad, mode="edge"), k, mode="valid")
        bad = np.abs(h - mean) > TOOTH_M
        total += len(h)
        if bad.any():
            i = int(np.argmax(np.abs(h - mean)))
            teeth.append((float(np.abs(h - mean).max()), p[i, 0], p[i, 1], int(bad.sum())))
    if not total:
        pytest.skip(f"no walls in {area}")
    n = sum(r[3] for r in teeth)
    assert n <= ALLOWED_TEETH * total, _report(
        [r[:3] for r in teeth], f"{n} of {total} wall-top samples off their running mean by > {TOOTH_M} m"
    )


@params
def test_no_hole_between_wall_pieces(area):
    """Two tall wall pieces heading on within GAP_M, with the drawn ground across the gap still a cliff
    of HOLE_SHARE of their height and no ground line crossing it: a hole in one wall."""
    g = _ground(area)
    planned = [a for a in _planned(area) if len(a) >= 2]
    if not planned:
        pytest.skip(f"no walls in {area}")
    crossing = []
    for key, s in g.sections.items():
        for kind, cls, flags, pts in _lines(s, key):
            if kind not in (0, 1) or len(pts) < 2:
                continue
            if not flags & (FLAG_BRIDGE | FLAG_UNDERPASS) or (kind == 0 and on_stairs(g, cls, pts)):
                crossing.append(shapely.LineString(pts))
    across = shapely.STRtree(np.asarray(crossing, dtype=object))
    geoms = [shapely.LineString(a[:, :2]) for a in planned]
    free = steps.free_ends(np.array(geoms, dtype=object))
    tree = shapely.STRtree(shapely.points(np.array([a[0, :2] for a in planned])))
    holes = []
    for i, a in enumerate(planned):
        end = a[-1, :2]
        da = a[-1, :2] - a[-2, :2]
        if a[-1, 2] - a[-1, 3] < WALL_MIN_M or not free[i, 1]:
            continue
        for j in tree.query(shapely.Point(end), predicate="dwithin", distance=GAP_M):
            b = planned[j]
            gap = b[0, :2] - end
            gl = float(np.hypot(*gap))
            if j == i or gl < 2.0 or not free[j, 0] or b[0, 2] - b[0, 3] < WALL_MIN_M:
                continue
            if float(da @ gap) < 0.8 * float(np.hypot(*da)) * gl:
                continue
            if len(across.query(shapely.LineString([end, b[0, :2]]).buffer(1.0), predicate="intersects")):
                continue
            u = gap / gl
            nrm = np.array([-u[1], u[0]])
            t = np.linspace(0.2, 0.8, 4)[:, None]
            m = end + gap * t
            dh = g.at(*(m + nrm * 2.0).T) - g.at(*(m - nrm * 2.0).T)
            height = min(a[-1, 2] - a[-1, 3], b[0, 2] - b[0, 3])
            if np.isfinite(dh).all() and (dh >= HOLE_SHARE * height).all():
                c = (end + b[0, :2]) / 2
                holes.append((gl, c[0], c[1]))
    assert len(holes) <= ALLOWED_HOLES, _report(
        holes, f"{len(holes)} holes: wall pieces {GAP_M} m apart with a bare cliff between (gap m)"
    )


def _deck_pads(g):
    """Deck pads (polygons) with their lines and heights, from all tiles (each tile's own part)."""
    out = []
    for key, _kind, cls, flags, w, xz, h in _tile_lines(g, (0, 1)):
        if flags & FLAG_BRIDGE and h is not None and len(xz) >= 2 and w > 0:
            if _is_ramp(g, cls, flags, xz):
                continue
            ln = shapely.LineString(xz)
            out.append((key, flags, ln, shapely.buffer(ln, w / 2, cap_style="flat"), xz, h, w))
    return out


def _deck_h(item, pts: np.ndarray) -> np.ndarray:
    _, _, ln, _, xz, h, _ = item
    s = shapely.line_locate_point(ln, shapely.points(pts))
    cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(xz, axis=0).T))]
    return np.interp(s, cum, h)


@params
def test_railings_stand_on_the_outer_edge_of_a_bridge(area):
    """Every deck leaves its railings to the outline (kind 7), and no railing stands where the deck goes
    on at its level just outside it."""
    g = _ground(area)
    pads = _deck_pads(g)
    if not pads:
        pytest.skip(f"no decks in {area}")
    walled = [p[4][len(p[4]) // 2] for p in pads if (p[1] & NO_PARAPET) != NO_PARAPET]
    assert not walled, f"{len(walled)} decks still draw their own parapets, e.g. at {np.round(walled[:5], 0)}"
    tree = shapely.STRtree([p[3] for p in pads])
    inner, total = [], 0
    for key, _kind, _cls, _flags, _w, xz, h in _tile_lines(g, (KIND_PARAPET,)):
        if len(xz) < 2 or h is None:
            continue
        keep = _own(key, xz)
        d = np.gradient(xz, axis=0)
        d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
        out = xz - np.column_stack([-d[:, 1], d[:, 0]]) * OUT_M  # the deck is on the left
        total += int(keep.sum())
        for i in np.flatnonzero(keep):
            for j in tree.query(shapely.Point(out[i]), predicate="intersects"):
                if abs(float(_deck_h(pads[j], out[i : i + 1])[0]) - h[i]) < LEVEL_M:
                    inner.append((float(h[i]), xz[i, 0], xz[i, 1]))
                    break
    if not total:
        pytest.skip(f"no railings in {area}")
    assert len(inner) <= ALLOWED_INNER_RAILING * total, _report(
        inner, f"{len(inner)} of {total} railing vertices stand inside a bridge (deck height m)"
    )


@params
def test_decks_side_by_side_meet_level(area):
    """Decks whose pads lie within PAD_GAP_M of each other at a similar height meet within STEP_M."""
    g = _ground(area)
    pads = _deck_pads(g)
    if len(pads) < 2:
        pytest.skip(f"no decks in {area}")
    tree = shapely.STRtree([p[3] for p in pads])
    steps_, total = [], 0
    for i, a in enumerate(pads):
        pts = a[4][_own(a[0], a[4])]
        if not len(pts):
            continue
        ha = _deck_h(a, pts)
        for j in tree.query(a[3], predicate="dwithin", distance=PAD_GAP_M):
            if j <= i:
                continue
            b = pads[j]
            # beside b (projecting inside its length), not end to end with it
            q = shapely.points(pts)
            s = shapely.line_locate_point(b[2], q)
            near = shapely.dwithin(b[3], q, PAD_GAP_M + a[6] / 2) & (s > 0.5) & (s < b[2].length - 0.5)
            if not near.any():
                continue
            hb = _deck_h(b, pts[near])
            dh = np.abs(ha[near] - hb)
            total += int(near.sum())
            bad = (dh > STEP_M) & (dh < SIMILAR_M)
            if bad.any():
                k = int(np.argmax(np.where(bad, dh, 0)))
                steps_.append((float(dh[k]), pts[near][k, 0], pts[near][k, 1]))
    if not total:
        pytest.skip(f"no decks side by side in {area}")
    assert len(steps_) <= ALLOWED_DECK_PAIRS * total, _report(
        steps_, f"{len(steps_)} deck pairs side by side a step apart ({total} vertices checked; step m)"
    )


@params
def test_portal_approaches_are_level_with_the_mouth(area):
    f = DATA_BUILD / area / "14_pack" / "out" / "portals.json"
    if not f.exists():
        pytest.skip(f"{area}: no portals.json")
    g = _ground(area)
    off = []
    for p in json.loads(f.read_text(encoding="utf-8"))["portals"]:
        if p.get("y") is None:
            continue
        s = np.linspace(*APPROACH_M, 6)
        x = p["x"] - p["dx"] * s
        z = p["z"] - p["dz"] * s
        h = g.at(x, z)
        if np.isfinite(h).all():
            # a road may come down to its mouth on a ramp; a track may not
            ramp = ROAD_RAMP * s if p["kind"] == 0 else 0.0
            over = h - p["y"]
            d = float(np.maximum(over - ramp, -over).max())
            if d > APPROACH_TOL_M:
                off.append((d, p["x"], p["z"]))
    assert len(off) <= ALLOWED_PORTALS, _report(
        off, f"{len(off)} portal approaches off the mouth's level by > {APPROACH_TOL_M} m (m)"
    )


@params
def test_no_closed_pits_in_open_ground(area):
    """Ground PIT_DEPTH_M below the lowest point of rings around it in every direction: a pit with no
    way out, a building site in the DEM (cuttings and ramps open at their ends are not pits)."""
    g = _ground(area)
    keys = np.array(list(g.sections))
    x0, z0 = keys.min(axis=0) * TILE_SIZE
    x1, z1 = (keys.max(axis=0) + 1) * TILE_SIZE
    xs, zs = np.meshgrid(np.arange(x0 + 60, x1 - 60, PIT_GRID_M), np.arange(z0 + 60, z1 - 60, PIT_GRID_M))
    x, z = xs.ravel(), zs.ravel()
    h = g.at(x, z)
    ang = np.linspace(0, 2 * np.pi, 16, endpoint=False)
    pit = np.isfinite(h)
    for r in PIT_RING_M:
        ring = np.stack([g.at(x + r * np.cos(a), z + r * np.sin(a)) for a in ang])
        pit &= np.isfinite(ring).all(axis=0) & (h < ring.min(axis=0) - PIT_DEPTH_M)
    pts = np.column_stack([x[pit], z[pit]])
    clusters = []
    if len(pts):
        merged = shapely.union_all(shapely.buffer(shapely.points(pts), PIT_GRID_M))
        for part in shapely.get_parts(merged):
            c = part.centroid
            inside = shapely.contains_xy(part, pts[:, 0], pts[:, 1])
            if part.area >= PIT_MIN_M2:
                clusters.append((float(part.area), c.x, c.y, float(h[pit][inside].min())))
    assert len(clusters) <= ALLOWED_PITS, _report(
        [r[:3] for r in clusters], f"{len(clusters)} closed pits in the drawn ground (area m2)"
    )


@params
def test_no_deck_end_far_off_the_line_going_on(area):
    """No deck end stands more than DECK_END_MAX_M off the ground line that carries on from it (the
    shape check allows a share of small ones; this one has no allowance)."""
    g = _ground(area)
    ends = {0: [], 1: []}
    for key, s in g.sections.items():
        for kind, cls, flags, pts in _lines(s, key):
            if kind in (0, 1) and not flags & (FLAG_BRIDGE | FLAG_HEIGHTS) and len(pts) >= 2 and cls != 5:
                if kind == 0 and not flags & FLAG_DRIVABLE:  # a footbridge may land on stairs
                    continue
                ends[kind] += [pts[0], pts[-1]]
    trees = {k: shapely.STRtree(shapely.points(np.asarray(v))) for k, v in ends.items() if v}
    bad = []
    for _key, kind, xz, h in _decks(g):
        if kind not in trees:
            continue
        for j in (0, -1):
            if len(trees[kind].query(shapely.Point(xz[j]), predicate="dwithin", distance=1.5)):
                # at the end, or half a metre along the line going on: an abutment wall may stand right there
                out = xz[j] - xz[1 if j == 0 else -2]
                p = xz[j] + np.outer([0.0, 0.5], out / max(float(np.hypot(*out)), 1e-6))
                d = float(np.abs(g.at(p[:, 0], p[:, 1]) - float(h[j])).min())
                if d > DECK_END_MAX_M:
                    bad.append((d, xz[j, 0], xz[j, 1]))
    bad = [b for b in bad if np.hypot(b[1] - TROJA_NORTH[0], b[2] - TROJA_NORTH[1]) > 15]
    assert not bad, _report(bad, f"{len(bad)} deck ends more than {DECK_END_MAX_M} m off the line going on")


# the wall along the railway at the foot of a bank, 1 m beside the footway on top of it (looked at 2026-12-29)
# ... and the footway over the sunken forecourt of the metro station Vyšehrad, beside Nusle Bridge
BANK_ABOVE = ((3813.5, -1199.4), (712.9, 2722.7), (708.5, 2722.8), (656.0, 2727.0))
ABUTMENT_LOW_M = 2.6  # (ten walls are 1.5 to 2.5 m low, 2026-12-24: docs/m7-todo.md A7)


@params
def test_walls_at_deck_ends_reach_the_deck(area):
    """A wall a street or track deck ends at holds the ground the line goes on over: its top is not far
    below the deck. The walls joined under Hlávkův most were 3 m low, a trench across the tracks
    (1141, -1163), which the check along the line alone does not see (2026-12-24)."""
    g = _ground(area)
    walls = [a for a in _planned(area)]
    at = np.array([shapely.LineString(a[:, :2]) for a in walls], dtype=object)
    tree = shapely.STRtree(at)
    bad = []
    decks = [d for d in _decks(g) if d[1] in (0, 1)]
    ends = np.array([[*xz[j], h[j]] for _, _, xz, h in decks for j in (0, -1)])
    for _key, _kind, xz, h in decks:
        for j in (0, -1):
            p = shapely.Point(xz[j])
            # the bridge goes on as another piece: the wall only passes below it (3863, -999)
            here = np.hypot(ends[:, 0] - xz[j, 0], ends[:, 1] - xz[j, 1]) < 0.5
            if (here & (np.abs(ends[:, 2] - h[j]) < 0.5)).sum() > 1:
                continue
            for k in tree.query(p, predicate="dwithin", distance=2.0):
                a = walls[k]
                s = shapely.line_locate_point(at[k], shapely.points(a[:, :2]))
                f = float(at[k].project(p))
                if not 6.0 < f < at[k].length - 6.0:  # (a wall's end tapers)
                    continue
                low = float(h[j]) - float(np.interp(f, s, a[:, 2]))
                if low > ABUTMENT_LOW_M and not any(np.hypot(*(xz[j] - q)) < 3 for q in BANK_ABOVE):
                    bad.append((low, xz[j, 0], xz[j, 1]))
    assert not bad, _report(bad, f"{len(bad)} deck ends stand over a wall more than {ABUTMENT_LOW_M} m lower")
