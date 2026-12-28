"""Staircases (OSM `highway=steps`) as real steps: where each riser stands, how wide, with which rails.

Before (user 2026-12-28) a staircase was a smooth strip of paving on the slope. Now the ground under it says
where its steps lie: steep stretches become flights, level ones landings. The number of risers is the mapped
one where it fits the height, else that of comfortable steps; width and handrails are mapped or an estimate.
Every tread lies over the ground, both ends meet the paths. Heights are packed as for the ways (the web lifts
all of them by ROAD_LIFT). Input from the layers: staircase_load.py.
Drawn by web/src/render/props/staircases.ts."""

from __future__ import annotations

import json
from dataclasses import dataclass, field

import numpy as np
import shapely

VERSION = 1
SIT_WIDTH_M, SIT_RISERS = 2.1, 8
SAMPLE_M = 0.25
RISER_M, RISER_LOW_M, RISER_HIGH_M = 0.155, 0.10, 0.205
TREAD_M, TREAD_LEAST_M = 0.30, 0.20
LEAST_RISE_M = 0.25  # less than that is no staircase
EVEN_M = 0.25  # the ground is followed this closely: its small bumps are no landings
OTHER_LEVEL_M = 1.2  # ground beside the stair this much higher is the other side of a wall
SHARP = np.radians(25)  # a bend from here on lies on a landing
WIDE_M, WIDE_LEAST_M, WIDE_MOST_M = 2.2, 1.0, 14.0
RAIL_RISE_M = 1.2  # a stair that climbs this much has a handrail (own, where OSM says nothing)
MIDDLE_RAIL_M = 7.0
RAIL_LEFT, RAIL_RIGHT, RAIL_MIDDLE, RAIL_OWN, WIDTH_OWN, RISERS_OWN = 1, 2, 4, 8, 16, 32
STONE, CONCRETE, WOOD, METAL, BRICK = range(5)
MATERIAL = {
    "concrete": CONCRETE, "concrete:plates": CONCRETE, "concrete:lanes": CONCRETE, "asphalt": CONCRETE,
    "paved": CONCRETE, "wood": WOOD, "metal": METAL, "metal_grid": METAL, "steel": METAL, "bricks": BRICK,
}  # fmt: skip
GROUND = {"ground", "dirt", "earth", "grass", "gravel", "fine_gravel", "compacted", "unpaved"}


@dataclass
class Stair:
    """From its foot up. `risers`: how far along the way each stands (m); `rise`: how high each is (m)."""

    id: str
    name: str | None
    xz: np.ndarray
    width: float
    foot: float
    rise: float
    risers: np.ndarray
    flags: int
    material: int
    length: float
    _cum: np.ndarray = field(default=None, repr=False)

    def __post_init__(self):
        self._cum = np.r_[0.0, np.cumsum(np.hypot(*np.diff(self.xz, axis=0).T))]

    def at(self, s) -> np.ndarray:
        s = np.atleast_1d(np.asarray(s, dtype=float))
        return np.column_stack([np.interp(s, self._cum, self.xz[:, k]) for k in (0, 1)])

    @property
    def top(self) -> float:
        return self.foot + len(self.risers) * self.rise

    def tread(self, s) -> np.ndarray:
        """The height of the tread at s."""
        return self.foot + self.rise * np.searchsorted(self.risers, np.asarray(s) + 1e-6)

    def ramp(self) -> tuple[np.ndarray, np.ndarray]:
        """(s, height) of the body under the steps: through the foot of every riser."""
        n = len(self.risers)
        s = np.r_[0.0, self.risers, self.length]
        h = self.foot + self.rise * np.r_[0.0, np.arange(n), n - 1]
        # (a landing is level, not a slope from riser to riser)
        out_s, out_h = [s[0]], [h[0]]
        for a, b, ha, hb in zip(s[:-1], s[1:], h[:-1], h[1:], strict=True):
            if b - a > 2 * TREAD_M and hb > ha:
                out_s.append(b - 2 * TREAD_M)
                out_h.append(ha)
            out_s.append(b)
            out_h.append(hb)
        s, h = np.array(out_s), np.array(out_h)
        keep = np.r_[True, np.diff(s) > 0.02]
        return s[keep], h[keep]

    def walk(self) -> tuple[np.ndarray, np.ndarray]:
        """(s, height) of somebody going up: over the middle of every tread."""
        n = len(self.risers)
        edge = np.r_[0.0, self.risers, self.length]
        s, h = [], []
        for k in range(n + 1):
            a, b = edge[k], edge[k + 1]
            half = min((b - a) / 2, TREAD_M / 2)
            y = self.foot + k * self.rise
            s += [0.0 if k == 0 else a + half, self.length if k == n else b - half]
            h += [y, y]
        s, h = np.array(s), np.array(h)
        keep = np.r_[True, np.diff(s) > 1e-3]
        return s[keep], h[keep]


