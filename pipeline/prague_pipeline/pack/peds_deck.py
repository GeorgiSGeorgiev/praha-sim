"""Walkways on bridges lie on the bridge as it is drawn, inside its railing (user 2026-12-28: "some people
still walk next to the bridge in the air, behind the barriers").

A bridge's pavement is mapped as a line of its own, and the deck drawn is a widened carriageway or a
straightened outline: at 150 walkways the line ran up to some metres beside it. Here the decks, slabs and
railings of the finest tiles are what counts: a walkway's points in the air move onto the nearest deck of
their level (`Drawn.settle`), those that only hover over the street by the bridge's end are draped on it,
and the band people spread over ends at the deck's edge or railing (`Drawn.room`). Checked by
web/tests/unit/sim/bridge-walk.test.ts.
"""

from __future__ import annotations

import numpy as np
import shapely

from . import lines as ln
from .bridge_heights import DECK_LIFT_M
from .sim_heights import DRAPE, H_OFFSET_M, densify_flagged, to_u16, walk_heights

KIND_SLAB, KIND_PARAPET = 5, 7
LEVEL_M = 0.75  # a deck this near in height is the one they walk on
LANDED_M = 0.8  # this little over the ground is on the ground, where no deck is
RAIL_M = 0.5  # a railing and half a person
NEAR_M = 9.0  # how far a deck may lie beside its walkway
STEP_M = 3.0
LEAST_M2 = 2.0  # a sliver of deck outside the railing is no place to walk
OWN_M = 0.4  # a deck whose middle line runs this near the walkway is its own ...
OWN_SHARE = 0.8  # ... where that is so for this share of it (not a deck that only crosses it)
INSETS_M = (1.0, 0.7, 0.4, 0.1)  # room wished to both sides, less where there is less
EASY_M = 2.5  # ... as far as the way does not move more than this for it


