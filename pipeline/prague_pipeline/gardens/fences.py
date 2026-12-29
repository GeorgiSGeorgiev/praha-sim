"""Fences, walls and hedges round the properties: where they stand, of what kind, how high.

Where: the technical map (real) first. What it does not have is put on the open borders of detached homes only
(generated). What kind: the map says so for one fence in twenty-five; the others get a style that fits the
house, one style along one property's street front, by its plot number, so that it never changes.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import shapely

from . import plots as pl

# styles, as in web/src/render/gardens/fence-look.ts
MESH, PLANK, BARS, WALL, STONE, HEDGE, PILLAR_PLANK, PILLAR_BARS, PANEL, RAIL, PILLAR_SHEET = range(11)
STYLES = ("mesh", "plank", "bars", "wall", "stone", "hedge", "pillar_plank", "pillar_bars", "panel", "rail",
          "pillar_sheet")  # fmt: skip
GATE, WICKET = 32, 64  # added to the style: a gate for cars, for people
BY_MAP = {1: PLANK, 2: MESH, 3: BARS, 4: WALL, 5: HEDGE}  # DTM DruhPlotu
FRONT = {
    pl.VILLA: ((PILLAR_BARS, 0.34), (PILLAR_PLANK, 0.3), (WALL, 0.14), (BARS, 0.12), (MESH, 0.1)),
    pl.FAMILY: ((PLANK, 0.22), (PILLAR_PLANK, 0.26), (MESH, 0.22), (BARS, 0.14), (PILLAR_BARS, 0.16)),
    pl.TERRACED: ((PILLAR_PLANK, 0.3), (BARS, 0.3), (PLANK, 0.2), (MESH, 0.2)),
    pl.FLATS: ((PILLAR_PLANK, 0.34), (PILLAR_BARS, 0.3), (MESH, 0.22), (BARS, 0.14)),
    pl.VILLAGE: ((STONE, 0.3), (PLANK, 0.4), (WALL, 0.2), (MESH, 0.1)),
    pl.INSTITUTION: ((PILLAR_BARS, 0.45), (BARS, 0.35), (MESH, 0.2)),
    pl.HUT: ((MESH, 0.65), (PLANK, 0.35)),
    pl.BLOCK: ((BARS, 0.5), (MESH, 0.3), (WALL, 0.2)),
}
OTHER_FRONT = ((MESH, 0.6), (PANEL, 0.2), (BARS, 0.2))
BETWEEN = ((MESH, 0.76), (PLANK, 0.14), (WALL, 0.05), (PANEL, 0.05))
HEIGHT = {MESH: 1.5, PLANK: 1.4, BARS: 1.5, WALL: 1.8, STONE: 1.7, HEDGE: 1.6, PILLAR_PLANK: 1.6,
          PILLAR_BARS: 1.7, PANEL: 2.0, RAIL: 1.05, PILLAR_SHEET: 2.4}  # fmt: skip
MIN_RUN_M = 0.6
HOUSE_M = 0.3  # a fence ends this far from a house's wall
SIDE_M = 1.2
STREET_M = 5.0
SAME_M = 0.7  # a wall under a fence is that fence's foot
GEN_CLEAR_M = 1.3  # a border this near to a real fence has one
GEN_KINDS = (pl.VILLA, pl.FAMILY, pl.HUT, pl.FLATS)
GEN_MIN_M = 2.5
FIELD_M2 = 2500.0
GEN_MIN_PLOT_M2 = 120.0


def rnd(ident, salt: int) -> np.ndarray:
    """A number in 0..1 for each identity: the same at every build and start."""
    x = np.atleast_1d(np.asarray(ident, dtype=np.int64)).astype(np.uint64)
    x = x + np.uint64((salt * 0x9E3779B97F4A7C15) & 0xFFFFFFFFFFFFFFFF)
    for mul in (0xBF58476D1CE4E5B9, 0x94D049BB133111EB):
        x = (x ^ (x >> np.uint64(30))) * np.uint64(mul)
    return ((x ^ (x >> np.uint64(31))) >> np.uint64(11)).astype(float) / float(1 << 53)


def pick(table, r: float) -> int:
    for style, share in table:
        if r < share:
            return style
        r -= share
    return table[-1][0]


@dataclass
class Runs:
    """Fence runs; one row each."""

    line: list = field(default_factory=list)
    style: list = field(default_factory=list)
    height: list = field(default_factory=list)
    tone: list = field(default_factory=list)  # 0..15: colour and age
    real: list = field(default_factory=list)
    front: list = field(default_factory=list)  # the property it is the street front of, -1 none

    def add(self, line, style, height, tone, real, front) -> None:
        self.line.append(line)
        self.style.append(int(style))
        self.height.append(round(float(height), 2))
        self.tone.append(int(tone))
        self.real.append(bool(real))
        self.front.append(int(front))


def pieces(lines: np.ndarray, of: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray]:
    """The LineStrings in `lines` that are long enough, and the row each comes from."""
    lines = np.asarray(lines, dtype=object)
    parts, i = shapely.get_parts(shapely.line_merge(lines), return_index=True)
    ok = (shapely.get_type_id(parts) == 1) & (shapely.length(parts) >= MIN_RUN_M)
    return parts[ok], (i if of is None else np.asarray(of)[i])[ok]


def cut_away(lines: np.ndarray, areas: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """`lines` without what lies in `areas`; and the row each piece comes from."""
    lines = np.asarray(lines, dtype=object).copy()
    if len(areas) and len(lines):
        li, ai = shapely.STRtree(areas).query(lines, predicate="intersects")
        order = np.argsort(li, kind="stable")
        li, ai = li[order], ai[order]
        for rows in np.split(np.arange(len(li)), np.flatnonzero(np.diff(li)) + 1):
            if len(rows):
                k = li[rows[0]]
                lines[k] = shapely.difference(lines[k], shapely.union_all(areas[ai[rows]]))
    return pieces(lines)


def sides(lines: np.ndarray, ground: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The property on the left and on the right of each line's middle, -1 none."""
    half = shapely.length(lines) / 2
    mid = shapely.get_coordinates(shapely.line_interpolate_point(lines, half))
    on = shapely.get_coordinates(shapely.line_interpolate_point(lines, half + 0.1))
    d = on - mid
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
    n = np.column_stack([-d[:, 1], d[:, 0]]) * SIDE_M
    tree = shapely.STRtree(ground)
    out = []
    for s in (1, -1):
        i, g = tree.query(shapely.points(mid + s * n), predicate="within")
        who = np.full(len(lines), -1)
        who[i] = g
        out.append(who)
    return out[0], out[1]


