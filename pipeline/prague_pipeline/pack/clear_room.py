"""Walls stand clear of what drives past them (user 2026-12-28: vehicles cut into garden walls, retaining
walls and bridge parapets).

The simulation's lanes are 3.2 m wide everywhere, so a small street takes more room than the real one, and
OSM maps its garden walls closer than that; a bridge was drawn as wide as its carriageway is mapped, the
parapet inside the outer lane. So, for every wall in the area and not for single places:

- a garden or city wall and a retaining wall step back from the vehicles' room (vehicle_room.py) as far as
  they have to, at most MOVE_MAX_M; a garden wall that would have to go farther is open there;
- a bridge's deck is as wide as the room of what drives on it, with the parapets outside (deck_outline.py);
- a parapet does not run across a lane at a deck's end, nor does the one on a retaining wall that ends under
  a street or a deck.

What drives over a wall on a bridge, or under a parapet, is on another level and moves nothing.
"""

from __future__ import annotations

import numpy as np
import shapely
import shapely.ops

from ..context import Context
from . import vehicle_room as vr

MOVE_MAX_M = 2.6
STEP_M = 1.0
MARGIN_M = 0.05
MIN_PIECE_M = 2.0  # what is left of a wall between two openings
EDGE_M = 0.45  # a parapet's thickness, and a little
WIDER_M = 3.5  # a deck grows by at most this on each side
ON_DECK_M = 2.0  # a street or a body this near a deck's line, and along it, is on the deck
ALONG_COS = 0.85
TURN_COS = 0.5
LEVEL_M = 1.4  # ground this near a deck's height is on its level
EASE = 0.3  # a retaining wall steps back by at most this much per metre along it
HOLD_M = 3.0  # and stays where it is this near a deck's end: it holds the road that goes on there
TUBE = ("portal", "portal_run")  # a tunnel mouth's headwall
LEFT = (*TUBE, "approach")  # and the walls beside its cutting stand where it is dug (approach.py)


def _along(line, step: float = 2.0) -> tuple[np.ndarray, np.ndarray]:
    n = max(int(np.ceil(line.length / step)), 1)
    s = np.linspace(0, line.length, n + 1)
    p = shapely.get_coordinates(shapely.line_interpolate_point(line, s))
    return s, p


PARAPET_M = 1.5  # a parapet (0.9 m, web terrain-step-walls.ts) and the slab over it
BESIDE_DECK_M = 1.0  # decks this near each other leave no gap for one


class Decks:
    """The lines of the bridge decks, to tell what drives on one from what passes under it."""

    def __init__(self, geoms: np.ndarray, half: np.ndarray):
        self.geoms, self.half = np.asarray(geoms, dtype=object), np.asarray(half, dtype=float)
        self.tree = shapely.STRtree(self.geoms)

    def row(self, xz: np.ndarray, heading: np.ndarray, cos: float = ALONG_COS) -> np.ndarray:
        """The deck line each point (going that way) is on, or −1."""
        out = np.full(len(xz), -1)
        if not len(self.geoms) or not len(xz):
            return out
        pts = shapely.points(xz)
        i, j = self.tree.query(pts, predicate="dwithin", distance=float(self.half.max()) + ON_DECK_M)
        d = shapely.distance(pts[i], self.geoms[j])
        g = self.geoms[j]
        s = shapely.line_locate_point(g, pts[i])
        a, b = (
            shapely.get_coordinates(shapely.line_interpolate_point(g, np.clip(s + o, 0, shapely.length(g))))
            for o in (-1.0, 1.0)
        )
        t = np.arctan2(*(b - a).T[::-1])
        # (past its end a line is no deck: its nearest point is the end itself)
        u = xz[i] - (a + b) / 2
        ahead = np.abs(np.cos(t) * u[:, 0] + np.sin(t) * u[:, 1])
        ok = (d <= self.half[j] + 0.5) & (np.abs(np.cos(t - heading[i])) > cos) & (ahead < 1.5)
        i, j, d = i[ok], j[ok], d[ok]
        order = np.argsort(-d, kind="stable")  # the nearest is written last
        out[i[order]] = j[order]
        return out