def _bends(xz: np.ndarray, width: float) -> list[tuple[float, float]]:
    """Stretches round sharp bends no riser may stand in: the treads would cross each other."""
    d = np.diff(xz, axis=0)
    cum = np.r_[0.0, np.cumsum(np.hypot(*d.T))]
    a = np.arctan2(d[:, 1], d[:, 0])
    turn = np.abs((np.diff(a) + np.pi) % (2 * np.pi) - np.pi)
    out = []
    for k in np.flatnonzero(turn > SHARP):
        r = min(width / 2 * np.tan(min(turn[k], 2.4) / 2), 2.0)
        out.append((cum[k + 1] - r, cum[k + 1] + r))
    return out


def _squeeze(s: np.ndarray, holes: list) -> np.ndarray:
    """Along the way without the holes; what lies in a hole counts as its lower end."""
    out = np.asarray(s, dtype=float).copy()
    for a, b in holes:
        out -= np.clip(np.asarray(s) - max(a, 0.0), 0.0, b - max(a, 0.0))
    return out


def _stretch(u: np.ndarray, holes: list) -> np.ndarray:
    out = np.asarray(u, dtype=float).copy()
    for a, b in sorted(holes):
        a = max(a, 0.0)
        out = np.where(out > a + 1e-9, out + (b - a), out)
    return out


def _merged(holes: list, length: float) -> list:
    out: list = []
    for a, b in sorted((max(a, 0.0), min(b, length)) for a, b in holes):
        if out and a <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        elif b > a:
            out.append((a, b))
    return out


