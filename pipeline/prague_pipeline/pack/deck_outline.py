"""One bridge, one outline: railings along the outer edge of all its decks, and decks side by side at
one level (user 2026-12-07).

OSM maps a bridge as several ways (carriageways, tram tracks, pavements, slip lanes fanning out at the
ends), and each became a deck ribbon with a parapet on both sides unless a parallel deck ran beside
its middle (lines.bridge_neighbours). So railings stood across the tram junction at the Štefánikův
most bridgehead, curved slip-lane decks carried walls through the carriageway, one side of the bridge
had none, Jiráskův most had railings stepping in and out where one way ended and the next began, and a
pavement deck sat a step below the carriageway beside it.

Decks whose pads (each line buffered to its width) lie within CLOSE_M of each other at a similar height
form one deck. Its outline (the union of the pads, gaps up to 2 x CLOSE_M closed) carries the railing,
line kind 7 with the deck height per vertex, the deck on the left ((b - a) x (p - a) > 0 in x, z),
except where the ground just outside is at the deck's level (the bridge has landed: its ends, a slip
lane joining a street). Every deck's own parapets are switched off. Heights of decks side by side are
blended across (weighted by width, fading out over BLEND_M of gap), so the pieces of one bridge meet.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
import shapely

from ..areas import TILE_SIZE
from ..terrain import Grid
from . import clear_room, footbridges, grading, outline_gaps
from . import lines as ln
from .frame import QSCALE
from .outline_gaps import CLOSE_M, SAME_LEVEL_M

KIND_PARAPET = 7
# a road bridge's 1.1 m wall; a railway bridge's 1 m railing; posts with rails on a small footbridge
CLS_WALL, CLS_RAILING, CLS_POSTS = 0, 1, 2
BLEND_M = 3.0  # side by side heights blend fully where the pads touch, not at all this far apart
SAMPLE_M = 2.0
LAND_M = 1.2  # ground this close to the deck top just outside the edge: the bridge has landed there
OUT_M = 1.2  # ... probed this far outside the edge
SIDE_M = 0.2  # the deck side is probed this far inside (a footbridge is 1 m wide)
MIN_RUN_M = 4.0  # shorter railing pieces are dropped
GAP_FILL_M = 3.0  # shorter breaks in a railing are closed
SIMPLIFY_M = 0.25
# a hole enclosed by one deck smaller than this is part of it (the gap between the slip lanes at the
# Jiráskův most bridgehead is one paved junction: user 2026-12-08): no railing, paved at deck level
HOLE_FILL_M2 = 2000.0
NOTCH_M = 10.0  # ... and so is a notch in its edge up to this wide (slip lanes forking at the bridgehead)
MIN_FILL_M2 = 4.0
KIND_SLAB, CLS_PAVED = 5, 1  # drawn like a slab (line kind 5), cls 1: road paving
# A long straight bridge is straight with parallel sides (user 2026-12-16, Jiráskův most: its outline
# stepped in and out where one OSM way ended and the next began, or a pavement was mapped only part of
# the way): between its end flares the outline is the band between its sides' typical edges (EDGE_PCT).
STRAIGHT_RATIO = 3.0  # length / width of the deck before its middle is straightened
EDGE_PCT = 90.0  # ... its sides are where 90 % of the cuts across its middle reach (outliers stick out)
# ... and that band may be at most this much wider than its median width (Jiráskův most: 22 m against
# 15 m, the carriageways alone where the pavement is mapped apart; the real deck is about 21 m throughout)
STRAIGHT_WIDE = 1.5
STRAIGHT_COS = 0.995  # ... and its centrelines there run within about 6 degrees of the bridge's axis
STRAIGHT_SHARE = 0.9  # ... for this share of their length (a short link or stair at the side is fine)
FLARE_SHARE, FLARE_MAX_M = 0.15, 30.0  # each end keeps its own outline for this share of the length


@dataclass
class Outline:
    rows: np.ndarray  # deck rows (line table) covered: their own parapets are off
    s: dict[int, np.ndarray] = field(default_factory=dict)  # row -> sample distances
    h: dict[int, np.ndarray] = field(default_factory=dict)  # row -> blended deck heights
    runs: list[tuple[int, np.ndarray, np.ndarray]] = field(default_factory=list)  # (cls, xz, h)
    fills: list[tuple[np.ndarray, np.ndarray]] = field(default_factory=list)  # paved holes (ring, h)
    straight: list[tuple[int, int, int]] = field(default_factory=list)  # straightened (x, z, length m)
    curved: list[tuple[int, int, int, str]] = field(default_factory=list)  # long decks left: (x, z, len, why)
    gaps_left: list[tuple[float, int, int, list]] = field(default_factory=list)  # (m2, x, z, deck heights)

    def heights(self, row: int, geom, xz: np.ndarray) -> np.ndarray | None:
        """Blended deck heights of `row` at points on its line (None: not a blended deck)."""
        if row not in self.s:
            return None
        return np.interp(shapely.line_locate_point(geom, shapely.points(xz)), self.s[row], self.h[row])


def _components(pads: np.ndarray, rep_h) -> np.ndarray:
    """Component id per pad: pads within 2 x CLOSE_M at a similar height are one deck."""
    n = len(pads)
    parent = np.arange(n)

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    tree = shapely.STRtree(pads)
    ii, jj = tree.query(pads, predicate="dwithin", distance=2 * CLOSE_M)
    for i, j in zip(ii, jj, strict=True):
        if i >= j:
            continue
        a, b = shapely.shortest_line(pads[i], pads[j]).coords
        p = np.array([[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]])
        if abs(rep_h(int(i), p)[0] - rep_h(int(j), p)[0]) < SAME_LEVEL_M:
            parent[find(int(i))] = find(int(j))
    return np.array([find(i) for i in range(n)])


def build(
    lines: pd.DataFrame,
    bh: ln.BridgeHeights,
    dem: Grid,
    profiles: grading.Profiles | None,
    slabs: list[tuple[int, np.ndarray, np.ndarray]] = (),
    room: clear_room.Room | None = None,
) -> Outline:
    """Outlines, railings and blended heights of every drawn deck. `slabs`: the railway bridges' slabs
    (pack/slabs.py), which close a gap beside them too. `room`: what drives on them."""
    bridge = lines["bridge"].to_numpy(dtype=bool) & (bh.group >= 0)
    if "deck_drop" in lines:
        bridge &= ~lines["deck_drop"].to_numpy(dtype=bool)
    hung = np.array([r in bh.hung for r in range(len(lines))], dtype=bool)
    rows = np.flatnonzero(bridge & ~hung & lines["kind"].isin([ln.KIND_ROAD, ln.KIND_RAIL]).to_numpy())
    if "wood" in lines and len(rows):  # a timber bridge carries railings of its own
        g, w = lines["geometry"].to_numpy(), lines["width_m"].to_numpy(dtype=float)
        pads = np.empty(len(g), dtype=object)
        pads[rows] = shapely.buffer(g[rows], w[rows] / 2, cap_style="flat")
        rows = rows[~footbridges.alone(rows, pads[rows], lines["wood"].to_numpy())]
    out = Outline(rows)
    if not len(rows):
        return out
    geoms = lines["geometry"].to_numpy()[rows]
    half = lines["width_m"].to_numpy(dtype=float)[rows] / 2
    kind = lines["kind"].to_numpy()[rows]
    # each deck sampled along its line at its own heights
    S, P, H = [], [], []
    for k, r in enumerate(rows):
        L = geoms[k].length
        s = np.linspace(0.0, L, max(2, int(np.ceil(L / SAMPLE_M)) + 1))
        p = np.column_stack(shapely.get_coordinates(shapely.line_interpolate_point(geoms[k], s)).T)
        S.append(s)
        P.append(p)
        H.append(bh.heights(int(r), p, dem))

    def own_h(k: int, xz: np.ndarray) -> np.ndarray:
        return np.interp(shapely.line_locate_point(geoms[k], shapely.points(xz)), S[k], H[k])

    pads = shapely.buffer(geoms, half, cap_style="flat", join_style="mitre")
    # what a deck covers as drawn: a mitred pad reaches metres past a sharp bend, over bare ground
    # (the line on the tiles' grid, as it is packed)
    drawn = shapely.transform(geoms, lambda c: np.round(c * QSCALE) / QSCALE)
    cover = shapely.buffer(drawn, half, cap_style="flat")
    comp = _components(pads, own_h)
    # heights of decks side by side blended across, weighted by width
    line_tree = shapely.STRtree(geoms)
    for k, r in enumerate(rows):
        pts = shapely.points(P[k])
        qi, cj = line_tree.query(pts, predicate="dwithin", distance=float(half[k] + half.max() + BLEND_M))
        keep = comp[cj] == comp[k]
        qi, cj = qi[keep], cj[keep]
        num = H[k] * 2 * half[k]
        den = np.full(len(H[k]), 2 * half[k])
        other = cj != k
        qi, cj = qi[other], cj[other]
        if len(qi):
            gap = shapely.distance(pts[qi], geoms[cj]) - half[k] - half[cj]
            w = 2 * half[cj] * np.clip(1.0 - gap / BLEND_M, 0.0, 1.0)
            hj = np.array([own_h(int(j), P[k][i : i + 1])[0] for i, j in zip(qi, cj, strict=True)])
            ok = np.isfinite(hj) & (w > 0)
            np.add.at(num, qi[ok], w[ok] * hj[ok])
            np.add.at(den, qi[ok], w[ok])
        out.s[int(r)] = S[k]
        out.h[int(r)] = num / den
    blended = {k: out.h[int(r)] for k, r in enumerate(rows)}

    def deck_h(xz: np.ndarray, members: np.ndarray) -> np.ndarray:
        """Height of the nearest member deck at each point (blended)."""
        sub = shapely.STRtree(geoms[members])
        pts = shapely.points(xz)
        near = members[sub.nearest(pts)]
        h = np.empty(len(xz))
        for k in np.unique(near):
            m = near == k
            h[m] = np.interp(shapely.line_locate_point(geoms[k], pts[m]), S[k], blended[k])
        return h

    on_deck = (
        _room_on(room, geoms, half) if room is not None else (np.zeros(0, dtype=object), np.zeros(0, int))
    )
    ground_sets = [p for p in (profiles, getattr(profiles, "paths", None)) if p is not None and len(p)]
    for c in np.unique(comp):
        members = np.flatnonzero(comp == c)
        shape = shapely.union_all(shapely.buffer(pads[members], CLOSE_M, join_style="mitre"))
        shape = shapely.simplify(shapely.buffer(shape, -CLOSE_M, join_style="mitre"), SIMPLIFY_M)
        mine = on_deck[0][np.isin(on_deck[1], members)]
        if len(mine):  # the lanes, with the parapets outside them (pack/clear_room.py)
            wide = shapely.buffer(shapely.union_all(mine), clear_room.EDGE_M, join_style="mitre")
            reach = shapely.buffer(geoms[members], half[members] + clear_room.WIDER_M, cap_style="flat")
            others = pads[shapely.STRtree(pads).query(wide)]
            others = others[comp[shapely.STRtree(pads).query(wide)] != c]
            wide = shapely.intersection(wide, shapely.union_all(reach))
            shape = shapely.union(shape, shapely.difference(wide, shapely.union_all(others)))
            shape = shapely.simplify(shape, SIMPLIFY_M / 2)
        # notches up to NOTCH_M wide between the deck's own parts are paved like holes
        closed = shapely.buffer(shapely.buffer(shape, NOTCH_M / 2), -NOTCH_M / 2)
        for part in shapely.get_parts(shapely.difference(closed, shape)):
            if part.geom_type == "Polygon" and MIN_FILL_M2 <= part.area < HOLE_FILL_M2:
                shape = shapely.union(shape, part)  # paved below with the rest of the bare ground
        shape = shapely.simplify(shape, SIMPLIFY_M)
        shape, why = _straighten(shape, geoms[members])
        if why:
            c0 = shapely.get_coordinates(shape.centroid)[0]
            row = (int(c0[0]), int(c0[1]), int(shapely.length(shapely.oriented_envelope(shape)) / 2))
            if why == "straight":
                out.straight.append(row)
            else:
                out.curved.append((*row, why))
        cls = CLS_RAILING if (kind[members] == ln.KIND_RAIL).all() else CLS_WALL
        if footbridges.small(lines.iloc[rows[members]]):
            cls = CLS_POSTS
        kept = []
        for poly in shapely.get_parts(shapely.orient_polygons(shape)):
            if poly.geom_type != "Polygon":
                continue
            big = [r for r in poly.interiors if shapely.area(shapely.Polygon(r)) >= HOLE_FILL_M2]
            kept.append(shapely.Polygon(poly.exterior, big))
            for ring in [poly.exterior, *big]:
                out.runs.extend(
                    (cls, xz, h)
                    for xz, h in _railing(ring, poly, members, deck_h, dem, ground_sets, room, mine)
                )
        # everything inside the outline that no deck covers is paved: small holes, notches, and the
        # gaps up to 2 x CLOSE_M between lanes that the outline closes over (water showed through a
        # strip between the carriageway and the pavement at the Jiráskův most bridgehead, user 2026-12-08)
        bare = shapely.difference(shapely.union_all(kept), shapely.union_all(cover[members]))
        out.fills.extend((c, deck_h(c, members)) for c in outline_gaps.paving(bare))
    drawn_h = [lambda xz, k=k: deck_h(xz, np.array([k])) for k in range(len(rows))]
    for part, h_at in outline_gaps.level_gaps(cover, drawn_h, out, [(c, h) for _, c, h in slabs]):
        out.fills.extend((c, h_at(c)) for c in outline_gaps.paving(part))
    return out


def _room_on(room, geoms: np.ndarray, half: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The vehicles' room on the decks drawn, each with the deck (of `geoms`) it lies on."""
    k = np.flatnonzero(room.row >= 0)
    if not len(k):
        return np.zeros(0, dtype=object), np.zeros(0, dtype=int)
    i, j = shapely.STRtree(geoms).query(room.decks.geoms, predicate="intersects")
    # (the line it was found on, as it is now: the same but for its ends)
    share = shapely.length(shapely.intersection(room.decks.geoms[i], shapely.buffer(geoms[j], 0.05)))
    of = np.full(len(room.decks.geoms), -1)
    order = np.argsort(share, kind="stable")
    of[i[order]] = j[order]
    at = of[room.row[k]]
    return room.shapes[k[at >= 0]], at[at >= 0]