class Room:
    """What the vehicles take near `around`: on the ground, and on each deck line."""

    def __init__(self, ctx: Context, around: np.ndarray, decks: Decks, reach: float = 10.0):
        self.decks = decks
        edges = vr.read_edges(ctx)
        g, (f, b) = edges.geometry.to_numpy(), vr.lane_counts(edges)
        g = vr.to_scene(g)
        near = shapely.STRtree(shapely.points(around))
        close = np.unique(near.query(g, predicate="dwithin", distance=reach + 8)[0])
        half = vr.half_lanes(f, b) - (vr.sp.LANE_M / 2 - vr.LORRY[1]) + vr.AIR_M
        shapes: list = []
        row: list = []
        ways = [(g[k], float(half[k])) for k in close] + vr.join_ends(g[close], f[close], b[close])
        # (all the points of all the streets at once: one at a time took minutes)
        along = [_along(line) for line, _ in ways]
        size = np.array([len(s) for s, _ in along], dtype=int)
        on = np.zeros(0, dtype=int)
        if len(along):
            q = np.concatenate([np.gradient(p, axis=0) for _, p in along])
            on = decks.row(np.concatenate([p for _, p in along]), np.arctan2(q[:, 1], q[:, 0]))
        for (line, by), (s, _), r in zip(ways, along, np.split(on, np.cumsum(size)[:-1]), strict=True):
            cut = np.flatnonzero(r[1:] != r[:-1])
            ends = [0.0, *((s[cut] + s[cut + 1]) / 2), line.length]
            for u, v, d in zip(ends[:-1], ends[1:], r[[0, *(cut + 1)]], strict=True):
                part = shapely.ops.substring(line, u, v) if len(cut) else line
                if part.geom_type == "LineString" and part.length > 0.1:
                    shapes.append(part.buffer(by, cap_style="flat" if d >= 0 else "round"))
                    row.append(int(d))
        turning = vr.turns(g, f, b, near, reach)
        bodies = vr.transit_bodies(ctx, around, reach)
        for more, cos in ((turning, TURN_COS), (bodies, ALONG_COS)):
            if len(more):
                c = shapely.get_coordinates(more).reshape(len(more), 5, 2)
                h = c[:, 1] - c[:, 0]
                shapes += list(more)
                row += decks.row(c[:, :4].mean(1), np.arctan2(h[:, 1], h[:, 0]), cos).tolist()
        self.shapes = np.empty(len(shapes), dtype=object)
        self.shapes[:] = shapes
        self.row = np.array(row, dtype=int)
        self.ground = self.shapes[self.row < 0]
        self.tree = shapely.STRtree(self.ground)
        self.all = shapely.STRtree(self.shapes)
        self.counts = {"on_ground": len(self.ground), "on_decks": int((self.row >= 0).sum())}

    def on_deck(self, members: np.ndarray) -> np.ndarray:
        return self.shapes[np.isin(self.row, members)]


def shift(line: np.ndarray, half: float, room: Room, limit: float = MOVE_MAX_M) -> tuple[np.ndarray, ...]:
    """(points, how far along the line each was, moved, still in the way): the wall stepped back."""
    g = shapely.LineString(line)
    corners = shapely.line_locate_point(g, shapely.points(line))
    s = np.unique(np.r_[np.arange(0, g.length, STEP_M), corners, g.length].round(3))
    p = shapely.get_coordinates(shapely.line_interpolate_point(g, s))
    need = half + MARGIN_M
    hit = room.tree.query(g.buffer(need), predicate="intersects")
    stay = np.zeros(len(p), bool)
    if not len(hit):
        return p, s, stay, stay.copy()
    # (a little closed, so that no wall steps into the notch between two bodies that follow each other)
    area = shapely.union_all(room.ground[hit]).buffer(1.0 + need).buffer(-1.0)
    pts = shapely.points(p)
    inside = shapely.contains(area, pts)
    q = p.copy()
    if inside.any():
        q[inside] = _nearest(shapely.boundary(area), pts[inside])
    far = np.hypot(*(q - p).T) > limit
    q[far] = p[far]
    return q, s, inside & ~far, far


def _nearest(rim, pts: np.ndarray) -> np.ndarray:
    return shapely.get_coordinates(shapely.shortest_line(pts, rim)).reshape(-1, 2, 2)[:, 1]


