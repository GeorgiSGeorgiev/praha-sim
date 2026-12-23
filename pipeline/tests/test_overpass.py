"""Decks over cuttings and bridgeheads over a lower road (pack/overpass.py), on synthetic DEMs."""

from __future__ import annotations

from types import SimpleNamespace

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import LineString

from prague_pipeline.pack import deck_ends, overpass
from prague_pipeline.pack.frame import krovak_to_scene, scene_to_krovak
from prague_pipeline.terrain import Grid

CELL = 2.0


def _dem(height) -> Grid:
    """A 2 m DEM around the scene origin with height(x, z) (scene metres)."""
    e0, n0 = scene_to_krovak(np.array([0.0]), np.array([0.0]))
    w, no = float(np.floor(e0[0]) - 300), float(np.ceil(n0[0]) + 300)
    size = 300
    cols, rows = np.meshgrid(np.arange(size), np.arange(size))
    x, z = krovak_to_scene((w + (cols + 0.5) * CELL).ravel(), (no - (rows + 0.5) * CELL).ravel())
    return Grid(height(x, z).reshape(size, size).astype(np.float32), w, no, CELL)


def _lines(rows):
    """rows: (coords, kind, width, bridge)."""
    return pd.DataFrame(
        {
            "geometry": [LineString(c) for c, *_ in rows],
            "kind": [r[1] for r in rows],
            "cls": 7,
            "width_m": [float(r[2]) for r in rows],
            "bridge": [r[3] for r in rows],
            "layer": 0,
        }
    )


LOWER = ([(-60.0, 0.0), (60.0, 0.0)], 0, 8.0, False)  # corridor |z| < 4


def test_a_road_over_a_cutting_becomes_a_short_deck():
    dem = _dem(lambda x, z: np.where(np.abs(z) < 6, 195.0, 200.0))  # 5 m cutting along the lower road
    upper = ([(0.0, -40.0), (0.0, 40.0)], 0, 6.0, False)
    out, counts = overpass.span_cuttings(_lines([LOWER, upper]), dem)
    assert counts["overpasses"] == 1
    deck = out[out["bridge"].to_numpy(dtype=bool)]
    assert len(deck) == 1 and int(deck["layer"].iat[0]) == 1
    z = shapely.get_coordinates(deck["geometry"].iat[0])[:, 1]
    assert abs(z.min() + 6) < 0.1 and abs(z.max() - 6) < 0.1  # the corridor plus the pad each side
    assert len(out) == 4  # lower road + the upper road in three parts


def test_a_road_on_level_ground_stays_on_the_ground():
    out, counts = overpass.span_cuttings(
        _lines([LOWER, ([(0.0, -40.0), (0.0, 40.0)], 0, 6.0, False)]),
        _dem(lambda x, z: np.full_like(x, 200.0)),
    )
    assert counts["overpasses"] == 0 and not out["bridge"].any()


def test_a_bridgehead_over_a_tunnel_mouth_continues_as_a_deck():
    # hill at 200 m; the lower road leaves its tunnel at x = 5 into a cutting at 194 m
    dem = _dem(lambda x, z: np.where((np.abs(z) < 5) & (x > 5), 194.0, 200.0))
    deck = ([(0.0, 40.0), (0.0, 6.0)], 0, 6.0, True)  # land end 6 m north of the lower road axis
    ground = ([(0.0, 6.0), (0.0, -40.0)], 0, 6.0, False)
    out, counts = overpass.extend_decks(_lines([LOWER, deck, ground]), dem)
    assert counts["decks_extended"] == 1
    br = out[out["bridge"].to_numpy(dtype=bool) & (out["layer"].to_numpy() == 1)]
    assert len(br) == 1
    z = shapely.get_coordinates(br["geometry"].iat[0])[:, 1]
    # walked south until 9 m (4 + 3 + 2) clear of the lower axis
    assert abs(z.max() - 6) < 0.1 and -11 < z.min() < -8.9


