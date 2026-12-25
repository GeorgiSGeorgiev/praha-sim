"""Tram lines on a track that is still being built (M8): the published line plan of a construction project
(`services` in constructions.*.yaml) put together from pieces of today's line shapes and the new track.

A way is a list of runs. A run is a list of stop names some of today's lines call at one after another, or
a new track (`track: south`). Two runs join where their tracks meet, with a curve; stops of a run past
the meeting place fall away, so a run names one stop more than it uses to say which way its track goes.
Trips of the lines carry the day bit ONLY_NEW, trips of today they replace the bit ONLY_OLD: the browser
runs one or the other (sim/transit/index.ts). Times on the new track are estimates."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import shapely

from ..era.build import load_curated
from . import sim_heights as sh
from .frame import scene_to_wgs84, wgs84_to_scene

ONLY_NEW, ONLY_OLD = 8, 16
CURVE_M = 16.0  # a joining curve starts this far from where the tracks meet
MEET_M = 2.5  # tracks this close meet
REACH_M = (0, 10, 20, 30, 45)  # a track that ends short of the other is lengthened by as little as will do
NEW_MPS, DWELL_S = 5.5, 20  # estimates
OLD_MPS = 5.0  # a piece of today's track with no pair of stops to time it


@dataclass
class Way:
    """A piece of track with its stops: vertices (x, z), height u16, flags; stop (index, metres along)."""

    xz: np.ndarray
    y: np.ndarray
    f: np.ndarray
    stops: list[tuple[int, float]]
    times: dict[tuple[int, int], float] = field(default_factory=dict)  # seconds between two stops

    @property
    def along(self) -> np.ndarray:
        return np.r_[0.0, np.cumsum(np.hypot(*np.diff(self.xz, axis=0).T))]

    def cut(self, a: float, b: float) -> Way:
        """The piece from a to b metres."""
        s = self.along
        a, b = max(a, 0.0), min(b, float(s[-1]))
        keep = (s > a + 0.01) & (s < b - 0.01)
        ends = np.array([[np.interp(t, s, self.xz[:, k]) for k in (0, 1)] for t in (a, b)])
        near = [int(np.abs(s - t).argmin()) for t in (a, b)]
        return Way(
            np.vstack([ends[:1], self.xz[keep], ends[1:]]),
            np.r_[self.y[near[0]], self.y[keep], self.y[near[1]]].astype(np.uint16),
            np.r_[self.f[near[0]], self.f[keep], self.f[near[1]]].astype(np.uint8),
            [(i, d - a) for i, d in self.stops if a - 0.5 <= d <= b + 0.5],
            self.times,
        )


def track(paths: list[np.ndarray], stops: list[tuple[int, np.ndarray]]) -> Way:
    """A new track along `paths` one after another, each turned the way that fits the one before."""

    def gap(a: np.ndarray, b: np.ndarray) -> float:
        return float(np.hypot(*(a - b)))

    first = paths[0]
    if len(paths) > 1 and min(gap(first[0], q) for q in (paths[1][0], paths[1][-1])) < min(
        gap(first[-1], q) for q in (paths[1][0], paths[1][-1])
    ):
        first = first[::-1]
    pts = first
    for p in paths[1:]:
        p = p if gap(pts[-1], p[0]) <= gap(pts[-1], p[-1]) else p[::-1]
        if gap(pts[-1], p[0]) > MEET_M:
            raise ValueError(f"new track: a gap of {gap(pts[-1], p[0]):.0f} m near {np.round(p[0])}")
        pts = np.vstack([pts, p])
    pts = pts[np.r_[True, np.hypot(*np.diff(pts, axis=0).T) > 0.5]]
    line = shapely.LineString(pts)
    at = sorted(((i, float(line.project(shapely.Point(p)))) for i, p in stops), key=lambda s: s[1])
    return Way(pts, np.full(len(pts), sh.DRAPE, np.uint16), np.zeros(len(pts), np.uint8), at)


def _meet(a: Way, b: Way) -> tuple[float, float]:
    """Metres along a and b where a's track leaves for b's; past the end of a or before the start of b
    where one of them stops short of the other."""
    for reach in REACH_M:
        ends = [a.xz[-1] - a.xz[-2], b.xz[0] - b.xz[1]]
        tip = [e / np.hypot(*e) * reach for e in ends]
        la = shapely.LineString(np.vstack([a.xz, a.xz[-1] + tip[0]]) if reach else a.xz)
        lb = shapely.LineString(np.vstack([b.xz[0] + tip[1], b.xz]) if reach else b.xz)
        hit = shapely.intersection(la, lb)
        if hit.is_empty:
            p, q = shapely.shortest_line(la, lb).coords
            if np.hypot(p[0] - q[0], p[1] - q[1]) > MEET_M:
                continue
            return float(la.project(shapely.Point(p))), float(lb.project(shapely.Point(q))) - reach
        pts = shapely.get_coordinates(hit)
        s = [float(la.project(shapely.Point(p))) for p in pts]
        k = int(np.argmax(s))  # where both run on one track, the last of it
        return s[k], float(lb.project(shapely.Point(pts[k]))) - reach
    ends = [np.round(e).astype(int).tolist() for w in (a, b) for e in (w.xz[0], w.xz[-1])]
    raise ValueError(f"tracks that do not meet: ends {ends}")


def join(a: Way, b: Way) -> tuple[Way, np.ndarray | None]:
    """a, then b from where their tracks meet; and the curve between them (None where a runs into b)."""
    if a.stops and b.stops and a.stops[-1][0] == b.stops[0][0]:
        a, b, curve = a.cut(0, a.stops[-1][1]), b.cut(b.stops[0][1], np.inf), None
        b = Way(b.xz, b.y, b.f, b.stops[1:], b.times)
    else:
        sa, sb = _meet(a, b)
        # a stop inside the curve moves to its end
        a = Way(a.xz, a.y, a.f, [(i, min(d, sa - CURVE_M)) for i, d in a.stops if d <= sa], a.times)
        b = Way(b.xz, b.y, b.f, [(i, max(d, sb + CURVE_M)) for i, d in b.stops if d >= sb], b.times)
        a, b = a.cut(0, sa - CURVE_M), b.cut(sb + CURVE_M, np.inf)
        p, q = a.xz[-1], b.xz[0]
        u, v = a.xz[-1] - a.xz[-2], b.xz[1] - b.xz[0]
        k = np.hypot(*(q - p)) * 0.4
        c1, c2 = p + u / np.hypot(*u) * k, q - v / np.hypot(*v) * k
        t = np.linspace(0, 1, 9)[:, None]
        curve = (1 - t) ** 3 * p + 3 * (1 - t) ** 2 * t * c1 + 3 * (1 - t) * t**2 * c2 + t**3 * q
    mid = curve[1:-1] if curve is not None else np.empty((0, 2))
    first = 1 if curve is None else 0
    xz = np.vstack([a.xz, mid, b.xz[first:]])
    out = Way(
        xz,
        np.r_[a.y, np.full(len(mid), sh.DRAPE), b.y[first:]].astype(np.uint16),
        np.r_[a.f, np.zeros(len(mid)), b.f[first:]].astype(np.uint8),
        [],
        a.times | b.times,
    )
    shift = float(out.along[len(a.xz) + len(mid) - first])
    out.stops = [*a.stops, *((i, d + shift) for i, d in b.stops)]
    return out, curve


class Today:
    """Today's tram patterns, searched by the names of their stops."""

    def __init__(self, names: list[str], shapes, patterns, profiles, is_tram) -> None:
        self.names, self.shapes, self.patterns = names, shapes, patterns
        self.trams = [k for k, p in enumerate(patterns) if is_tram(p[0])]
        legs: dict[tuple[int, int], list[int]] = {}
        for pat, arr, dep in profiles:
            st = patterns[pat][1]
            for i in range(len(st) - 1):
                legs.setdefault((int(st[i]), int(st[i + 1])), []).append(int(arr[i + 1] - dep[i]))
        self.times = {k: float(np.median(v)) for k, v in legs.items()}

    def has(self, a: str, b: str) -> bool:
        return bool(self._matches([a, b]))

    def _matches(self, want: list[str]) -> list[tuple[int, int, int]]:
        """(how many names, pattern, first stop) of today's trams that call at want[0], want[1], ... in
        turn; longest first, one of each sequence of platforms with the same next stop."""
        out, seen = [], set()
        for k in self.trams:
            st = self.patterns[k][1]
            nm = [self.names[i] for i in st]
            for i, n in enumerate(nm):
                m = 0
                while n == want[0] and m < len(want) and i + m < len(nm) and nm[i + m] == want[m]:
                    m += 1
                key = tuple(int(x) for x in st[i : i + m + 1])
                if m >= 2 and (m, key) not in seen:
                    seen.add((m, key))
                    out.append((m, k, i))
        return sorted(out, key=lambda c: -c[0])

    def _piece(self, k: int, i: int, m: int, last: bool) -> Way:
        shape, st, dist = self.patterns[k]
        xz, y, f = self.shapes[shape]
        w = Way(xz / 100.0, y, f, [(int(s), d / 100.0) for s, d in zip(st, dist, strict=True)], self.times)
        # up to the next stop where the line is left on the way, so that the next piece's track is met
        j = i + m - 1 if last else min(i + m, len(st) - 1)
        # and from the stop before, where it is joined on the way
        h = max(0, i - 1)
        piece = w.cut(w.stops[h][1], w.stops[j][1])
        piece.stops = piece.stops[i - h : i - h + m]
        return piece

    def ways(self, want: list[str]) -> tuple[Way, list[np.ndarray]]:
        """The run on today's track, in as few pieces as fit together; with the curves between them."""
        why = [
            f"no tram runs from {a} to {b}"
            for a, b in zip(want, want[1:], strict=False)
            if not self.has(a, b)
        ]

        def go(at: int, so_far: Way | None, curves: list) -> tuple[Way, list] | None:
            if at == len(want) - 1:
                return so_far, curves  # type: ignore[return-value]
            for most, k, i in self._matches(want[at:]):
                for m in range(most, 1, -1):
                    piece = self._piece(k, i, m, at + m == len(want))
                    try:
                        way, c = join(so_far, piece) if so_far else (piece, None)
                    except ValueError as e:
                        why.append(f"{want[at]}: {e}")
                        continue
                    # where lines change between two platforms of one stop, it is called at once
                    nm = [self.names[i] for i, _ in way.stops]
                    twice = [q for q in range(1, len(nm)) if nm[q] == nm[q - 1]]
                    way.stops = [s for q, s in enumerate(way.stops) if q not in twice]
                    done = go(at + m - 1, way, curves if c is None else [*curves, c])
                    if done:
                        return done
            return None

        found = go(0, None, [])
        if not found:
            raise ValueError("; ".join(why[:4]))
        return found


