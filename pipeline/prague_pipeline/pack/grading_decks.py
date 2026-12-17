"""Ground lines meeting bridge decks: aprons and slab-deck ramps (pack/grading.py)."""

from __future__ import annotations

import heapq

import numpy as np
import pandas as pd
import shapely

from ..terrain import Grid
from .grading_base import STEP_M, Profiles

DECK_JOIN_M = 3.0  # a ground line ending this close to a slab deck's end meets it
DECK_BLEND_MIN_M = 50.0  # the profile eases to the deck height over at least this distance ...
DECK_GRADE_MAX = 0.025  # ... and over as far as the height gap needs at this grade (rail yard approach)
DECK_BLEND_MAX_M = 150.0


def _end_key(p) -> tuple[float, float]:
    return (round(p.x, 1), round(p.y, 1))


CONTINUE_COS = 0.7  # a ground line continues a deck when it heads along it at its end


def continues_deck(P: Profiles, i: int, at_end: bool, lines: pd.DataFrame, row: int) -> bool:
    """Ground line `i` (its start or end) carries on deck `row`: same kind and class, heading along it.
    A tram passing under the main station throat had a node within DECK_JOIN_M of a slab end and was
    ramped 9 m up to the railway deck (2026-12-03)."""
    if P.row is not None:
        src = int(P.row[i])
        for col in ("kind", "cls"):
            if col in lines and lines[col].iat[src] != lines[col].iat[row]:
                return False
    g = P.geoms[i]
    L = float(g.length)
    a = g.interpolate(L if at_end else 0.0)
    b = g.interpolate(max(L - 4.0, 0.0) if at_end else min(4.0, L))
    d = lines["geometry"].iat[row]
    q = d.project(a)
    u = d.interpolate(max(q - 2.0, 0.0))
    v = d.interpolate(min(q + 2.0, d.length))
    ax, az = a.x - b.x, a.y - b.y
    dx, dz = v.x - u.x, v.y - u.y
    n = float(np.hypot(ax, az) * np.hypot(dx, dz))
    return n == 0.0 or abs(ax * dx + az * dz) / n >= CONTINUE_COS


APRON_EXTRA_M = 1.5  # the ground stands at the deck end's height this far past the line's half width ...
APRON_BLEND_CELLS = 1.0  # ... and eases back over this many cells
APRON_WALL_M = 12.0  # ... but not on the lower side of a wall this close, above its foot ...
APRON_FOOT_M = 1.0  # ... by more than this (a deck end hanging past a quay wall over the lower quay)


def add_apron(P: Profiles, x: float, z: float, h: float, half: float) -> None:
    if P.aprons is None:
        P.aprons = []
    P.aprons.append([x, z, h, half])