def test_a_deck_ending_over_a_lower_quay_lands_on_the_wall_top():
    """Palackého most over Náplavka (user 2026-12-08): the deck ends 4 m out over the quay (188 m); the
    embankment's wall stands at x = 4 (197 m). The ground line going on becomes deck to the wall top."""
    dem = _dem(lambda x, z: np.where(x < 4.0, 188.0, 197.0))
    deck = ([(-80.0, 0.0), (0.0, 0.0)], 1, 3.0, True)
    ground = ([(0.0, 0.0), (60.0, 0.0)], 1, 3.0, False)
    level = ([(0.0, 20.0), (60.0, 20.0)], 0, 6.0, False)  # a street starting on its own ground: kept
    out, counts = overpass.land_hanging_ends(_lines([deck, ground, level]), dem)
    assert counts["decks_landed"] == 1
    new = out[out["bridge"].to_numpy(dtype=bool) & (out["layer"].to_numpy() == 1)]
    x = shapely.get_coordinates(new["geometry"].iat[0])[:, 0]
    assert x.min() == 0.0 and 5.0 <= x.max() <= 8.0  # past the wall top (DEM cells 2 m) plus the pad


def test_a_short_ground_piece_between_two_decks_is_deck():
    """The 3 m road stub joining two decks at the Palackého most east end banked a mound (2026-12-08);
    a street of its own between two bridges stays on the ground."""
    dem = _dem(lambda x, z: np.full_like(x, 188.0))
    a = ([(-80.0, 0.0), (0.0, 0.0)], 0, 6.0, True)
    b = ([(3.0, -40.0), (3.0, 40.0)], 0, 3.0, True)
    stub = ([(0.0, 0.0), (3.0, 0.0)], 0, 6.0, False)
    street = ([(0.0, 60.0), (40.0, 60.0)], 0, 6.0, False)
    out, counts = overpass.land_hanging_ends(_lines([a, b, stub, street]), dem)
    assert counts["deck_links"] == 1 and counts["decks_landed"] == 0
    assert out["bridge"].to_numpy(dtype=bool).sum() == 3


def test_a_deck_goes_on_until_the_ground_carries_its_whole_width():
    # the abutment runs at an angle: on the axis the bank begins at z = 6, under one edge 3 m later
    dem = _dem(lambda x, z: np.where(z > 6 + x, 200.0, 194.0))
    deck = ([(0.0, -30.0), (0.0, 6.5)], 0, 6.0, True)
    ground = ([(0.0, 6.5), (0.0, 60.0)], 0, 6.0, False)
    out, counts = overpass.land_full_width(_lines([deck, ground]), dem)
    assert counts["decks_landed_full_width"] == 1
    far = max(
        shapely.get_coordinates(g)[:, 1].max()
        for g, b in zip(out["geometry"], out["bridge"], strict=True)
        if b
    )
    assert 9.0 <= far <= 14.0


def test_a_deck_landing_square_on_its_bank_stays():
    dem = _dem(lambda x, z: np.where(z > 5, 200.0, 194.0))
    lines = _lines([([(0.0, -30.0), (0.0, 7.5)], 0, 6.0, True), ([(0.0, 7.5), (0.0, 60.0)], 0, 6.0, False)])
    assert overpass.land_full_width(lines, dem)[1]["decks_landed_full_width"] == 0


class _Deck:
    """IPR deck faces at one height everywhere."""

    def __init__(self, h: float):
        self.h = h

    def __len__(self) -> int:
        return 1

    def candidates(self, xz):
        return np.arange(len(xz)), np.full(len(xz), self.h)


def _ends(h: float):
    return SimpleNamespace(ends={0: (np.array([[0.0, 0.0]]), np.array([h]))}, planes=set())


def test_a_land_end_in_a_cuttings_edge_takes_iprs_deck():
    # the DEM dips to 198.8 at the deck's last metre; the road going on lies at the deck's height
    dem = _dem(lambda x, z: np.where(z > 4, 200.0, 194.0))
    road = _lines([([(0.0, 0.0), (0.0, 60.0)], 0, 6.0, False)])
    bh = _ends(198.8)
    got = deck_ends.model_land_ends(road, bh, dem, _Deck(200.1))
    assert got["land_ends_on_model"] == 1 and bh.ends[0][1][0] == 200.1
    # ... and not when the road going on lies far below IPR's deck (a deck above another one)
    bh = _ends(198.8)
    assert deck_ends.model_land_ends(road, bh, dem, _Deck(201.5))["land_ends_on_model"] == 0
    assert bh.ends[0][1][0] == 198.8