def trimmed(run: list[str], today: Today, first: bool, last: bool) -> list[str]:
    """The run without the stops outside the area at the open end of the line."""
    ok = [today.has(a, b) for a, b in zip(run, run[1:], strict=False)]
    lo, hi = 0, len(run)
    if first:
        lo = max((i + 1 for i, v in enumerate(ok) if not v), default=0)
    if last:
        hi = min((i + 1 for i, v in enumerate(ok) if not v), default=len(run))
    return run[lo:hi]


def way_of(runs: list, tracks: dict[str, Way], today: Today) -> tuple[Way, list[np.ndarray]]:
    out, curves = None, []
    for k, r in enumerate(runs):
        if isinstance(r, dict):
            piece = tracks[r["track"]]
        else:
            piece, more = today.ways(trimmed(r, today, k == 0, k == len(runs) - 1))
            curves += more
        if out is None:
            out = piece
            continue
        out, c = join(out, piece)
        if c is not None:
            curves.append(c)
    a, b = out.stops[0][1], out.stops[-1][1]
    return out.cut(a, b), curves


def profile(way: Way) -> tuple[np.ndarray, np.ndarray]:
    """Arrivals and departures (s after the start) at the way's stops."""
    arr, dep = [0], [0]
    for (i, a), (j, b) in zip(way.stops, way.stops[1:], strict=False):
        t = way.times.get((i, j), (b - a) / (OLD_MPS if i in way_old(way) and j in way_old(way) else NEW_MPS))
        arr.append(int(round(dep[-1] + max(t, 10.0))))
        dep.append(arr[-1] + DWELL_S)
    dep[-1] = arr[-1]
    return np.array(arr), np.array(dep)