def _straighten(shape, centrelines: np.ndarray) -> tuple[object, str]:
    """The outline of a long straight deck with parallel sides between its end flares (see STRAIGHT_*);
    anything else unchanged. The axis is the length-weighted mean direction of the decks' centrelines,
    and STRAIGHT_SHARE of the centreline length between the flares must run along it (a slip lane forking
    off is left). Returns (outline, why): "straight", a reason it was left, or "" (not a long deck)."""
    if shape.is_empty or shape.geom_type != "Polygon":
        return shape, ""
    segs = []
    for g in centrelines:
        q = shapely.get_coordinates(shapely.segmentize(g, 5.0))
        segs.append(np.column_stack([q[:-1], q[1:]]))
    seg = np.vstack(segs) if segs else np.empty((0, 4))
    d = seg[:, 2:] - seg[:, :2]
    w = np.hypot(d[:, 0], d[:, 1])
    if w.sum() <= 0:
        return shape, ""
    th = np.arctan2(d[:, 1], d[:, 0])
    ang = 0.5 * np.arctan2((w * np.sin(2 * th)).sum(), (w * np.cos(2 * th)).sum())
    ax = np.array([np.cos(ang), np.sin(ang)])
    nx = np.array([-ax[1], ax[0]])
    c = shapely.get_coordinates(shape.centroid)[0]
    u = (shapely.get_coordinates(shape.exterior) - c) @ ax
    u0, u1 = float(u.min()), float(u.max())
    length = u1 - u0
    end = min(FLARE_SHARE * length, FLARE_MAX_M)
    a, b = u0 + end, u1 - end
    if b - a < 10.0:
        return shape, ""
    um = ((seg[:, :2] + seg[:, 2:]) / 2 - c) @ ax
    inner = (um > a) & (um < b) & (w > 0)
    along = np.abs(d[inner] @ ax) / w[inner] >= STRAIGHT_COS
    if not inner.any():
        return shape, ""
    long_ = length >= STRAIGHT_RATIO * 6.0  # not worth a reason below a short footbridge
    if w[inner][along].sum() < STRAIGHT_SHARE * w[inner].sum():
        return shape, "fork" if long_ else ""

    def band(lo: float, hi: float, v0: float, v1: float):
        return shapely.Polygon([c + ax * uu + nx * vv for uu, vv in ((lo, v0), (hi, v0), (hi, v1), (lo, v1))])

    # each side's typical edge (not its widest part: one way mapped wider than the rest stepped the
    # band out), from cuts across the deck every 2 m between the flares
    us = np.arange(a, b, 2.0)
    cuts = shapely.intersection(
        shape, shapely.linestrings([[c + ax * uu - nx * 1e3, c + ax * uu + nx * 1e3] for uu in us])
    )
    pts, idx = shapely.get_coordinates(cuts, return_index=True)
    if not len(pts):
        return shape, ""
    v = (pts - c) @ nx
    lo = np.full(len(us), np.inf)
    hi = np.full(len(us), -np.inf)
    np.minimum.at(lo, idx, v)
    np.maximum.at(hi, idx, v)
    ok = np.isfinite(lo)
    v0, v1 = float(np.percentile(lo[ok], 100 - EDGE_PCT)), float(np.percentile(hi[ok], EDGE_PCT))
    if length < STRAIGHT_RATIO * (v1 - v0):
        return shape, ""
    med = float(np.median(hi[ok] - lo[ok]))
    if v1 - v0 > STRAIGHT_WIDE * med:
        return shape, f"uneven {v1 - v0:.0f} m / {med:.0f} m"
    out = shapely.union(shape, band(a, b, v0, v1))
    return (out, "straight") if out.geom_type == "Polygon" else (shape, "multi")


