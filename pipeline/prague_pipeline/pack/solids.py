"""solids.json: what nobody walks through: garden and city walls, retaining walls between two levels, the
parapets of bridges and the water's edge, as lines with half a thickness. The simulation keeps people off
them (web: sim/peds/solids.ts). Where a walkway truly crosses a wall it is opened, and the middle of
every walkway is free, so no way is shut by a mapping fault.
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from . import lines as ln
from .binfmt import decode_container
from .cycling import polylines
from .steps import WALL_HALF_M as STEP_HALF_M
from .terrain_tiles import sample_dem

VERSION = 1
PARAPET_HALF_M, RAILING_HALF_M = 0.2, 0.08  # web: render/worker/ribbon-details.ts
MOUTH_HALF_M, TOP_HALF_M = 0.14, 0.13  # told apart by the checks (web: tests/e2e/tools/bodies.ts)
SIMPLE_M = 0.12
LAND_M = 1.4  # a parapet this near the ground stands in the way of people on the ground too
OPEN_M = 0.7  # an opening is the walkway's half width, at least this, and a shoulder
SHOULDER_M = 0.4
BESIDE_M, NEAR_M = 1.0, 12.0  # a small thing this far beside a walkway is in nobody's way
LEAST_M = 0.39
CLEAR_M = 0.35  # half a person: the middle of a walkway is free by this much
WATER, WATER_HALF_M, WATER_SIMPLE_M = 2, 1.0, 0.2  # nobody walks nearer to the water's edge
BRIDGE, TUNNEL, RIGHT, LEFT = 1, 2, 8, 16  # flags of a walkway (pack/sim_peds.py)


def walk_lines(peds: bytes) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The lines people walk on: (geometry, half width, flags); a road's sidewalks lie beside its line."""
    _, sec = decode_container(peds)
    side, width, flags = (np.asarray(sec[2][k]) for k in (3, 4, 5))
    side, half, flags = side / 10.0, width / 20.0, flags.astype(int)
    line = polylines(peds)
    on = side == 0
    geoms, h, f = [line[on]], [half[on]], [flags[on]]
    # scene z points south: the map's right of a line is shapely's left (positive) offset
    for sign, other in ((1, LEFT), (-1, RIGHT)):
        k = ~on & ((flags & other) == 0)
        geoms.append(shapely.offset_curve(line[k], sign * side[k]))
        h.append(half[k])
        f.append(flags[k])
    g, h, f = np.concatenate(geoms), np.concatenate(h), np.concatenate(f)
    ok = ~shapely.is_empty(g)
    return g[ok], h[ok], f[ok]


def _inside(xz: np.ndarray, by: float) -> np.ndarray:
    """A deck's outer edge (deck on the left of travel) moved `by` metres in, to the middle of its parapet."""
    d = np.gradient(xz, axis=0)
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
    return xz + np.column_stack([-d[:, 1], d[:, 0]]) * by


def _step(s) -> list[tuple]:
    """A retaining wall; a tunnel mouth's own, which has an opening; the parts under a road (no parapet)."""
    if s.source.startswith("portal"):
        return [(np.asarray(s.xz), MOUTH_HALF_M, np.asarray(s.top), True, False)]
    if not s.under:
        return [(np.asarray(s.xz), STEP_HALF_M, np.asarray(s.top), True, False)]
    line = shapely.LineString(s.xz)
    along = np.r_[0.0, np.cumsum(np.hypot(*np.diff(s.xz, axis=0).T))]
    under = shapely.union_all([g.buffer(0.02) for g in s.under])
    out = []
    for g, r in (
        (shapely.difference(line, under), STEP_HALF_M),
        (shapely.intersection(line, under), TOP_HALF_M),
    ):
        for p in shapely.get_parts(g):
            if p.geom_type == "LineString" and p.length > 0.05:
                xz = shapely.get_coordinates(p)
                y = np.interp(shapely.line_locate_point(line, shapely.points(xz)), along, s.top)
                out.append((xz, r, y, True, False))
    return out


def collect(lines: pd.DataFrame, steps: list, runs: list, dem: Grid) -> list[tuple]:
    """Rows (xz, half thickness, height, on the ground, is a parapet)."""
    rows = []
    for r in lines[lines["kind"] == ln.KIND_WALL].itertuples():
        xz = shapely.get_coordinates(r.geometry)
        rows.append((xz, max(float(r.width_m), 0.1) / 2, sample_dem(dem, *xz.T), True, False))
    for s in steps:
        rows += _step(s)
    for cls, xz, h in runs:
        half = RAILING_HALF_M if cls else PARAPET_HALF_M
        at = _inside(np.asarray(xz, dtype=float), half)
        low = np.abs(sample_dem(dem, *at.T) - h) < LAND_M
        # cut where it leaves the ground, so each piece is one or the other
        cut = np.flatnonzero(np.diff(low.astype(int))) + 1
        for a, b in zip([0, *cut], [*cut, len(at) - 1], strict=True):
            if b > a:
                rows.append((at[a : b + 1], half, h[a : b + 1], bool(low[a]), True))
    return rows


