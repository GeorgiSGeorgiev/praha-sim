"""Decks that meet lie in one surface and the ground stays under them (pack/deck_level.py)."""

from types import SimpleNamespace

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.pack.deck_level import Under, even_decks


class _Heights:
    def __init__(self, base):
        self.base, self.even, self.hung = base, {}, {}
        self.group = np.zeros(len(base), dtype=int)

    def heights(self, row, c, dem):
        return self.base[row](c)


def _lines(geoms, kinds, cls, width):
    return pd.DataFrame(
        {"geometry": geoms, "kind": kinds, "cls": cls, "width_m": width, "bridge": [True] * len(geoms)}
    )


def _after(bh, k, x):
    d = np.interp(x, bh.even[k][1], bh.even[k][2]) if k in bh.even else 0.0
    return bh.base[k](np.column_stack([x, np.zeros(len(x))])) + d


def test_a_track_lies_on_the_road_deck_that_covered_it():
    road = shapely.LineString([(0, 0), (60, 0)])
    track = shapely.LineString([(5, 1), (55, 1)])
    lines = _lines([road, track], [0, 1], [3, 2], [8.0, 2.4])
    bh = _Heights([lambda c: 200 + 0.2 * np.sin(c[:, 0] / 4), lambda c: np.full(len(c), 199.9)])
    n = even_decks(lines, bh, SimpleNamespace())
    assert n["decks_evened"] >= 1
    x = np.linspace(10, 50, 41)
    road_h, track_h = _after(bh, 0, x), _after(bh, 1, x - 5)
    assert (track_h >= road_h - 0.03).all()
    assert np.abs(track_h - road_h).max() < 0.3


def test_ground_stays_under_a_deck_but_a_bank_stays():
    lines = _lines([shapely.LineString([(0, 0), (60, 0)])], [0], [3], [8.0])
    bh = _Heights([lambda c: np.full(len(c), 200.0)])
    u = Under(lines, bh, SimpleNamespace())
    h = np.array([200.7, 204.0, 200.7, 198.0])
    low = u.cap(h, np.array([30.0, 30, 30, 30]), np.array([1.0, 1, 20, 1]), 2.0)
    assert low == 1
    assert h[0] <= 200.0 and h[1] == 204.0 and h[2] == 200.7 and h[3] == 198.0
