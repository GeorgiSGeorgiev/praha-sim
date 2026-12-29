"""The drawn ground under footpaths and streets beside retaining walls, corner by corner of the grid.

The LOD 0 ground is a 5 m grid cut along the walls (pack/steps.py). Beside a wall's end, between two walls
close together or where a cell is crossed twice, a single grid corner may stand metres off the path or the
street that runs over it: a pit or a hump in an even pavement (user 2026-12-24, 209 places). Rule: where the
ground under a way jumps, the corners of its cells *on the way's own side of the walls* take the way's level;
what still jumps after that is carried as a short ramp of its own (`slabs`). Tunnel cuttings and the ground at
bridge ends keep the shape their own rules gave them.

A way's level is its graded profile (streets, tracks) or, for footpaths, the running median of the drawn
ground along it, no steeper than SLOPE. Streets go before footpaths.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import shapely

from ..areas import TILE_SIZE
from . import evenness
from .drawn_ground import DrawnGround
from .grading_base import Profiles, profile_height
from .lines import ROAD_CLASS
from .portals import zone

NEAR_WALL_M = 10.0  # only ways this near a wall: elsewhere the ground is smooth
SAMPLE_M = 0.5
JUMP_M = 0.35  # the ground rises this much from one sample to the next: a jump ...
OFF_M = 0.25  # ... and corners are moved where it lies this far off the way's level
REACH_M = 8.0  # this far to either side of a jump
MEDIAN_N = 25  # 12 m: a pit or hump shorter than half of it is not the way's level
SLOPE = 0.5
ROUNDS = 4
HOLD_M = 0.2  # a corner under another street at a level this different is left alone
WORSE_M = 0.08  # a street's hump grown by this: the corners moved within PUT_BACK_M go back
PUT_BACK_M = 9.0
SLAB_JUMP_M = 0.4  # a footpath whose ground still jumps this much between samples gets a ramp
SLAB_CLEAR_M = 0.06
MEETS_M = 0.15  # a ramp goes on until it lies this near the ground
END_OFF_M = 0.6  # ... and is left out where its path ends higher than this over it
HIGH_M = 5.0  # nor does it stand higher over the ground
DECK_END_M = 9.0  # corners this near a bridge's end stay: the ground there meets the deck
STAIRS = ROAD_CLASS["steps"]


@dataclass
class Slab:
    """A stretch of a footpath with heights of its own: row of the line table, from .. to along it (m)."""

    row: int
    s: np.ndarray
    xz: np.ndarray
    h: np.ndarray
    half: float


def _smooth(s: np.ndarray, g: np.ndarray) -> np.ndarray:
    """The running median of the ground, then the mean of its upper and lower hulls of slope SLOPE."""
    n = min(MEDIAN_N, 2 * (len(g) // 2) - 1)
    if n >= 3:
        k = n // 2
        g = np.median(np.lib.stride_tricks.sliding_window_view(np.pad(g, k, mode="edge"), 2 * k + 1), axis=1)
    d = np.abs(s[:, None] - s[None, :]) * SLOPE
    return ((g[None, :] - d).max(axis=1) + (g[None, :] + d).min(axis=1)) / 2


def _this_side(c: np.ndarray, off: np.ndarray, walls: shapely.STRtree) -> np.ndarray:
    """The way's edge beside each middle `c`, or the middle itself where a wall stands between them: the
    ground beyond is another level (a ramp climbed the wall's face and down again, user 2026-12-24)."""
    out = c + off
    if len(c):
        seg = shapely.linestrings(np.stack([c, out], axis=1))
        hit = np.unique(walls.query(seg, predicate="intersects")[0])
        out[hit] = c[hit]
    return out


class _Ways:
    """Samples along the ways near walls: centre and both edges."""

    def __init__(self, P: Profiles, walls: shapely.STRtree, keep: np.ndarray, inside):
        near = np.unique(walls.query(P.geoms, predicate="dwithin", distance=NEAR_WALL_M)[0])
        near = near[keep[near]]
        s = [np.append(np.arange(0.0, P.length[i], SAMPLE_M), P.length[i]) for i in near]
        self.line = np.repeat(near, [len(q) for q in s]) if len(near) else np.zeros(0, dtype=int)
        self.s = np.concatenate(s) if s else np.zeros(0)
        g = P.geoms[self.line]
        length = P.length[self.line]
        c = shapely.get_coordinates(shapely.line_interpolate_point(g, self.s))
        a = shapely.get_coordinates(shapely.line_interpolate_point(g, np.maximum(self.s - 0.5, 0.0)))
        b = shapely.get_coordinates(shapely.line_interpolate_point(g, np.minimum(self.s + 0.5, length)))
        u = (b - a) / np.maximum(np.hypot(*(b - a).T), 1e-9)[:, None]
        off = np.column_stack([-u[:, 1], u[:, 0]]) * (0.9 * P.half[self.line])[:, None]
        ok = inside(c)
        self.line, self.s = self.line[ok], self.s[ok]
        c, off = c[ok], off[ok]
        self.pts = [c, _this_side(c, off, walls), _this_side(c, -off, walls)]
        self.first = np.r_[True, self.line[1:] != self.line[:-1]] if len(self.line) else np.zeros(0, bool)

    def runs(self):
        at = np.r_[np.flatnonzero(self.first), len(self.line)]
        return [slice(a, b) for a, b in zip(at[:-1], at[1:], strict=True)]

    def jumps(self, h: np.ndarray, over: float) -> np.ndarray:
        """Per sample: within REACH_M of a jump of the ground `h` along the same way."""
        out = np.zeros(len(h), dtype=bool)
        j = np.r_[False, (np.abs(np.diff(h)) > over)] & ~self.first
        k = int(REACH_M / SAMPLE_M)
        for r in self.runs():
            at = np.flatnonzero(j[r])
            for i in at:
                out[r.start + max(i - 1 - k, 0) : min(r.start + i + k, r.stop)] = True
        return out


class _Corners:
    """The grid corners of all tiles as one: heights read and written at (i, j) = scene x, z / cell."""

    def __init__(self, ground: DrawnGround):
        self.g, self.per = ground, round(TILE_SIZE / ground.cell)

    def _of(self, i: int, j: int):
        for tx in {(i - 1) // self.per, i // self.per, (i + 1) // self.per}:
            for tz in {(j - 1) // self.per, j // self.per, (j + 1) // self.per}:
                got = self.g.grids.get((tx, tz))
                if got is None:
                    continue
                h, n = got
                a, b = i - tx * self.per + 1, j - tz * self.per + 1
                if 0 <= a < n + 2 and 0 <= b < n + 2:
                    yield h, b * (n + 2) + a

    def get(self, i: int, j: int) -> float | None:
        return next((float(h[k]) for h, k in self._of(i, j)), None)

    def set(self, i: int, j: int, y: float) -> None:
        for h, k in self._of(i, j):
            h[k] = y


def _wants(pts: np.ndarray, level: np.ndarray, cell: float, walls: shapely.STRtree) -> dict:
    """Corner -> levels asked for, from points whose ground is off: the corners on the points' side."""
    i0, j0 = np.floor(pts[:, 0] / cell).astype(int), np.floor(pts[:, 1] / cell).astype(int)
    out: dict[tuple[int, int], list[float]] = {}
    for di, dj in ((0, 0), (1, 0), (0, 1), (1, 1)):
        i, j = i0 + di, j0 + dj
        seg = shapely.linestrings(np.stack([pts, np.column_stack([i, j]) * cell], axis=1))
        cut = np.zeros(len(pts), dtype=bool)
        cut[np.unique(walls.query(seg, predicate="intersects")[0])] = True
        for a, b, y in zip(i[~cut].tolist(), j[~cut].tolist(), level[~cut].tolist(), strict=True):
            out.setdefault((a, b), []).append(y)
    return out


def _own_ground(P: Profiles, lines) -> shapely.STRtree:
    """Ground shaped by other rules: tunnel cuttings with their banks (portals.zone), and bridge ends. A
    footpath over a cutting lifted its floor by a metre before the opening (2026-12-24)."""
    out = [zone(p) for p in getattr(P, "portals", None) or []]
    if "bridge" in lines and lines["bridge"].any():
        g = lines["geometry"].to_numpy()[lines["bridge"].to_numpy(dtype=bool)]
        ends = np.concatenate([shapely.get_point(g, 0), shapely.get_point(g, -1)])
        out += shapely.buffer(ends, DECK_END_M).tolist()
    return shapely.STRtree(np.asarray(out, dtype=object))


def settle(P: Profiles, ground: DrawnGround, walls: list, lines) -> tuple[list[Slab], dict]:
    """Moves grid corners in place; the ramps still needed, and counts."""
    counts: dict = {"corners": 0, "corners_over_1m": 0, "ramps": 0, "ramps_m": 0, "ramps_x_z_m": []}
    if not walls:
        return [], counts
    tree = shapely.STRtree(np.asarray(walls, dtype=object))
    cls = lines["cls"].to_numpy()
    n_tiles = np.array(list(ground.grids))

    def inside(c: np.ndarray) -> np.ndarray:
        t = np.floor(c / TILE_SIZE).astype(int)
        return np.isin(t[:, 0] * 1000 + t[:, 1], n_tiles[:, 0] * 1000 + n_tiles[:, 1])

    own_ground = _own_ground(P, lines)
    seen: dict[tuple[int, int], bool] = {}

    def fixed(i: int, j: int) -> bool:
        if (i, j) not in seen:
            seen[i, j] = bool(
                len(own_ground.query(shapely.Point(i * cell, j * cell), predicate="intersects"))
            )
        return seen[i, j]

    streets = _Ways(P, tree, np.ones(len(P), dtype=bool), inside)
    Q = P.paths
    paths = _Ways(Q, tree, cls[Q.row] != STAIRS, inside) if Q is not None and len(Q) else None
    corners = _Corners(ground)
    cell = ground.cell
    level_s = profile_height(P, streets.line, streets.s)
    held: dict[tuple[int, int], float] = {}
    moved: dict[tuple[int, int], float] = {}

    def on_path(i: int, j: int, y: float) -> bool:
        """The corner lies on a footpath that runs at another level than `y`: a yard over a pavement took the
        pavement's corner up with it where the wall between them ends (-1465, -2235, user 2026-12-29)."""
        q = shapely.Point(i * cell, j * cell)
        for k in Q.tree.query(q, predicate="dwithin", distance=float(Q.half.max())):
            if shapely.distance(Q.geoms[k], q) < Q.half[k] and cls[Q.row[k]] != STAIRS:
                at = shapely.line_locate_point(Q.geoms[[k]], q)
                if abs(float(profile_height(Q, np.array([k]), at)[0]) - y) > HOLD_M:
                    return True
        return False

    def press(ways: _Ways, level: np.ndarray, P_: Profiles, own: bool) -> int:
        """One round: corners under the ways' stretches with a jump take their level."""
        wants: dict = {}
        heights = [ground.at(*p.T) for p in ways.pts]
        mask = np.zeros(len(ways.s), dtype=bool)
        for h in heights:
            mask |= ways.jumps(np.nan_to_num(h, nan=0.0), JUMP_M)
        for p, h in zip(ways.pts, heights, strict=True):
            bad = np.flatnonzero(mask & (np.abs(h - level) > OFF_M))
            if len(bad):
                for k, v in _wants(p[bad], level[bad], cell, tree).items():
                    wants.setdefault(k, []).extend(v)
        n = 0
        for (i, j), v in wants.items():
            y, was = float(np.median(v)), corners.get(i, j)
            if was is None or abs(y - was) < 0.02 or fixed(i, j):
                continue
            if own and Q is not None and len(Q) and on_path(i, j, y):
                continue
            if not own:
                q = shapely.Point(i * cell, j * cell)
                over = P.tree.query(q, predicate="dwithin", distance=8.0)
                over = [k for k in over if shapely.distance(P.geoms[k], q) < P.half[k] + cell * 0.7]
                if any(
                    abs(
                        float(profile_height(P, np.array([k]), shapely.line_locate_point(P.geoms[[k]], q))[0])
                        - y
                    )
                    > HOLD_M
                    for k in over
                    if not len(tree.query(shapely.shortest_line(P.geoms[k], q), predicate="intersects"))
                ):
                    held[i, j] = y
                    continue
            corners.set(i, j, y)
            moved[i, j] = moved.get((i, j), 0.0) + y - was
            n += 1
        return n

    street_at = evenness.samples(P.geoms)
    uneven = evenness.offsets(street_at, ground.at)

    def put_back() -> int:
        """Corners whose move made a street less even return to where they were."""
        now = np.abs(evenness.offsets(street_at, ground.at))
        bad = np.flatnonzero((now > evenness.BUMP_M) & (now > np.abs(uneven) + WORSE_M))
        if not len(bad) or not moved:
            return 0
        at = np.array(list(moved), dtype=float) * cell
        t = shapely.STRtree(shapely.points(street_at[2][bad], street_at[3][bad]))
        near = np.unique(t.query(shapely.points(at), predicate="dwithin", distance=PUT_BACK_M)[0])
        for i, j in [list(moved)[k] for k in near]:
            corners.set(i, j, corners.get(i, j) - moved.pop((i, j)))
        return len(near)

    for _ in range(ROUNDS):
        if not press(streets, level_s, P, True):
            break
    back = put_back()
    slabs: list[Slab] = []
    left_out = 0
    if paths is not None and len(paths.s):
        h = ground.at(*paths.pts[0].T)
        level_p = np.zeros(len(h))
        for r in paths.runs():
            level_p[r] = _smooth(paths.s[r], np.nan_to_num(h[r], nan=float(np.nanmedian(h[r]))))
        for _ in range(ROUNDS):
            if not press(paths, level_p, Q, False):
                break
        back += put_back()
        slabs, left_out = _ramps(paths, level_p, Q, ground)
    counts["corners"] = len(moved)
    counts["corners_put_back"] = back
    counts["corners_over_1m"] = sum(abs(v) > 1.0 for v in moved.values())
    counts["corners_held_by_a_street"] = len(held)
    counts["ramps"] = len(slabs)
    counts["ramps_left_out"] = left_out
    counts["ramps_m"] = round(sum(float(q.s[-1] - q.s[0]) for q in slabs))
    counts["ramps_x_z_m"] = [
        [*np.round(q.xz.mean(axis=0)).astype(int).tolist(), round(float(q.s[-1] - q.s[0]))]
        for q in sorted(slabs, key=lambda q: q.s[0] - q.s[-1])[:60]
    ]
    return slabs, counts


def _ramps(ways: _Ways, level: np.ndarray, Q: Profiles, ground: DrawnGround) -> tuple[list[Slab], int]:
    """Stretches of footpaths whose ground still jumps: on heights of their own, over the ground, on until
    they meet it. Second: how many are left out (the path ends before that, or the ramp is too high)."""
    hs = np.stack([ground.at(*p.T) for p in ways.pts])
    top = np.nanmax(np.nan_to_num(hs, nan=-1e9), axis=0)
    mask = ways.jumps(np.nan_to_num(hs[0], nan=0.0), SLAB_JUMP_M)
    out, left_out = [], 0
    for r in ways.runs():
        m = mask[r]
        if not m.any():
            continue
        s, own, g = ways.s[r], level[r], hs[0][r]
        # never under the ground: over what still stands higher the ramp climbs, no steeper than SLOPE
        d = np.abs(s[:, None] - s[None, :]) * SLOPE
        h = np.maximum(own, (np.where(m, top[r], own)[None, :] - d).max(axis=1)) + SLAB_CLEAR_M
        # (a ramp cut off at the end of the jump's own stretch hung up to 10 m in the air, 2026-12-24)
        m = m | (np.maximum(h - own, h - g) > MEETS_M)
        at = np.flatnonzero(np.diff(np.r_[False, m, False].astype(int)))
        for a, b in zip(at[::2], at[1::2], strict=True):
            if b - a < 3:
                continue
            y, g_ = h[a:b].copy(), g[a:b]
            if max(y[0] - g_[0], y[-1] - g_[-1]) > END_OFF_M or np.nanmax(y - g_) > HIGH_M:
                left_out += 1
                continue
            i = int(ways.line[r.start])
            xz = ways.pts[0][r][a:b]
            keep = np.r_[True, (np.arange(a + 1, b - 1) - a) % 2 == 0, True]  # a point each metre
            for e, k in ((0, slice(0, 3)), (-1, slice(-3, None))):  # its ends meet the ground
                y[k] += (g_[e] + SLAB_CLEAR_M / 2 - y[e]) * np.array([1, 0.6, 0.3])[:: 1 if e == 0 else -1]
            out.append(Slab(int(Q.row[i]), s[a:b][keep], xz[keep], y[keep], float(Q.half[i])))
    return out, left_out
