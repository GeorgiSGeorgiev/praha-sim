"""Deck-end aprons (pack/grading.deck_aprons): the ground where a deck lands stands at its height."""

from __future__ import annotations

import numpy as np
import shapely

from prague_pipeline.pack import grading


def _profiles() -> grading.Profiles:
    g = np.array([shapely.LineString([(0, 0), (40, 0)])], dtype=object)
    P = grading.Profiles(
        g,
        np.array([3.0]),
        np.array([0]),
        np.array([2]),
        np.array([40.0]),
        np.array([195.0, 195.0]),
        shapely.STRtree(g),
    )
    grading.add_apron(P, 0.0, 0.0, 198.5, 3.0)  # a deck ends at (0, 0), 3.5 m above the junction
    return P


def test_the_ground_at_a_deck_end_takes_its_height_and_eases_back():
    x = np.array([0.0, 4.0, 4.4, 7.0, 15.0])
    z = np.zeros(5)
    h = np.full(5, 195.0)
    n = grading.deck_aprons(_profiles(), h, x, z, 5.0)
    assert n == 4
    assert np.allclose(h[:3], 198.5)  # within the half width + 1.5 m
    assert 195.0 < h[3] < 198.5  # the blend over one cell
    assert h[4] == 195.0  # beyond it the ground is left alone


def test_no_aprons_change_nothing():
    P = _profiles()
    P.aprons = None
    h = np.full(3, 195.0)
    assert grading.deck_aprons(P, h, np.zeros(3), np.zeros(3), 5.0) == 0 and np.all(h == 195.0)