def deck_aprons(
    P: Profiles | None, h: np.ndarray, x: np.ndarray, z: np.ndarray, cell: float, terrace=None
) -> int:
    """The ground at a deck end that a ground street or track continues stands at the deck's height
    (in place; after grading and the terraces). Each vertex follows its nearest graded line, and at a
    crowded bridgehead that was often another line or a wall's terrace: the Čechův most deck ended 3 m
    above the junction it lands on and the trams jumped (user 2026-12-07)."""
    if P is None or not P.aprons or not len(h):
        return 0
    a = np.asarray(P.aprons, dtype=float)
    r0 = a[:, 3] + APRON_EXTRA_M
    r1 = r0 + APRON_BLEND_CELLS * cell
    tree = shapely.STRtree(shapely.buffer(shapely.points(a[:, 0], a[:, 1]), r1))
    vi, ai = tree.query(shapely.points(x, z), predicate="intersects")
    if not len(vi):
        return 0
    d = np.hypot(x[vi] - a[ai, 0], z[vi] - a[ai, 1])
    order = np.lexsort((d - r0[ai], vi))  # each vertex takes its nearest apron
    first = np.r_[True, vi[order][1:] != vi[order][:-1]]
    v, k, d = vi[order][first], ai[order][first], d[order][first]
    t = ((d - r0[k]) / (r1[k] - r0[k])).clip(0, 1)
    w = 1 - t * t * (3 - 2 * t)
    ok = np.isfinite(h[v]) & (w > 0)
    v, k, w = v[ok], k[ok], w[ok]
    # never across a retaining wall (`terrace`: pack/steps.Terrace): the Palackého most apron raised a
    # mound to the deck on the Náplavka side of the quay wall under the bridge (user 2026-12-08)
    if terrace is not None and getattr(terrace, "tree", None) is not None and len(v):
        # a deck end hanging past a quay wall over the lower quay lands on the wall's top: the Palackého
        # most deck ends 4 m out over Náplavka, and its apron raised the quay into a 9 m mound
        hang, onto = _wall_side(terrace, a[:, 0], a[:, 1], a[:, 2])
        if hang.any():
            a = a.copy()
            a[hang, :2] = onto[hang]
        reach = shapely.linestrings(np.stack([np.column_stack([x[v], z[v]]), a[k, :2]], axis=1))
        ri, _ = terrace.tree.query(reach, predicate="crosses")
        keep = np.ones(len(v), dtype=bool)
        keep[ri] = False
        v, k, w = v[keep], k[keep], w[keep]
        # nor on the lower side of a wall near it, above the wall's foot (user 2026-12-08)
        low, _ = _wall_side(terrace, x[v], z[v], a[k, 2])
        v, k, w = v[~low], k[~low], w[~low]
    h[v] = h[v] * (1 - w) + a[k, 2] * w
    return len(v)


def _wall_side(terrace, x: np.ndarray, z: np.ndarray, level: np.ndarray):
    """Per point: on the lower side of its nearest wall within APRON_WALL_M (beside it, not past its
    ends) with `level` more than APRON_FOOT_M over the wall's foot; and for those, the point 0.5 m onto
    the wall's upper side (nan elsewhere)."""
    out = np.zeros(len(x), dtype=bool)
    onto = np.full((len(x), 2), np.nan)
    if not len(x):
        return out, onto
    q = shapely.points(x, z)
    qi, si = terrace.tree.query(q, predicate="dwithin", distance=APRON_WALL_M)
    if not len(qi):
        return out, onto
    d = shapely.distance(q[qi], terrace.geoms[si])
    o = np.lexsort((d, qi))
    first = np.r_[True, qi[o][1:] != qi[o][:-1]]
    qi, si = qi[o][first], si[o][first]
    g = terrace.geoms[si]
    length = shapely.length(g)
    along = shapely.line_locate_point(g, q[qi])
    inner = (along > 0.05) & (along < length - 0.05)
    p0 = shapely.line_interpolate_point(g, np.maximum(along - 0.5, 0.0))
    p1 = shapely.line_interpolate_point(g, np.minimum(along + 0.5, length))
    p = shapely.line_interpolate_point(g, along)
    ux, uz = shapely.get_x(p1) - shapely.get_x(p0), shapely.get_y(p1) - shapely.get_y(p0)
    n = np.maximum(np.hypot(ux, uz), 1e-9)
    ux, uz = ux / n, uz / n
    rx, rz = x[qi] - shapely.get_x(p), z[qi] - shapely.get_y(p)
    lower = ux * rz - uz * rx < 0  # steps.Step: the upper side is on the left
    foot = np.array(
        [np.interp(t, terrace.cum[s], terrace.steps[s].bottom) for t, s in zip(along, si, strict=True)]
    )
    hit = inner & lower & (level[qi] > foot + APRON_FOOT_M)
    out[qi] = hit
    onto[qi[hit]] = np.column_stack([shapely.get_x(p) - uz * 0.5, shapely.get_y(p) + ux * 0.5])[hit]
    return out, onto


