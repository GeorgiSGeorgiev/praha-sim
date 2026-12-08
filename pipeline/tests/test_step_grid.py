"""Step lines kept off terrain grid vertices (pack/step_grid.py)."""

from __future__ import annotations

import numpy as np

from prague_pipeline.pack.step_grid import CLEAR_M, clear_all, clear_vertices


def _dist_to_grid(xz: np.ndarray, cell: float) -> float:
    from shapely import LineString, Point

    g = LineString(xz)
    xs = np.arange(np.floor(xz[:, 0].min() / cell) - 1, np.ceil(xz[:, 0].max() / cell) + 2) * cell
    zs = np.arange(np.floor(xz[:, 1].min() / cell) - 1, np.ceil(xz[:, 1].max() / cell) + 2) * cell
    return min(g.distance(Point(x, z)) for x in xs for z in zs)


def test_a_line_through_a_vertex_passes_it_on_the_upper_side():
    xz = np.array([[1.0, 4.0], [9.0, 6.0]])  # passes (5, 5) exactly
    top, bot = np.array([10.0, 12.0]), np.array([0.0, 0.0])
    nxz, nt, nb, moved = clear_vertices(xz, top, bot, 5.0)
    assert moved == 1 and len(nxz) == 4
    assert _dist_to_grid(nxz, 5.0) >= 0.99 * CLEAR_M  # the detour runs parallel past it
    u = (xz[1] - xz[0]) / np.hypot(*(xz[1] - xz[0]))
    mid = (nxz[1] + nxz[2]) / 2
    assert (np.array([5.0, 5.0]) - mid) @ np.array([-u[1], u[0]]) < 0  # the vertex on the lower side
    assert abs((nt[1] + nt[2]) / 2 - 11.0) < 1e-6 and nb[1] == 0.0


def test_a_line_starting_on_a_vertex_starts_beside_it():
    xz = np.array([[5.0, 5.0], [13.0, 7.0]])
    nxz, _, _, moved = clear_vertices(xz, np.zeros(2), np.zeros(2), 5.0)
    assert moved == 1 and _dist_to_grid(nxz, 5.0) >= 0.99 * CLEAR_M


def test_a_line_clear_of_the_grid_is_unchanged():
    xz = np.array([[1.0, 2.0], [9.0, 2.5]])
    nxz, _, _, moved = clear_vertices(xz, np.zeros(2), np.zeros(2), 5.0)
    assert moved == 0 and np.array_equal(nxz, xz)


def test_the_stretch_between_two_detours_is_cleared_too():
    # passes (-960, -975) and (-915, -925) exactly: one pass bent the stretch between onto (-920, -930)
    xz = np.array([[-965.25, -980.25], [-910.25, -919.25]])
    from shapely import LineString, Point

    nxz, _, _, _ = clear_all(xz, np.zeros(2), np.zeros(2), 5.0)
    g = LineString(nxz)
    for v in [(-960, -975), (-915, -925), (-920, -930), (-925, -935)]:
        assert g.distance(Point(v)) >= 0.99 * CLEAR_M, v


def test_a_line_along_a_grid_row_stays_on_its_upper_side():
    """The Letná wall ran a few centimetres under a grid row and wove across it between detours: no
    point of a line along a row lies within CLEAR_M of it, and all of them on its upper side."""
    xz = np.array([[0.7, 10.1], [6.3, 9.95], [12.4, 10.08], [18.9, 9.9], [24.6, 10.02]])  # along z = 10
    out, _, _, _ = clear_all(xz, np.full(5, 9.0), np.full(5, 1.0), 5.0)
    # walking +x, the left (upper) side is +z
    near_row = np.abs(out[:, 1] - 10.0) < 1.0
    assert (out[near_row, 1] >= 10.0 + CLEAR_M - 1e-9).all()