def _railing(
    ring, poly, members, deck_h, dem: Grid, ground_sets, room=None, mine=()
) -> list[tuple[np.ndarray, np.ndarray]]:
    """Railing runs along one ring of a deck outline, turned so the deck lies on the left."""
    c = np.asarray(ring.coords)[:, :2]
    if len(c) < 3:
        return []
    ls = shapely.LineString(c)
    n = max(4, int(np.ceil(ls.length / SAMPLE_M)))
    s = np.linspace(0.0, ls.length, n + 1)
    xz = shapely.get_coordinates(shapely.line_interpolate_point(ls, s))
    # the deck side: probe a little to the left of each sample; flip the ring if it is on the right
    d = np.gradient(xz, axis=0)
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
    left = np.column_stack([-d[:, 1], d[:, 0]])  # (b - a) x left > 0
    h = deck_h(xz, members)
    in_pts = xz + left * SIDE_M
    inside_left = shapely.contains_xy(poly, in_pts[:, 0], in_pts[:, 1]).mean()
    if inside_left < 0.5:  # the deck is on the right of travel: reverse
        xz, h = xz[::-1].copy(), h[::-1].copy()
        left = -left[::-1]
    out_pts = xz - left * OUT_M
    # landed: the ground just outside is at the deck's level (DEM or a ground line's graded profile)
    g = grading.sample_dem(dem, out_pts[:, 0], out_pts[:, 1])
    landed = np.abs(g - h) < LAND_M
    q = shapely.points(out_pts)
    for P in ground_sets:
        qi, li = P.tree.query(q, predicate="dwithin", distance=float(P.half.max()) + 0.5)
        if not len(qi):
            continue
        inside = shapely.distance(q[qi], P.geoms[li]) <= P.half[li] + 0.5
        qi, li = qi[inside], li[inside]
        at = shapely.line_locate_point(P.geoms[li], q[qi])
        ph = grading.profile_height(P, li, at)
        landed[qi[np.abs(ph - h[qi]) < LAND_M]] = True
    # no railing across a lane: of the deck itself where it goes on, or of a street on its level
    at = shapely.points(xz + left * clear_room.EDGE_M / 2)
    if len(mine):
        landed[np.unique(shapely.STRtree(mine).query(at, predicate="intersects")[0])] = True
    if room is not None and len(ground_sets):
        P = ground_sets[0]
        i = np.unique(room.tree.query(at, predicate="intersects")[0])
        if len(i):
            n, k = P.tree.query(at[i], predicate="dwithin", distance=float(P.half.max()) + 3.0)
            ok = shapely.distance(at[i][n], P.geoms[k]) <= P.half[k] + 3.0
            n, k = n[ok], k[ok]
            ph = grading.profile_height(P, k, shapely.line_locate_point(P.geoms[k], at[i][n]))
            landed[i[n[np.abs(ph - h[i][n]) < clear_room.LEVEL_M]]] = True
    wall = ~landed
    step = s[1] - s[0] if len(s) > 1 else SAMPLE_M
    # close short breaks, then drop short pieces
    wall = _fill(wall, int(GAP_FILL_M / step), value=True)
    wall = _fill(wall, int(MIN_RUN_M / step), value=False)
    runs = []
    edges = np.flatnonzero(np.diff(np.r_[0, wall.astype(int), 0]))
    closed = wall.all()
    for a, b in zip(edges[::2], edges[1::2], strict=True):
        seg_xz, seg_h = xz[a:b], h[a:b]
        if closed:
            seg_xz, seg_h = np.vstack([seg_xz, seg_xz[:1]]), np.r_[seg_h, seg_h[:1]]
        if len(seg_xz) >= 2 and np.isfinite(seg_h).all():
            runs.append((seg_xz, seg_h))
    return runs