class Drawn:
    """`tiles`: the line lists of the finest tiles ({(tx, tz): [TileLine]}); `ground(xz)`: heights."""

    def __init__(self, tiles: dict, ground):
        self.ground = ground
        shapes, tops, rails, rail_h, axes = [], [], [], [], []
        for line in (q for t in tiles.values() for q in t if q.h is not None and len(q.xz) >= 2):
            xz, h = np.asarray(line.xz, dtype=float), np.asarray(line.h, dtype=float)
            if line.kind == KIND_PARAPET:
                for a in range(len(xz) - 1):
                    rails.append(shapely.linestrings(xz[a : a + 2]))
                    rail_h.append(h[a : a + 2].mean())
            elif line.kind == KIND_SLAB and len(xz) >= 3:
                shapes.append(shapely.make_valid(shapely.polygons(xz)))
                tops.append((xz, h + DECK_LIFT_M))
            elif line.kind in (ln.KIND_ROAD, ln.KIND_RAIL) and line.flags & ln.FLAG_BRIDGE:
                pad = shapely.buffer(shapely.linestrings(xz), line.width_m / 2, cap_style="flat")
                shapes.append(pad)
                tops.append((xz, h + DECK_LIFT_M))
                axes.append(len(shapes) - 1)
        self.shapes = np.array(shapes, dtype=object)
        self.tops = tops
        self.tree = shapely.STRtree(self.shapes)
        self.axis_of = np.array(axes, dtype=int)
        self.axis_tree = shapely.STRtree([shapely.linestrings(tops[k][0]) for k in axes])
        self.rails = np.array(rails, dtype=object)
        self.rail_h = np.array(rail_h)
        self.rail_tree = shapely.STRtree(self.rails)

    def _top(self, k: int, x: float, z: float) -> float:
        """Height of piece k nearest to (x, z)."""
        xz, h = self.tops[k]
        d = np.diff(xz, axis=0)
        t = ((np.array([x, z]) - xz[:-1]) * d).sum(axis=1) / np.maximum((d**2).sum(axis=1), 1e-9)
        t = t.clip(0, 1)
        off = np.hypot(*(xz[:-1] + d * t[:, None] - [x, z]).T)
        i = int(np.argmin(off))
        return float(h[i] + (h[i + 1] - h[i]) * t[i])

    def as_drawn(self, xz: np.ndarray, y: np.ndarray) -> np.ndarray:
        """The heights `y` (u16) of a walkway whose own deck is drawn at another level. Decks side by side
        are drawn level with each other (pack/deck_outline.py): the pavement of a ramp of Most Barikádníků
        ended on the slope below by its own line and was drawn up on the ramp; people walked 6 m under it."""
        on = np.flatnonzero(y != DRAPE)
        if not len(on) or not len(self.axis_of):
            return y
        i, k = self.axis_tree.query(shapely.points(xz[on]), predicate="dwithin", distance=OWN_M)
        tops: dict[int, float] = {}
        for a, b in zip(on[i].tolist(), self.axis_of[k].tolist(), strict=True):
            t = self._top(b, *xz[a])
            if a not in tops or abs(t - H_OFFSET_M - y[a] / 100) < abs(tops[a] - H_OFFSET_M - y[a] / 100):
                tops[a] = t
        if len(tops) < OWN_SHARE * len(on):
            return y
        out = y.copy()
        for a, t in tops.items():
            if abs(t - H_OFFSET_M - y[a] / 100) > LEVEL_M:
                out[a] = to_u16(np.array([t]))[0]
        return out

    def around(self, x: float, z: float, y: float):
        """The deck within NEAR_M of (x, z) at height y, less what its railings take."""
        near = shapely.box(x - NEAR_M, z - NEAR_M, x + NEAR_M, z + NEAR_M)
        at = shapely.Point(x, z)
        own = [
            k for k in self.tree.query(near, predicate="intersects") if abs(self._top(k, x, z) - y) < LEVEL_M
        ]
        if not own:
            return None
        deck = shapely.intersection(shapely.union_all(self.shapes[own]), near)
        i = self.rail_tree.query(at, predicate="dwithin", distance=NEAR_M + 1)
        i = i[np.abs(self.rail_h[i] + DECK_LIFT_M - y) < 2 * LEVEL_M]
        if len(i):
            deck = shapely.difference(deck, shapely.union_all(shapely.buffer(self.rails[i], RAIL_M)))
        parts = [q for q in shapely.get_parts(deck) if q.geom_type == "Polygon" and q.area > LEAST_M2]
        return shapely.union_all(parts) if parts else None

    def settle(self, xz: np.ndarray, y: np.ndarray, half: float) -> tuple[np.ndarray, np.ndarray, dict]:
        """The points of a bridge walkway (u16 heights `y`) on what is drawn. Counts: moved, draped, and
        those with no deck near them."""
        out, h = xz.astype(float).copy(), y.copy()
        count = {"moved": 0, "draped": 0, "nowhere": 0}
        g = self.ground(xz)
        for i in np.flatnonzero(y != DRAPE):
            top = y[i] / 100 + H_OFFSET_M
            deck = self.around(*xz[i], top)
            at = shapely.Point(xz[i])
            if deck is None or shapely.distance(deck, at) > EASY_M:
                if abs(top - g[i]) < LANDED_M * 1.5:
                    h[i] = DRAPE
                    count["draped"] += 1
                    continue
            if deck is None:
                count["nowhere"] += 1
                continue
            for wish in INSETS_M:
                room = shapely.buffer(deck, -min(wish, half))
                if room.is_empty or (shapely.distance(room, at) > EASY_M and wish != INSETS_M[-1]):
                    continue
                if shapely.distance(room, at) > 0.01:
                    out[i] = shapely.get_coordinates(shapely.shortest_line(room, at))[0]
                    count["moved"] += 1
                break
            else:
                count["nowhere"] += 1
        return out, h, count

    def room(self, xz: np.ndarray, y: np.ndarray, reach: float) -> tuple[np.ndarray, np.ndarray]:
        """Metres of deck to the map's right and left of each point (u16 heights), at most `reach`; `reach`
        where the point is on the ground."""
        right, left = np.full(len(xz), reach), np.full(len(xz), reach)
        d = np.gradient(xz, axis=0)
        d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
        g = self.ground(xz)
        for i in np.flatnonzero(y != DRAPE):
            top = y[i] / 100 + H_OFFSET_M
            if abs(top - g[i]) < LANDED_M:
                continue
            deck = self.around(*xz[i], top)
            if deck is None or not shapely.intersects(deck, shapely.Point(xz[i])):
                continue
            # (scene z points south: the right of the way is (-dz, dx))
            for side, sign in ((right, 1), (left, -1)):
                to = xz[i] + sign * reach * np.array([-d[i, 1], d[i, 0]])
                ray = shapely.intersection(shapely.linestrings([xz[i], to]), deck)
                own = [q for q in shapely.get_parts(ray) if shapely.distance(q, shapely.Point(xz[i])) < 0.02]
                side[i] = max((shapely.length(q) for q in own), default=0.0)
        return right, left


