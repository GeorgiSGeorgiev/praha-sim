"""Benches that belong together stay together (user 2026-12-28: some round a fountain were turned away,
others stood in two rows, one behind the other). Those mapped on a circle look to its middle (or all away from
it), those in a row look the same way; where one has to give way, all of them move by the same distance. Of
rows behind each other only the first is kept."""

from __future__ import annotations

import numpy as np
import shapely

LINK_M, CIRCLE_M = 7.0, 13.0  # neighbours in a row, on a circle (paths lead in between)
RADIUS_M = (2.5, 26.0)
ON_M = 0.55  # off the circle or the line
RING_N, ROW_N = 5, 3
ARC = np.radians(100)  # a circle is filled at least over this
SAME = np.radians(28)
BEHIND_M = 5.5  # one that looks at the back of another within this distance is a second row
SHIFTS_M = (0.0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.3, -1.3, 1.8, -1.8, 2.4, 3.0)


def wrap(a):
    return (np.asarray(a) + np.pi) % (2 * np.pi) - np.pi


def pairs(p: np.ndarray, link: float) -> np.ndarray:
    """(m, 2) pairs of points no farther apart than `link`, each once."""
    pt = shapely.points(p)
    i, j = shapely.STRtree(pt).query(pt, predicate="dwithin", distance=link)
    return np.column_stack([i, j])[i < j]


def clusters(p: np.ndarray, link: float) -> list[np.ndarray]:
    """Points joined by steps no longer than `link`."""
    if not len(p):
        return []
    root = np.arange(len(p))

    def find(i: int) -> int:
        while root[i] != i:
            root[i] = i = root[root[i]]
        return i

    for i, j in pairs(p, link):
        root[find(i)] = find(j)
    lab = np.array([find(i) for i in range(len(p))])
    o = np.argsort(lab, kind="stable")
    return np.split(o, np.flatnonzero(np.diff(lab[o])) + 1)


def _circle(p: np.ndarray) -> tuple[np.ndarray, float] | None:
    """The circle nearest to all these points."""
    m = np.column_stack([2 * p, np.ones(len(p))])
    s, _, rank, _ = np.linalg.lstsq(m, (p**2).sum(axis=1), rcond=None)
    r2 = s[2] + s[0] ** 2 + s[1] ** 2
    return (s[:2], float(np.sqrt(r2))) if rank == 3 and r2 > 0 else None


def _arc(p: np.ndarray, c: np.ndarray) -> float:
    """The part of the circle round c the points lie on (radians): all but the widest gap."""
    t = np.sort(np.arctan2(p[:, 1] - c[1], p[:, 0] - c[0]))
    return float(2 * np.pi - np.diff(np.r_[t, t[0] + 2 * np.pi]).max())


def rings(p: np.ndarray) -> list[tuple[np.ndarray, np.ndarray, float]]:
    """(which points, middle, radius) of every circle of benches."""
    out = []
    rng = np.random.default_rng(3)
    for k in clusters(p, CIRCLE_M):
        while len(k) >= RING_N:
            o = p[k].mean(axis=0)  # (near the origin the squares keep their digits)
            q = p[k] - o
            best: np.ndarray = np.empty(0, dtype=int)
            for _ in range(min(600, 40 * len(k))):
                got = _circle(q[rng.choice(len(k), 3, replace=False)])
                if got is None or not RADIUS_M[0] <= got[1] <= RADIUS_M[1]:
                    continue
                on = np.flatnonzero(np.abs(np.hypot(*(q - got[0]).T) - got[1]) < ON_M)
                if len(on) > len(best) and _arc(q[on], got[0]) >= ARC:
                    best = on
            if len(best) < RING_N:
                break
            c, r = _circle(q[best]) or (None, 0.0)
            far = np.abs(np.hypot(*(q[best] - c).T) - r).max() if c is not None else np.inf
            if far < 1.6 * ON_M:
                out.append((k[best], c + o, r))
            k = np.delete(k, best)
    return out


def rows(p: np.ndarray, a: np.ndarray) -> list[np.ndarray]:
    """Benches side by side in one line that look nearly the same way, in their order along it."""
    out = []
    for k in clusters(p, LINK_M):
        left = list(k)
        while len(left) >= ROW_N:
            i = left.pop(0)
            t = np.array([-np.sin(a[i]), np.cos(a[i])])
            n = np.array([np.cos(a[i]), np.sin(a[i])])
            d = p[left] - p[i]
            ok = (np.abs(d @ n) < 0.12 * np.abs(d @ t) + 0.45) & (np.abs(wrap(a[left] - a[i])) < SAME)
            one = np.array([i, *np.array(left)[ok]], dtype=int)
            if len(one) < ROW_N:
                continue
            s = (p[one] - p[i]) @ t
            one = one[np.argsort(s)]
            # (the part without a gap that the first one is in)
            run = np.split(one, np.flatnonzero(np.diff(np.sort(s)) > LINK_M) + 1)
            one = next(r for r in run if i in r)
            q = p[one] - p[one].mean(axis=0)
            if len(one) >= ROW_N and np.abs(q @ np.linalg.svd(q)[2][1]).max() < ON_M:
                out.append(one)
                left = [j for j in left if j not in set(one.tolist())]
    return out