def shores(water, dem: Grid, area, over=()) -> list[list[int]]:
    """The edges of rivers and ponds, with the land on the left of travel; open only under the bridges
    people walk over (`over`: the room they take)."""
    out = []
    bridges = shapely.union_all(over) if len(over) else None
    whole = shapely.union_all(shapely.make_valid(water)) if len(water) else shapely.Polygon()
    for poly in shapely.get_parts(shapely.simplify(whole, WATER_SIMPLE_M)):
        if poly.geom_type != "Polygon" or not poly.intersects(area):
            continue
        # turned so that the water lies on the right: left is (-dz, dx), as in the parapets
        poly = shapely.geometry.polygon.orient(poly, -1.0)
        for ring in [poly.exterior, *poly.interiors]:
            line = shapely.LineString(ring.coords)
            rest = shapely.difference(line, bridges) if bridges is not None else line
            for part in shapely.get_parts(rest):
                if part.length < LEAST_M:
                    continue
                xz = shapely.get_coordinates(part)
                q = np.rint(np.column_stack([xz, sample_dem(dem, *xz.T)]) * 10).astype(int)
                out.append(
                    [round(WATER_HALF_M * 100), WATER, *q[0].tolist(), *np.diff(q, axis=0).ravel().tolist()]
                )
    return out


def trunks(trees: np.ndarray) -> np.ndarray:
    """(n, 2, 2): a short line through each trunk."""
    at = np.repeat(np.asarray(trees, dtype=float)[:, None, :2], 2, axis=1)
    at[:, 0, 0] -= LEAST_M / 2 + 0.01
    at[:, 1, 0] += LEAST_M / 2 + 0.01
    return at


def _beside(things, ways: np.ndarray, half: np.ndarray, tree: shapely.STRtree) -> list:
    """The things somebody on a walkway could walk into: the others are far from every way."""
    if not len(things):
        return []
    lines = np.array([shapely.LineString(q) for q, *_ in things], dtype=object)
    i, j = tree.query(lines, predicate="dwithin", distance=NEAR_M)
    near = shapely.distance(lines[i], ways[j]) <= half[j] + BESIDE_M
    return [things[k] for k in np.unique(i[near])]


def build(
    lines: pd.DataFrame, steps: list, runs: list, dem: Grid, peds: bytes, area, water=(), things=()
) -> tuple[bytes, dict]:
    """`things`: more lines on the ground, (xz, half thickness, True): posts, shelters, stairs, trees; with a
    height as fourth, on a bridge's deck, part of its parapet (statues.py)."""
    ways, half, flags = walk_lines(peds)
    tree = shapely.STRtree(ways)
    out, opened, count = [], 0, {"walls": 0, "parapets": 0}
    more = [
        (np.asarray(q), r, sample_dem(dem, *np.asarray(q).T) if not y else np.full(len(q), y[0]), g, bool(y))
        for q, r, g, *y in _beside([(*t[:3],) if t[-1] is None else t for t in things], ways, half, tree)
    ]
    for xz, r, y, ground, parapet in collect(lines, steps, runs, dem) + more:
        line = shapely.LineString(xz)
        if line.length < LEAST_M or not line.intersects(area):
            continue
        holes = []
        for k in tree.query(line, predicate="intersects"):
            f = int(flags[k])
            # who walks on this deck stays on it; who walks under it, or in a tunnel, never meets it
            if f & TUNNEL or (parapet and (f & BRIDGE or not ground)):
                continue
            for p in shapely.get_parts(shapely.intersection(line, ways[k])):
                holes.append(shapely.centroid(p).buffer(max(float(half[k]), OPEN_M) + SHOULDER_M + r))
        opened += len(holes)
        # a walkway mapped in the wall itself: its middle is always free
        free = r + CLEAR_M
        for k in tree.query(line, predicate="dwithin", distance=free):
            f = int(flags[k])
            if f & TUNNEL:
                continue
            room = ways[k].buffer(free)
            if not (parapet and (f & BRIDGE or not ground)) or shapely.intersection(line, room).length > 2:
                holes.append(room)
        rest = shapely.difference(line, shapely.union_all(holes)) if holes else line
        for part in shapely.get_parts(rest):
            if part.geom_type != "LineString" or part.length < LEAST_M:
                continue
            c = shapely.get_coordinates(shapely.simplify(part, SIMPLE_M))
            s = shapely.line_locate_point(line, shapely.points(c))
            along = np.r_[0, np.cumsum(np.hypot(*np.diff(xz, axis=0).T))]
            q = np.rint(np.column_stack([c, np.interp(s, along, y)]) * 10).astype(int)
            count["parapets" if parapet else "walls"] += 1
            out.append([round(r * 100), int(ground), *q[0].tolist(), *np.diff(q, axis=0).ravel().tolist()])
    deck = (flags & BRIDGE) > 0
    shore = shores(water, dem, area, shapely.buffer(ways[deck], half[deck] + WATER_HALF_M + SHOULDER_M))
    count["shores"] = len(shore)
    out += shore
    doc = {"version": VERSION, "lines": out}
    count |= {"openings": opened, "segments": sum((len(o) - 5) // 3 for o in out)}
    return json.dumps(doc, separators=(",", ":")).encode(), count


def segments(doc: dict) -> np.ndarray:
    """Rows [x0, z0, x1, z1, half thickness, height, on the ground] in metres (checks, fairs)."""
    rows = []
    for r, ground, *v in doc["lines"]:
        p = np.cumsum(np.array(v).reshape(-1, 3), axis=0) / 10
        for a, b in zip(p[:-1], p[1:], strict=True):
            rows.append([a[0], a[1], b[0], b[1], r / 100, (a[2] + b[2]) / 2, ground])
    return np.array(rows, dtype=float).reshape(-1, 7)