def garden_walls(wl, room: Room):
    """The rows of the mapped walls (pack/walls.py) stepped back, open where there is no room for them."""
    rows, geoms = [], []
    n = {"stepped_back_m": 0.0, "opened_m": 0.0, "walls": 0}
    for i, (g, w) in enumerate(zip(wl["geometry"], wl["width_m"], strict=True)):
        half = float(w) / 2
        if not len(room.tree.query(g, predicate="dwithin", distance=half + MARGIN_M)):
            rows.append(i)
            geoms.append(g)
            continue
        q, s, moved, far = shift(shapely.get_coordinates(g), half, room)
        n["walls"] += 1
        n["stepped_back_m"] += float(np.gradient(s)[moved].sum())
        q = q[np.r_[True, np.hypot(*np.diff(q, axis=0).T) > 1e-3]]
        if len(q) < 2:
            continue
        line = shapely.simplify(shapely.LineString(q), 0.04)
        hit = room.tree.query(line, predicate="dwithin", distance=half)
        rest = (
            shapely.difference(line, shapely.union_all(room.ground[hit]).buffer(half)) if len(hit) else line
        )
        left = 0.0
        for part in shapely.get_parts(rest):
            if part.geom_type == "LineString" and part.length >= MIN_PIECE_M:
                rows.append(i)
                geoms.append(part)
                left += part.length
        n["opened_m"] += max(line.length - left, 0.0)
    out = wl.iloc[rows].copy()
    out["geometry"] = geoms
    return out.reset_index(drop=True), {k: round(v) for k, v in n.items()}


def _from_the_foot(q: np.ndarray, far: np.ndarray, half: float, room: Room) -> np.ndarray:
    """Points of a wall between two streets with no room for it: it steps back from the lower one, into the
    edge of the upper one (which lies over its top, see `tops`). Moves them in place."""
    ok = np.zeros(len(q), bool)
    d = np.gradient(q, axis=0)
    d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    up = np.column_stack([-d[:, 1], d[:, 0]])  # the upper side is on the left
    go = np.arange(0.0, MOVE_MAX_M + 0.1, 0.1)
    for i in np.flatnonzero(far):
        p = shapely.Point(q[i])
        hit = room.tree.query(p, predicate="dwithin", distance=MOVE_MAX_M + 1)
        near = shapely.intersection(room.ground[hit], p.buffer(6.0))
        side = (shapely.get_coordinates(shapely.centroid(near)) - q[i]) @ up[i]
        low = near[side < 0]
        if not len(low):
            continue
        try_ = q[i] + up[i] * go[:, None]
        free = shapely.distance(shapely.points(try_), shapely.union_all(low)) >= half + MARGIN_M
        if free.any():
            q[i] = try_[int(np.argmax(free))]
            ok[i] = True
    return ok


class OverTops:
    """The bridge decks that lie on a wall's top, or so little over it that its parapet would stand up through
    them: the abutments of the railway at Bubeneč had one across all the tracks (found 2026-12-29)."""

    def __init__(self, lines, bh, dem):
        geoms, width = lines["geometry"].to_numpy(), lines["width_m"].to_numpy(dtype=float)
        rows = np.flatnonzero(lines["bridge"].to_numpy(dtype=bool) & (bh.group >= 0))
        self.rows = rows[~np.isin(rows, list(bh.hung))]
        self.pads = shapely.buffer(geoms[self.rows], width[self.rows] / 2, cap_style="flat")
        self.tree = shapely.STRtree(self.pads)
        self.level = lambda row, xz: float(bh.heights(int(row), xz, dem)[0])

    def of(self, st) -> list:
        line = shapely.LineString(st.xz)
        cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(st.xz, axis=0).T))]
        out = []
        for k in self.tree.query(line, predicate="intersects"):
            part = shapely.intersection(line, self.pads[k])
            if part.length < 0.2:
                continue
            p = shapely.line_interpolate_point(shapely.get_parts(part)[0], 0.5, normalized=True)
            top = np.interp(shapely.line_locate_point(line, p), cum, st.top)
            over = self.level(self.rows[k], shapely.get_coordinates(p)) - top
            if st.source == "abutment" or abs(over) < PARAPET_M:
                out.append(shapely.buffer(self.pads[k], BESIDE_DECK_M))
        return out