def meet_slab_decks(P: Profiles, lines: pd.DataFrame, bh, dem: Grid) -> int:
    """Ground tracks and roads that run onto a slab bridge (a short multi-track deck that is one
    plane, lines.BridgeHeights.planes) take the deck's height at their end and ease into it, so the
    bridge and the yard meet without steps (in place; returns how many line ends were moved).

    The ease runs along the connected ground network of the same kind (rail or road), not only along
    the line that touches the deck: a yard throat is many short lines, and easing each in isolation left
    a step at every joint further out. The offset at a point is the average of the offsets of the decks
    whose ramp reaches it, each fading linearly with the distance along the network (a blend towards the deck
    height: a point already near it barely moves)."""
    if P is None or not len(P) or not getattr(bh, "planes", None):
        return 0
    rows = np.flatnonzero(np.isin(bh.group, list(bh.planes)))
    if not len(rows):
        return 0
    geoms = lines["geometry"].to_numpy()
    ends = np.concatenate([shapely.get_point(geoms[rows], 0), shapely.get_point(geoms[rows], -1)])
    end_rows = np.concatenate([rows, rows])
    tree = shapely.STRtree(ends)
    rail = P.rail if P.rail is not None else np.zeros(len(P), dtype=bool)
    keys = [(_end_key(shapely.get_point(g, 0)), _end_key(shapely.get_point(g, -1))) for g in P.geoms]
    at_node: dict[tuple[tuple[float, float], bool], list[int]] = {}
    for i, (ka, kb) in enumerate(keys):
        at_node.setdefault((ka, bool(rail[i])), []).append(i)
        at_node.setdefault((kb, bool(rail[i])), []).append(i)
    # sources: (line, end index 0/1, offset at the deck end)
    sources = []
    for i, g in enumerate(P.geoms):
        for at_end in (False, True):
            p = shapely.get_point(g, -1 if at_end else 0)
            hit = tree.query_nearest(p, max_distance=DECK_JOIN_M)
            if not len(hit):
                continue
            row = int(end_rows[int(hit[0])])
            if not continues_deck(P, i, at_end, lines, row):
                continue
            target = float(bh.heights(row, np.array([[p.x, p.y]]), dem)[0])
            seg = P.h[P.start[i] : P.start[i] + P.count[i]]
            v0 = seg[-1] if at_end else seg[0]
            if np.isfinite(target) and np.isfinite(v0):
                sources.append((i, int(at_end), target, target - v0))
                add_apron(P, p.x, p.y, target, float(P.half[i]))
    # ramps[line] = (entry end, distance from the deck to that end, deck height, ramp length)
    ramps: dict[int, list[tuple[int, float, float, float]]] = {}
    for i0, e0, target, delta in sources:
        ramp = float(np.clip(abs(delta) / DECK_GRADE_MAX, DECK_BLEND_MIN_M, DECK_BLEND_MAX_M))
        done: set[tuple[int, int]] = set()  # (line, entry end) reached, nearest first
        heap = [(0.0, i0, e0)]
        while heap:
            d, i, e = heapq.heappop(heap)
            if d >= ramp or (i, e) in done:
                continue
            done.add((i, e))
            ramps.setdefault(i, []).append((e, d, target, ramp))
            far = d + float(P.length[i])
            other = keys[i][0 if e else 1]  # the node at the line's far end
            if far < ramp:
                for j in at_node.get((other, bool(rail[i])), []):
                    if j != i:
                        heapq.heappush(heap, (far, j, 0 if keys[j][0] == other else 1))
    # each point blends towards the deck height, not by the gap at the deck end: a track end in a street
    # cutting (203 m) under a slab at 212 m added +9 m along a ramp whose track was already at 210 m, and
    # the throat tracks stood up to 4 m apart side by side (user 2026-12-03)
    for i, rs in ramps.items():
        n, length = int(P.count[i]), float(P.length[i])
        s = np.minimum(np.arange(n) * STEP_M, length)
        seg = P.h[P.start[i] : P.start[i] + n]
        num, den = np.zeros(n), np.zeros(n)
        for e, d, target, ramp in rs:
            w = np.clip(1.0 - (d + (length - s if e else s)) / ramp, 0.0, 1.0)
            num += w * (target - seg)
            den += w
        seg += np.where(den > 0, num / np.maximum(den, 1.0), 0.0)
    return len(sources)