def settle_nodes(
    drawn: Drawn, hm, nodes: np.ndarray, pieces: list, width: np.ndarray
) -> tuple[np.ndarray, int]:
    """The ends of the bridge walkways first, so that every way that meets there ends at the same place.
    `pieces`: way, points, node a, node b."""
    out, done = nodes.copy(), {}
    for src, seg, a, b in pieces:
        p = densify_flagged(np.asarray(seg, dtype=float), np.ones(len(seg), dtype=bool), STEP_M)
        y, *_ = walk_heights(hm, p, True)
        y = drawn.as_drawn(p, y)
        for node, k in ((a, 0), (b, -1)):
            if node in done or y[k] == DRAPE:
                continue
            q, _, n = drawn.settle(nodes[[node]], y[[k]], _half(width[src]))
            done[node] = n["moved"]
            out[node] = q[0]
    return out, sum(done.values())


def _half(width: float) -> float:
    return float(width) / 2 if np.isfinite(width) else 1.2


def on_decks(drawn: Drawn, p: np.ndarray, y: np.ndarray, width: float, count: dict):
    """A bridge walkway's points and heights on the deck drawn (its ends are nodes: they stay)."""
    q, h, n = drawn.settle(p, drawn.as_drawn(p, y), _half(width))
    q[0], q[-1] = p[0], p[-1]
    for k in ("moved", "draped", "nowhere"):
        count[k] += n[k]
    if n["nowhere"] > 1:
        m = p[len(p) // 2]
        at = [round(float(m[0])), round(float(m[1])), round(float(np.hypot(*np.diff(p, axis=0).T).sum()))]
        count["no_deck_x_z_len"].append(at)
    # (points that came to lie on each other)
    keep = np.r_[True, np.hypot(*np.diff(q, axis=0).T) > 0.05]
    keep[-1] = True
    if len(q) > 2 and np.hypot(*(q[-1] - q[np.flatnonzero(keep)[-2]])) <= 0.05 and keep.sum() > 2:
        keep[np.flatnonzero(keep)[-2]] = False
    return q[keep], h[keep]


LEAST_BAND_M = 0.5


def side_room(drawn: Drawn, polys: list, ys: list, side: np.ndarray, width: np.ndarray, flags) -> int:
    """`side` and `width` (changed in place) so that nobody is put beside a deck or in its railing."""
    n = 0
    for k, (p, y) in enumerate(zip(polys, ys, strict=True)):
        if flags[k] & 2 or (y != DRAPE).sum() < 2:  # (under the ground)
            continue
        s, w = float(side[k]), float(width[k])
        cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        at = np.union1d(cum, np.arange(0.0, cum[-1], STEP_M))
        q = np.column_stack([np.interp(at, cum, p[:, 0]), np.interp(at, cum, p[:, 1])])
        seg = np.clip(np.searchsorted(cum, at, side="right") - 1, 0, len(p) - 2)
        known = (y[seg] != DRAPE) & (y[seg + 1] != DRAPE)
        h = np.interp(at, cum, np.where(y == DRAPE, 0, y).astype(float))
        h = np.where(known, np.rint(h), DRAPE).astype(np.uint16)
        right, left = drawn.room(q, h, s + w / 2)
        free = np.minimum(right, left)
        if s > 0:  # a road's pavements, right (8) or left (16) only
            free = right if flags[k] & 8 else left if flags[k] & 16 else free
        room = float(free.min())
        if room >= s + w / 2 - 0.02:
            continue
        n += 1
        if s > 0:
            width[k] = max(LEAST_BAND_M, min(w, 1.2))
            side[k] = max(0.1, min(s, room - width[k] / 2))
        else:
            width[k] = max(LEAST_BAND_M, 2 * room)
    return n
