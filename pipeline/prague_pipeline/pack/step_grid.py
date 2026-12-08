"""Terrain step lines kept off the terrain grid's vertices (user report 2026-12-07).

The renderer cuts each cell a step line crosses and each side of the cut keeps its own corners'
heights (render/worker/terrain-steps.ts). A line passing (almost) through a grid vertex only touches
the cells on its lower side at that corner, so they stay uncut, and the vertex, terraced to the wall
top, made each of them a slope from the road up to the wall top: a spike in the road below the Letná
wall's east end. Each line is moved off every LOD 0 grid vertex it passes within CLEAR_M of: a point
CLEAR_M to the upper (left) side of the vertex is inserted, so the vertex lies plainly on the lower
side, and every cell around it is either cut or wholly on that side. LOD 1 vertices (10 m) are a
subset of LOD 0 (5 m), and the grid is aligned to multiples of the cell in scene metres.
"""

from __future__ import annotations

import numpy as np

CLEAR_M = 0.35


def clear_vertices(
    xz: np.ndarray,
    top: np.ndarray,
    bottom: np.ndarray,
    cell: float,
    clear: float = CLEAR_M,
    detect: float | None = None,
):
    """The polyline (upper side on the left) with a detour around every grid vertex (multiples of
    `cell`) within `clear` of it: two points `clear` to the left of the vertex, `clear` before and
    after it along the line, so the line runs parallel past it and its approach stays `clear` away (a
    single bent point let the bend pass closer, and repeating it zig-zagged the line). Top and bottom
    interpolated. `detect` (default `clear`): vertices this close get a detour; a later pass uses a
    little less, so a detour's own parallel run is not detoured again. Returns (xz, top, bottom, moved)."""
    detect = clear if detect is None else detect
    out_xz, out_t, out_b = [xz[0]], [top[0]], [bottom[0]]
    moved = 0
    last = len(xz) - 2
    for k in range(len(xz) - 1):
        a, b = xz[k], xz[k + 1]
        d = b - a
        ln = float(np.hypot(*d))
        if ln < 1e-9:
            continue
        u = d / ln
        left = np.array([-u[1], u[0]])
        lo = np.floor((np.minimum(a, b) - clear) / cell).astype(int)
        hi = np.ceil((np.maximum(a, b) + clear) / cell).astype(int)
        gx, gz = np.meshgrid(np.arange(lo[0], hi[0] + 1) * cell, np.arange(lo[1], hi[1] + 1) * cell)
        g = np.column_stack([gx.ravel(), gz.ravel()])
        t = (g - a) @ u
        off = (g - a) @ left  # > 0: the vertex lies on the upper side
        near = (np.abs(off) < detect) & (t > -detect) & (t < ln + detect)
        pts = []
        for gi in np.flatnonzero(near):
            base = g[gi] + left * clear
            for dt in (-clear, clear):
                pts.append((float(t[gi] + dt), base + u * dt))
            moved += 1
        pts.sort(key=lambda r: r[0])
        ends_on = False
        for s, p in pts:
            f = float(np.clip(s, 0.0, ln)) / ln
            ht, hb = top[k] + (top[k + 1] - top[k]) * f, bottom[k] + (bottom[k + 1] - bottom[k]) * f
            if s <= 0.0 and k == 0 and len(out_xz) == 1:  # the line starts at the vertex: start there
                out_xz[0], out_t[0], out_b[0] = p, ht, hb
                continue
            out_xz.append(p)
            out_t.append(ht)
            out_b.append(hb)
            ends_on = s >= ln and k == last
        if ends_on:  # it ends at the vertex: the detour's far point is the end
            continue
        out_xz.append(b)
        out_t.append(top[k + 1])
        out_b.append(bottom[k + 1])
    return np.array(out_xz), np.array(out_t), np.array(out_b), moved


def clear_all(xz: np.ndarray, top: np.ndarray, bottom: np.ndarray, cell: float, passes: int = 3):
    """clear_vertices until no vertex is near: the stretch between two detours runs a little off the
    original line and may pass a third vertex (152 in the pilot after one pass). A line at a steady
    slope across the grid can pick up one more vertex per pass, but more than 3 passes drew more wall
    gaps in the pilot (637 m against 504 m at 12 passes, 2026-12-07): the few left are counted by
    test_data_walls.test_drawn_steps_keep_off_grid_vertices."""
    # first along grid rows and columns, then around vertices: moved after the detours, a line along
    # a row was pulled back within 0.25 m of vertices (78 in the pilot against 31)
    xz, moved = off_grid_lines(xz, cell)
    for i in range(passes):
        xz, top, bottom, m = clear_vertices(xz, top, bottom, cell, detect=CLEAR_M * (1.0 if i == 0 else 0.9))
        moved += m
        if not m:
            break
    return xz, top, bottom, moved


PARALLEL_MIN = 0.6  # a line runs along a grid line when its direction's share across it is under this


def off_grid_lines(xz: np.ndarray, cell: float, clear: float = CLEAR_M) -> tuple[np.ndarray, int]:
    """Points within `clear` of a grid row or column the line runs along, moved to `clear` on its
    upper (left) side of it. The detours put the line above each vertex but the points between them
    stayed a few centimetres below the row, so the line wove across it; a cell it entered and left
    through one edge stays uncut, and it sloped from the tracks to the road above: a green V in the
    Letná wall at 238, -872 (user 2026-12-08)."""
    xz = xz.copy()
    n = len(xz)
    if n < 2:
        return xz, 0
    moved = 0
    for k in range(n):
        d = xz[min(k + 1, n - 1)] - xz[max(k - 1, 0)]
        ln = float(np.hypot(*d))
        if ln < 1e-9:
            continue
        ux, uz = d / ln
        left = (-uz, ux)
        for axis in (0, 1):
            g = round(xz[k, axis] / cell) * cell
            off = xz[k, axis] - g
            # along the grid line: little of the direction across it; the upper side's sign across it
            if abs(off) >= clear or abs((ux, uz)[axis]) >= PARALLEL_MIN or abs(left[axis]) < 1e-6:
                continue
            want = g + np.sign(left[axis]) * clear
            if xz[k, axis] != want:
                xz[k, axis] = want
                moved += 1
    return xz, moved
