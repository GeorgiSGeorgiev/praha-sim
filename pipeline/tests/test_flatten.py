"""Humps and dips out of street and track profiles (pack/flatten.py)."""

from __future__ import annotations

import numpy as np

from prague_pipeline.pack import flatten


def test_a_hump_becomes_the_line_from_its_start_height_to_its_end_height():
    s = np.arange(0, 200, 4.0)
    grade = 190.0 + 0.01 * s
    h = grade + 0.9 * np.exp(-(((s - 100) / 15) ** 2))  # a 0.9 m hump on a 1 % grade
    assert flatten.flatten(h, 4.0) == 1
    assert np.allclose(h, grade, atol=1e-6)


def test_a_dip_is_filled_an_even_climb_stays_and_an_underpass_keeps_most_of_its_depth():
    s = np.arange(0, 120, 4.0)
    dip = 195.0 - 0.8 * np.exp(-(((s - 60) / 10) ** 2))
    flatten.flatten(dip, 4.0)
    assert np.allclose(dip, 195.0, atol=1e-6)
    climb = 190.0 + 0.06 * s
    before = climb.copy()
    assert flatten.flatten(climb, 4.0) == 0 and np.allclose(climb, before)
    under = 195.0 - 4.0 * np.exp(-(((s - 60) / 12) ** 2))  # a 4 m deep underpass: real, kept
    before = under.copy()
    assert flatten.flatten(under, 4.0) == 0 and np.allclose(under, before)


def test_the_string_never_leaves_the_band():
    rng = np.random.default_rng(1)
    h = 200.0 + np.cumsum(rng.normal(0, 0.4, 150))
    y = h.copy()
    flatten.flatten(y, 4.0)
    assert np.abs(y - h).max() <= flatten.TOL_M + 1e-9 and y[0] == h[0] and y[-1] == h[-1]