def way_old(way: Way) -> set[int]:
    return {i for k in way.times for i in k}


def starts(periods: list[dict], shift: float) -> dict[int, int]:
    """Start second -> day bits, from periods {days, from, to (h), every (min)}."""
    out: dict[int, int] = {}
    for p in periods:
        t = p["from"] * 3600 + shift * p["every"] * 60
        while t < p["to"] * 3600:
            out[int(t)] = out.get(int(t), 0) | int(p["days"])
            t += p["every"] * 60
    return out


def _scene(points) -> np.ndarray:
    return np.array([wgs84_to_scene(lon, lat) for lat, lon in points])


def _degrees(xz: np.ndarray) -> list[list[float]]:
    lon, lat = scene_to_wgs84(xz[:, 0], xz[:, 1])
    return np.round(np.column_stack([lat, lon]), 7).tolist()


@dataclass
class Added:
    """What the new lines add to transit.bin: everything numbered on from today's."""

    stop_xz: np.ndarray
    stop_names: list[str]
    routes: list[tuple[str, str]]
    shapes: list = field(default_factory=list)
    patterns: list = field(default_factory=list)
    profiles: list = field(default_factory=list)
    trips: list[tuple[int, int, int, int]] = field(default_factory=list)  # route, profile, start, days
    replaced: list[int] = field(default_factory=list)  # routes of today that stop running
    info: dict = field(default_factory=dict)


