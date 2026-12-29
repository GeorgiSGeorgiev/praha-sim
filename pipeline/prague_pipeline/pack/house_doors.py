"""One door in one bay: the mapped entrances (`entrances.json`) and the doors of the drawn facades.

Two systems drew doors without knowing of each other: the facade shader puts the building's street door or
carriage portal into a bay of its longest street front, and the street props stand a door panel at every
mapped entrance. A panel then hung half over the arched portal (user 2026-12-24, Pohořelec) or across a
window. Now the facade's own door goes to the bay of the building's mapped entrance, which needs no panel
any more; every other mapped entrance moves to the middle of its own bay, and one whose bay already has a
door is dropped. Walls without bays keep their doors where they are mapped.
"""

from __future__ import annotations

import math

import numpy as np
import shapely

NEAR_M = 0.7  # a door belongs to a wall this near ...
FACING = 0.8  # ... that faces the same way (cosine)
JAMB_M = 0.35  # wall left on each side of a door in its bay
MIN_W = 0.9
GARAGE = 3
KEPT, FACADE, MOVED, DOUBLE, MODEL = range(5)
FATES = ("kept", "drawn_by_facade", "moved_to_bay", "same_bay_dropped", "on_model_front_dropped")

Edge = tuple[int, np.ndarray, np.ndarray, int, bool]  # footprint vertex, from, to, bays, street front


class HouseDoors:
    """The mapped entrances, given out to the walls of the buildings as the tiles are packed."""

    def __init__(self, rows: list[list[float]]):
        self.R = np.asarray(rows, dtype=float).reshape(-1, 6)
        self.fate = np.zeros(len(self.R), dtype=int)
        self.tree = shapely.STRtree(shapely.points(self.R[:, :2])) if len(self.R) else None

    def _on(self, a: np.ndarray, b: np.ndarray) -> list[int]:
        """Entrances on the wall from a to b."""
        length = float(np.hypot(*(b - a)))
        if self.tree is None or length < 0.5:
            return []
        t = (b - a) / length
        hit = self.tree.query(shapely.LineString([a, b]), predicate="dwithin", distance=NEAR_M)
        out = []
        for i in sorted(hit.tolist()):
            if self.fate[i] == MODEL:
                continue
            n = (math.cos(self.R[i, 3]), math.sin(self.R[i, 3]))
            if abs(n[0] * t[1] - n[1] * t[0]) >= FACING and 0 <= (self.R[i, :2] - a) @ t <= length:
                out.append(i)
        return out

    def give(self, edges: list[Edge], final: bool) -> tuple[int, int] | None:
        """(vertex, bay) of the facade's own door where a mapped entrance decides it, else None. `final`
        (the finest level of detail) also settles what becomes of the building's entrances."""
        found = []  # (rank, vertex, bay, row, centre of the bay, bay width)
        for v, a, b, bays, street in edges:
            if not bays:
                continue
            length = float(np.hypot(*(b - a)))
            t, bw = (b - a) / length, length / bays
            for i in self._on(a, b):
                bay = min(bays - 1, int(((self.R[i, :2] - a) @ t) // bw))
                rank = (not street, self.R[i, 5], -self.R[i, 4], i)
                found.append((rank, v, bay, i, a + t * (bay + 0.5) * bw, bw))
        found.sort(key=lambda q: q[0])
        own = next(((q[1], q[2]) for q in found if not q[0][0] and self.R[q[3], 5] != GARAGE), None)
        if final:
            self._settle(found, own)
        return own

    def _settle(self, found: list, own: tuple[int, int] | None) -> None:
        taken: set[tuple[int, int]] = set()
        if own is not None:
            taken.add(own)
        first = True
        for _, v, bay, i, mid, bw in found:
            if own == (v, bay) and first:
                self.fate[i], first = FACADE, False
            elif (v, bay) in taken:
                self.fate[i] = DOUBLE
            else:
                taken.add((v, bay))
                self.fate[i] = MOVED
                self.R[i, :2] = mid
                self.R[i, 4] = max(MIN_W, min(self.R[i, 4], bw - 2 * JAMB_M))

    def seeded(self, bay: int, a: np.ndarray, b: np.ndarray, bays: int) -> None:
        """The facade chose a bay of its own (no mapped entrance on a street front)."""
        for i in self._on(a, b):
            t = (b - a) / float(np.hypot(*(b - a)))
            if int(((self.R[i, :2] - a) @ t) // (float(np.hypot(*(b - a))) / bays)) == bay:
                self.fate[i] = DOUBLE

    def changed(self, since: tuple[np.ndarray, np.ndarray]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """(rows, their fates, the rows) settled since `since`: a tile packed in another process."""
        at = np.flatnonzero((self.fate != since[0]) | (self.R != since[1]).any(axis=1))
        return at, self.fate[at], self.R[at]

    def take(self, settled: tuple[np.ndarray, np.ndarray, np.ndarray]) -> None:
        at, fate, rows = settled
        self.fate[at], self.R[at] = fate, rows

    def off_models(self, landmarks: list[dict]) -> None:
        """No panel on a landmark's composed front: it has its own portals, between its own columns."""
        for lm in landmarks:
            for p in lm["parts"]:
                if p.get("type") == "facade" and p.get("tiers") and p.get("role") != "skip":
                    a, b = np.array([p["x0"], p["z0"]]), np.array([p["x1"], p["z1"]])
                    if np.hypot(*(b - a)) < 0.5 or self.tree is None:
                        continue
                    hit = self.tree.query(shapely.LineString([a, b]), predicate="dwithin", distance=2.5)
                    self.fate[hit] = MODEL

    def rows(self, ground) -> tuple[list[list[float]], dict[str, int]]:
        """The door panels still to draw, on the ground at their new places, and what became of the rest."""
        keep = np.isin(self.fate, (KEPT, MOVED))
        R = self.R[keep]
        y = ground(R[:, :2]) if len(R) else np.zeros(0)
        out = []
        for r, h in zip(R, y, strict=True):
            x, z, w = round(float(r[0]), 2), round(float(r[1]), 2), round(float(r[4]), 2)
            out.append([x, z, round(float(h), 2), round(float(r[3]), 4), w, int(r[5])])
        return out, {name: int((self.fate == k).sum()) for k, name in enumerate(FATES)}