def _fill(flags: np.ndarray, n: int, value: bool) -> np.ndarray:
    """Set runs of `not value` shorter than n samples (between runs of `value`) to `value`."""
    out = flags.copy()
    if n < 1:
        return out
    v = (out == value).astype(int)
    edges = np.flatnonzero(np.diff(np.r_[1, v, 1]))
    for a, b in zip(edges[::2], edges[1::2], strict=True):
        if b - a <= n and a > 0 and b < len(out):
            out[a:b] = value
    return out


def switch_off_parapets(lines: pd.DataFrame, o: Outline) -> None:
    """The decks' own parapets are off: the outline carries the railing (in place on deck_flags)."""
    flags = lines["deck_flags"].to_numpy().copy()
    if len(o.rows):  # hung decks (inside a girder) too: the host's outline carries the railing
        flags[lines["bridge"].to_numpy(dtype=bool)] |= ln.FLAG_NO_PARAPET_LEFT | ln.FLAG_NO_PARAPET_RIGHT
    lines["deck_flags"] = flags


def add_to_tiles(tiles: dict, o: Outline) -> int:
    """Railing runs cut into the tiles of their segments (kind 7, heights = deck top)."""
    n = 0
    for cls, xz, h in o.runs:
        mid = (xz[:-1] + xz[1:]) / 2
        tx = np.floor(mid[:, 0] / TILE_SIZE).astype(int)
        tz = np.floor(mid[:, 1] / TILE_SIZE).astype(int)
        cut = np.flatnonzero((tx[1:] != tx[:-1]) | (tz[1:] != tz[:-1])) + 1
        for a, b in zip(np.r_[0, cut], np.r_[cut, len(mid)], strict=True):
            tiles.setdefault((int(tx[a]), int(tz[a])), []).append(
                ln.TileLine(
                    KIND_PARAPET, cls, ln.FLAG_BRIDGE | ln.FLAG_HEIGHTS, 0.0, xz[a : b + 1], h[a : b + 1]
                )
            )
            n += 1
    for ring, h in o.fills:  # in the tile of its centre, like the railway slabs (pack/slabs.py)
        c = ring.mean(axis=0)
        key = (int(np.floor(c[0] / TILE_SIZE)), int(np.floor(c[1] / TILE_SIZE)))
        tiles.setdefault(key, []).append(
            ln.TileLine(KIND_SLAB, CLS_PAVED, ln.FLAG_BRIDGE | ln.FLAG_HEIGHTS, 0.0, ring, h)
        )
        n += 1
    return n