def tops(steps: list, half: float, room: Room, decks: OverTops | None = None) -> int:
    """Marks where vehicles pass over a retaining wall's top: at a deck's end, or a street over it. `decks`:
    all bridges, those of trains and people too."""
    n = 0
    for st in steps:
        line = shapely.LineString(st.xz)
        hit = room.all.query(line, predicate="dwithin", distance=half)
        st.under = []
        if st.source in TUBE:
            continue
        over = [*shapely.buffer(room.shapes[hit], half + 0.1)]
        over += decks.of(st) if decks else []
        if over:
            part = shapely.intersection(line, shapely.union_all(over))
            st.under = [
                g
                for g in shapely.get_parts(
                    shapely.line_merge(part) if part.geom_type != "LineString" else part
                )
                if g.geom_type == "LineString" and g.length > 0.2
            ]
        n += len(st.under)
    return n


def _eased(p: np.ndarray, q: np.ndarray, s: np.ndarray, still: np.ndarray, need: float, room: Room):
    """The points beside a stretch that stepped back go with it a little, so that the wall has no jag there;
    not into what drives past. `still`: these stay. Moves them in place, returns which."""
    o = q - p
    much = np.hypot(*o.T)
    w = much[None, :] - EASE * np.abs(s[:, None] - s[None, :])
    j = w.argmax(axis=1)
    most = w[np.arange(len(p)), j]
    go = np.flatnonzero((most > much + 0.02) & ~still)
    to = p[go] + o[j[go]] / much[j[go], None] * most[go, None]
    ok = np.ones(len(go), bool)
    ok[room.tree.query(shapely.points(to), predicate="dwithin", distance=need)[0]] = False
    q[go[ok]] = to[ok]
    out = np.zeros(len(p), bool)
    out[go[ok]] = True
    return out


def retaining_walls(steps: list, half: float, room: Room, ends: np.ndarray | None = None) -> dict:
    """The walls between two levels, stepped back in place; never opened: the ground would slope there.
    `ends`: the decks' ends (wall_deck_ends.deck_ends)."""
    held = shapely.STRtree(shapely.points(ends if ends is not None else np.empty((0, 2))))
    n = {"walls": 0, "stepped_back_m": 0.0, "left_in_the_way_m": 0.0}
    for st in steps:
        if st.source in LEFT or len(st.xz) < 2:
            continue
        q, s, moved, far = shift(st.xz, half, room)
        if far.any():
            ok = _from_the_foot(q, far, half, room)
            moved, far = moved | ok, far & ~ok
        p = shapely.get_coordinates(shapely.line_interpolate_point(shapely.LineString(st.xz), s))
        if len(held) and moved.any():
            hold = np.zeros(len(s), bool)
            hold[held.query(shapely.points(p), predicate="dwithin", distance=HOLD_M)[0]] = True
            q[hold], far, moved = p[hold], far | (moved & hold), moved & ~hold
            far_or_held = far | hold
        else:
            far_or_held = far
        if moved.any():
            moved = moved | _eased(p, q, s, far_or_held, half + MARGIN_M, room)
        if far.any():
            n["left_in_the_way_m"] += float(np.gradient(s)[far].sum())
        if not moved.any():
            continue
        own = np.r_[0.0, np.cumsum(np.hypot(*np.diff(st.xz, axis=0).T))]
        keep = np.r_[True, np.hypot(*np.diff(q, axis=0).T) > 1e-3]
        # only the points the line needs
        line = shapely.LineString(q[keep])
        if len(q[keep]) < 2:
            continue
        slim = shapely.get_coordinates(shapely.simplify(line, 0.06))
        at = np.r_[0.0, np.cumsum(np.hypot(*np.diff(q[keep], axis=0).T))]
        where = np.interp(shapely.line_locate_point(line, shapely.points(slim)), at, s[keep])
        st.xz, st.top, st.bottom = slim, np.interp(where, own, st.top), np.interp(where, own, st.bottom)
        st.back = q[moved]
        n["walls"] += 1
        n["stepped_back_m"] += float(np.gradient(s)[moved].sum())
    return {k: round(v) for k, v in n.items()}