def risers(s: np.ndarray, g: np.ndarray, count: int | None, holes: list) -> tuple[np.ndarray, float] | None:
    """Where the risers stand on ground `g` along `s` that goes up, and how high each is; None: too steep."""
    length, rise = float(s[-1]), float(g[-1] - g[0])
    holes = _merged(holes, length)
    room = float(_squeeze(np.array([length]), holes)[0])
    n = count if count and RISER_LOW_M <= rise / count <= RISER_HIGH_M else max(round(rise / RISER_M), 1)
    n = int(max(min(n, room // TREAD_M or 1), np.ceil(rise / RISER_HIGH_M)))
    if room / n < TREAD_LEAST_M:
        return None
    up = np.clip(np.maximum.accumulate(g), g[0], g[-1])
    even = shapely.get_coordinates(shapely.simplify(shapely.LineString(np.column_stack([s, up])), EVEN_M))
    # (level stretches would have no crossing: a hair of a slope)
    h = even[:, 1] + 1e-6 * even[:, 0]
    r = rise / n
    at = np.interp(g[0] + (np.arange(1, n + 1) - 0.5) * r, h, even[:, 0])
    u = _squeeze(at, holes)
    least = min(TREAD_M, 0.98 * room / n)
    k = np.arange(n) * least
    # no riser nearer to the next than a tread: earlier where the ground is steeper than a stair
    u = np.minimum.accumulate((u - k)[::-1])[::-1] + k
    u = np.maximum(u, k)
    return np.maximum.accumulate(np.minimum(_stretch(u, holes), length - 0.01)), r


def build(row: dict, xz: np.ndarray, ends: tuple, ground, side_room) -> Stair | str:
    """The staircase along `xz`, or why there is none. `ends`: heights its ends have to meet (None: the
    ground's); `side_room`: free width between the houses and walls along a line, and whether both sides end
    at one."""
    line = shapely.LineString(xz)
    if line.length < 0.8:
        return "short"
    s = np.linspace(0.0, line.length, max(int(line.length / SAMPLE_M), 2) + 1)
    p = shapely.get_coordinates(shapely.line_interpolate_point(line, s))
    width, own = _width(row, line, side_room)
    d = np.gradient(p, axis=0)
    d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    side = np.column_stack([-d[:, 1], d[:, 0]]) * 0.45 * width
    mid = ground(*p.T)
    if not np.isfinite(mid).all():
        return "outside"
    g = mid.copy()
    for q in (p + side, p - side):
        h = ground(*q.T)
        g = np.where(np.abs(h - mid) < OTHER_LEVEL_M, np.fmax(g, h), g)
    # the ends meet the way that goes on there, at its middle
    a = mid[0] if ends[0] is None else ends[0]
    b = mid[-1] if ends[1] is None else ends[1]
    if abs(b - a) < LEAST_RISE_M:
        return "level"
    if b < a:
        p, g, a, b, xz = p[::-1], g[::-1], b, a, xz[::-1]
    g = np.clip(g, a, b)
    g[0], g[-1] = a, b
    got = risers(s, g, _count(row), _bends(xz, width))
    if got is None:
        return "steep"
    at, r = got
    flags = _rails(row, b - a, width) | (WIDTH_OWN if own else 0)
    flags |= 0 if _count(row) == len(at) else RISERS_OWN
    surface = str(row.get("surface"))
    material = MATERIAL.get(surface, WOOD if surface in GROUND else STONE)
    name = row.get("name") if isinstance(row.get("name"), str) else None
    return Stair(row["id"], name, np.asarray(xz, dtype=float), width, a, r, at, flags, material, line.length)


def buried(q: Stair, ground) -> tuple[float, float]:
    """How deep the staircase lies under the ground at most (m): in its middle, and at its sides."""
    s = np.arange(0.4, max(q.length - 0.4, 0.41), 0.5)
    p = q.at(s)
    d = q.at(s + 0.1) - q.at(s - 0.1)
    d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    n = np.column_stack([-d[:, 1], d[:, 0]]) * 0.4 * q.width
    y = q.tread(s)
    over = [float(np.nanmax(ground(*(p + k * n).T) - y, initial=0.0)) for k in (0, 1, -1)]
    return over[0], max(over[1:])


def _number(v) -> float | None:
    try:
        x = float(str(v).replace(",", ".").split(" ")[0])
    except ValueError:
        return None
    return x if np.isfinite(x) else None


def _count(row: dict) -> int | None:
    n = _number(row.get("step_count"))
    return int(n) if n and n >= 1 else None


def _width(row: dict, line, side_room) -> tuple[float, bool]:
    room, walled = side_room(line)
    w = _number(row.get("width"))
    if w and w >= 0.6:
        return float(np.clip(w, WIDE_LEAST_M, WIDE_MOST_M)), False
    named = "schod" in str(row.get("name")).lower()
    w = room if walled and (named or room < 4.0) else 3.0 if named else WIDE_M
    return float(np.clip(min(w, room), WIDE_LEAST_M, 8.0)), True


def _rails(row: dict, rise: float, width: float) -> int:
    told = {k: str(row.get(f"handrail{k}")) for k in ("", ":left", ":right", ":center")}
    yes = {k for k, v in told.items() if v not in ("None", "nan", "no")}
    if yes:
        out = (RAIL_LEFT if ":left" in yes else 0) | (RAIL_RIGHT if ":right" in yes else 0)
        out |= RAIL_MIDDLE if ":center" in yes else 0
        return out or RAIL_RIGHT | (RAIL_LEFT if width > 2.4 else 0)
    if told[""] == "no" or rise < RAIL_RISE_M:
        return 0
    return (
        RAIL_OWN
        | RAIL_RIGHT
        | (RAIL_LEFT if width > 3 else 0)
        | (RAIL_MIDDLE if width > MIDDLE_RAIL_M else 0)
    )


def sit(q: Stair) -> list[float] | None:
    """Where people come to who sit down on it: its middle, if it is wide and high enough to pass them."""
    if q.width < SIT_WIDTH_M or len(q.risers) < SIT_RISERS:
        return None
    return [round(float(v), 2) for v in q.at(q.length / 2)[0]]


def encode(stairs: list[Stair]) -> bytes:
    """staircases.json (docs/schemas.md)."""
    rows = []
    for q in stairs:
        cm = np.rint(q.risers * 100).astype(int)
        rows.append(
            [
                np.round(q.xz, 2).ravel().tolist(),
                round(q.width, 2),
                round(q.foot, 3),
                round(q.rise, 4),
                np.diff(cm, prepend=0).tolist(),
                q.flags,
                q.material,
                q.name or "",
                sit(q),
            ]
        )
    doc = {
        "version": VERSION,
        "fields": ["xz", "width", "foot", "rise", "risers_cm", "flags", "material", "name", "sit"],
        "stairs": rows,
    }
    return json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