def second(p: np.ndarray, a: np.ndarray, long: np.ndarray) -> np.ndarray:
    """Which benches look at the back of another one that looks the same way."""
    out = np.zeros(len(p), dtype=bool)
    if len(p) < 2:
        return out
    q = pairs(p, BEHIND_M + 1.5)
    q = np.vstack([q, q[:, ::-1]])
    out[q[hides(p[q[:, 0]], a[q[:, 0]], long[q[:, 0]], p[q[:, 1]], a[q[:, 1]], long[q[:, 1]]), 0]] = True
    return out


def hides(p, a, long, q, b, wide) -> np.ndarray:
    """Whether the bench at q (looking b) stands before the one at p, its back to it."""
    d = np.asarray(q) - np.asarray(p)
    on = d[..., 0] * np.cos(a) + d[..., 1] * np.sin(a)
    side = np.abs(-d[..., 0] * np.sin(a) + d[..., 1] * np.cos(a))
    return (on > 0.45) & (on < BEHIND_M) & (side < (long + wide) / 2 + 0.3) & (np.cos(wrap(a - b)) > 0.75)


class Seats:
    """The benches that stand already."""

    def __init__(self) -> None:
        self.cells: dict[tuple[int, int], list] = {}

    def add(self, q, a: float, long: float) -> None:
        self.cells.setdefault((int(q[0] // 8), int(q[1] // 8)), []).append((q[0], q[1], a, long))

    def row(self, q, a: float, long: float) -> bool:
        """One that looks the same way stands right before or behind this place."""
        i, j = int(q[0] // 8), int(q[1] // 8)
        near = [s for u in (-1, 0, 1) for v in (-1, 0, 1) for s in self.cells.get((i + u, j + v), ())]
        if not near:
            return False
        n = np.array(near)
        there = (n[:, :2], n[:, 2], n[:, 3])
        me = (np.broadcast_to(q, n[:, :2].shape), np.full(len(n), a), np.full(len(n), long))
        return bool((hides(*me, *there) | hides(*there, *me)).any())


class Group:
    """Benches of one pattern: where each stands when all of them give way by `m` metres."""

    def __init__(self, who: np.ndarray, p: np.ndarray, a: np.ndarray, ring=None):
        self.who, self.ring = who, ring
        if ring is None:
            self.mid = p[who].mean(axis=0)
            q = p[who] - self.mid
            t = np.linalg.svd(q)[2][0]
            n = np.array([-t[1], t[0]])
            mean = np.arctan2(np.sin(a[who]).sum(), np.cos(a[who]).sum())
            n = n if n @ [np.cos(mean), np.sin(mean)] > 0 else -n
            self.t, self.n, self.s = t, n, q @ t
            self.a = np.full(len(who), np.arctan2(n[1], n[0]))
        else:
            c, r = ring
            d = p[who] - c
            self.th = np.arctan2(d[:, 1], d[:, 0])
            u = np.column_stack([np.cos(self.th), np.sin(self.th)])
            look = (u * np.column_stack([np.cos(a[who]), np.sin(a[who])])).sum(axis=1)
            self.out = 1 if look.sum() > 0 else -1
            self.c, self.r = c, r
            self.a = np.arctan2(u[:, 1] * self.out, u[:, 0] * self.out)

    def at(self, k: int, m: float, along: float = 0.0) -> tuple[np.ndarray, float]:
        """Bench k, all of them `m` back from where they look, itself `along` metres on in its row."""
        if self.ring is None:
            return self.mid + self.t * (self.s[k] + along) - self.n * m, float(self.a[k])
        r = max(self.r - m * self.out, 1.5)
        th = self.th[k] + along / r
        u = np.array([np.cos(th), np.sin(th)])
        return self.c + u * r, float(np.arctan2(u[1] * self.out, u[0] * self.out))


def groups(p: np.ndarray, a: np.ndarray) -> list[Group]:
    out = [Group(k, p, a, (c, r)) for k, c, r in rings(p)]
    rest = np.setdiff1d(np.arange(len(p)), np.concatenate([g.who for g in out]) if out else [])
    return out + [Group(rest[k], p, a) for k in rows(p[rest], a[rest])]


__all__ = ["Group", "Seats", "groups", "hides", "rings", "rows", "second"]