def look(prop: int, p: pl.Properties, front: bool) -> tuple[int, float, int]:
    """Style, height and tone of a property's fence."""
    if front and prop in p.fronts:
        return p.fronts[prop]
    ident = int(p.ident[prop])
    kind = int(p.kind[prop])
    r = rnd(np.array([ident] * 3) + np.array([0, 7, 13]), 1 if front else 2)
    style = pick(FRONT.get(kind, OTHER_FRONT) if front else BETWEEN, r[0])
    if not front and shapely.area(p.ground[prop]) > FIELD_M2:
        style = MESH  # round an orchard or a field nobody nails planks
    h = HEIGHT[style] * (0.88 + 0.26 * r[1])
    if kind == pl.HUT:
        h *= 0.78
    if kind == pl.INSTITUTION and front:
        h *= 1.18
    return style, h, int(r[2] * 16)


def dress(
    lines: np.ndarray, sub: np.ndarray, real: bool, p: pl.Properties, streets: np.ndarray, runs: Runs
) -> None:
    """Gives each line its style and adds it to `runs`."""
    if not len(lines):
        return
    left, right = sides(lines, p.ground)
    street = np.zeros(len(lines), bool)
    if len(streets):
        mid = shapely.line_interpolate_point(lines, 0.5, normalized=True)
        street[shapely.STRtree(streets).query(mid, predicate="dwithin", distance=STREET_M)[0]] = True
    for k in range(len(lines)):
        a, b = int(left[k]), int(right[k])
        one = max(a, b) if min(a, b) < 0 else -1
        front = one if one >= 0 and street[k] else -1
        if front >= 0:
            style, h, tone = look(front, p, True)
        elif max(a, b) >= 0:
            who = one if one >= 0 else (a if p.ident[a] < p.ident[b] else b)
            style, h, tone = look(who, p, False)
        else:  # no home on either side: works, railways, sports grounds, parks
            c = np.round(shapely.get_coordinates(lines[k])[0] / 40).astype(np.int64)
            r = rnd(np.array([c[0] * 100_003 + c[1]]), 3)[0]
            style, h, tone = pick(OTHER_FRONT, r), 0.0, int(r * 997) % 16
            h = HEIGHT[style] * (0.95 + 0.25 * r)
        known = BY_MAP.get(int(sub[k])) if front not in p.fronts else None
        if known is not None and not (known == WALL and style in (STONE, WALL)):
            if known == BARS and style == PILLAR_BARS or known == PLANK and style == PILLAR_PLANK:
                known = style  # the map's word fits the richer kind
            if known != style:
                style, h = known, HEIGHT[known] * (0.9 + 0.012 * tone)
        runs.add(lines[k], style, h, tone, real, front)


def missing(p: pl.Properties, have: np.ndarray, keep_out: np.ndarray, street: np.ndarray) -> np.ndarray:
    """Borders of detached homes without any fence in the map: each border once, clear of houses, drives,
    paths, streets and water (`keep_out`). Where the plot line runs in the mapped `street`, the fence stands
    at the street's edge."""
    ok = np.isin(p.kind, GEN_KINDS) & (shapely.area(p.ground) >= GEN_MIN_PLOT_M2)
    ground = p.ground[ok].copy()
    if len(street):
        gi, si = shapely.STRtree(street).query(ground, predicate="intersects")
        for rows in np.split(np.arange(len(gi)), np.flatnonzero(np.diff(gi)) + 1):
            if len(rows):
                k = gi[rows[0]]
                ground[k] = shapely.difference(ground[k], shapely.union_all(street[si[rows]]))
    edge = shapely.boundary(shapely.simplify(ground, 0.1))
    near = shapely.buffer(have, GEN_CLEAR_M, quad_segs=2) if len(have) else np.empty(0, dtype=object)
    parts, _ = cut_away(edge, np.concatenate([near, keep_out]))
    # a border between two homes came from both
    parts = parts[np.argsort(-shapely.length(parts), kind="stable")]
    first = shapely.STRtree(shapely.buffer(parts, 0.25, quad_segs=1))
    a, b = first.query(parts, predicate="intersects")
    a, b = a[b < a], b[b < a]
    order = np.argsort(a, kind="stable")
    a, b = a[order], b[order]
    out = parts.copy()
    for rows in np.split(np.arange(len(a)), np.flatnonzero(np.diff(a)) + 1):
        if len(rows):
            out[a[rows[0]]] = shapely.difference(
                out[a[rows[0]]], shapely.union_all(first.geometries[b[rows]])
            )
    out, _ = pieces(out)
    return out[shapely.length(out) >= GEN_MIN_M]
