"""Lead-in and run-out of tram shapes along the mapped tracks (M5 part 1).

A GTFS shape starts at the first stop and ends at the last one, so a tram appeared and vanished at
its terminus, in view (user, M4). The tracks go on there: a terminus loop (smyčka), a siding, the
line back. Each tram shape is continued at both ends along the mapped tram tracks, taking the
straightest way at every junction, so a tram can come in from behind its first stop and drive on
past its last one, out of view, before it appears or leaves. All coordinates are metres in EPSG:5514.
"""

from __future__ import annotations

import numpy as np
import shapely

from .snap import LineIndex

START_RADIUS_M = 3.0  # the shape's end lies on a track within this
START_MIN_COS = 0.8  # ... that runs its way
TURN_MIN_COS = 0.5  # a junction is passed only onto a track turning less than 60°


class TrackWalker:
    """Walks the segments of a LineIndex from a point in a direction (segments meet at shared vertices).
    `radius`: how far the start may lie from a segment. With `oneway` (per way of the index, 1 = one-way
    along its geometry, as 06 edges) a segment is never walked against its way's direction (roads)."""

    def __init__(self, index: LineIndex, radius: float = START_RADIUS_M, oneway: np.ndarray | None = None):
        self.a, self.b, self.tree = index.a, index.b, index.tree
        self.radius = radius
        self.one = (
            np.asarray(oneway)[index.way].astype(int) == 1
            if oneway is not None
            else np.zeros(len(self.a), bool)
        )
        ka = np.rint(self.a * 100).astype(np.int64)
        kb = np.rint(self.b * 100).astype(np.int64)
        self.key_a = ka[:, 0] * 4_000_000_007 + ka[:, 1]
        self.key_b = kb[:, 0] * 4_000_000_007 + kb[:, 1]
        # vertex key -> segment ends there (2 * segment + 0 for its a end, + 1 for its b end)
        self.at: dict[int, list[int]] = {}
        for s, (x, y) in enumerate(zip(self.key_a.tolist(), self.key_b.tolist(), strict=True)):
            self.at.setdefault(x, []).append(2 * s)
            self.at.setdefault(y, []).append(2 * s + 1)

    def _start(self, p: np.ndarray, d: np.ndarray) -> tuple[int, bool, np.ndarray] | None:
        if self.tree is None:
            return None
        best: tuple[float, int, bool, np.ndarray] | None = None
        for s in self.tree.query(shapely.points(p), predicate="dwithin", distance=self.radius).tolist():
            ab = self.b[s] - self.a[s]
            ln = float(np.hypot(*ab))
            u = ab / ln
            c = float(u @ d)
            if abs(c) < START_MIN_COS or (self.one[s] and c < 0):
                continue
            t = min(max(float((p - self.a[s]) @ u) / ln, 0.0), 1.0)
            q = self.a[s] + t * ab
            dist = float(np.hypot(*(q - p)))
            if best is None or dist < best[0]:
                best = (dist, s, c > 0, q)
        return None if best is None else (best[1], best[2], best[3])

    def walk(self, p: np.ndarray, d: np.ndarray, length: float) -> np.ndarray:
        """Points along the tracks from `p` heading `d` (unit), up to `length` m; (0, 2) when no track."""
        st = self._start(p, d)
        if st is None:
            return np.zeros((0, 2))
        seg, fwd, cur = st
        pts: list[np.ndarray] = []
        total = 0.0
        seen = {seg}
        while total < length:
            end = self.b[seg] if fwd else self.a[seg]
            step = float(np.hypot(*(end - cur)))
            if total + step >= length:
                pts.append(cur + (end - cur) * ((length - total) / step))
                break
            if step > 1e-6:
                pts.append(end)
            total += step
            back = self.a[seg] if fwd else self.b[seg]
            dv = end - back
            dv = dv / float(np.hypot(*dv))
            key = int(self.key_b[seg] if fwd else self.key_a[seg])
            nxt: tuple[float, int, bool] | None = None
            for e in self.at.get(key, ()):
                s2 = e >> 1
                if s2 in seen:
                    continue
                f2 = (e & 1) == 0  # leaving from its a end: along it
                if self.one[s2] and not f2:
                    continue
                far = self.b[s2] if f2 else self.a[s2]
                u = far - end
                ln = float(np.hypot(*u))
                if ln < 1e-6:
                    continue
                c = float(u @ dv) / ln
                if c >= TURN_MIN_COS and (nxt is None or c > nxt[0]):
                    nxt = (c, s2, f2)
            if nxt is None:
                break
            seg, fwd, cur = nxt[1], nxt[2], end
            seen.add(seg)
        return np.array(pts) if pts else np.zeros((0, 2))


def extend_shape(xy: np.ndarray, walker: TrackWalker, length: float) -> tuple[np.ndarray, float]:
    """The shape continued at both ends along the tracks, and the length added before its start (m)."""
    if len(xy) < 2:
        return xy, 0.0
    d1 = xy[-1] - xy[-2]
    d0 = xy[0] - xy[1]
    n1 = float(np.hypot(*d1))
    n0 = float(np.hypot(*d0))
    out = walker.walk(xy[-1], d1 / n1, length) if n1 > 1e-6 else np.zeros((0, 2))
    back = walker.walk(xy[0], d0 / n0, length) if n0 > 1e-6 else np.zeros((0, 2))
    back = back[::-1]
    lead = 0.0
    if len(back):
        chain = np.vstack([back, xy[:1]])
        lead = float(np.hypot(*np.diff(chain, axis=0).T).sum())
    return np.vstack([back, xy, out]), lead