def build(names: list[str], routes: list[str], shapes, patterns, profiles, is_tram) -> Added:
    """`names`: stop names; `routes`: short names; shapes, patterns, profiles as sim_transit.encode wants."""
    recs = [r for r in load_curated("constructions") if r.get("services") and not r.get("left_out")]
    add = Added(np.empty((0, 2)), [], [])
    if not recs:
        return add
    if len(recs) > 1:
        raise ValueError("new_trams: one project with services at a time (one pair of day bits)")
    rec, svc = recs[0], recs[0]["services"]
    today = Today(names, shapes, patterns, profiles, is_tram)
    stops = [s for ln in rec["lines"] for s in ln.get("stops") or []]
    xz = _scene([(s["lat"], s["lon"]) for s in stops])
    at = [(len(names) + i, p) for i, p in enumerate(xz)]
    tracks = {}
    for key, use in svc["tracks"].items():
        tracks[key] = track([_scene(rec["lines"][k]["path"]) for k in use], at)
    add.stop_xz, add.stop_names = xz, [s["name"] for s in stops]
    add.replaced = [i for i, r in enumerate(routes) if r in svc["replaces"]]
    all_names = [*names, *add.stop_names]
    curves: dict[str, list] = {}
    for ln in svc["lines"]:
        route = routes.index(ln["line"]) if ln["line"] in routes else len(routes) + len(add.routes)
        if route >= len(routes):
            add.routes.append((ln["line"], rec["name"]["cs"]))
        for w, runs in enumerate(ln["ways"]):
            way, joins = way_of(runs, tracks, today)
            arr, dep = profile(way)
            add.shapes.append((np.rint(way.xz * 100).astype(np.int32), way.y, way.f))
            dist = np.rint([d * 100 for _, d in way.stops]).astype(np.int64)
            add.patterns.append(
                (len(shapes) + len(add.shapes) - 1, np.array([i for i, _ in way.stops]), dist)
            )
            add.profiles.append((len(patterns) + len(add.patterns) - 1, arr, dep))
            prof = len(profiles) + len(add.profiles) - 1
            for t, days in starts(svc["periods"], 0.5 * w).items():
                add.trips.append((route, prof, t, days | ONLY_NEW))
            for c in joins:
                curves.setdefault(f"{c[0][0]:.0f} {c[0][1]:.0f}", _degrees(c[::2]))
            turn = np.abs(np.diff(np.unwrap(np.arctan2(*np.diff(way.xz, axis=0).T[::-1]))))
            add.info[f"{ln['line']} way {w + 1}"] = {
                "stops": " > ".join(all_names[i] for i, _ in way.stops),
                "m": round(float(way.along[-1])),
                "min": round(int(arr[-1]) / 60, 1),
                "sharpest_turn_deg": round(float(np.degrees(turn.max()))),
            }
    add.info["curves"] = list(curves.values())
    add.info["trips"] = len(add.trips)
    return add
