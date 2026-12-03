"""One slab under a multi-track railway bridge (pack/slabs.py)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import LineString

from prague_pipeline.pack import grading, slabs
from prague_pipeline.pack import lines as ln
from tests.test_underpass import _dem


def _fan() -> pd.DataFrame:
    """Three tracks over a street along x, fanning from 4 m apart (z < 0) to 6 m apart (z > 0)."""
    decks = [[(-4.0, -15.0), (-6.0, 15.0)], [(0.0, -15.0), (0.0, 15.0)], [(4.0, -15.0), (6.0, 15.0)]]
    ground = [[(x0, -60.0), (x0, -15.0)] for x0 in (-4.0, 0.0, 4.0)]
    ground += [[(x1, 15.0), (x1, 60.0)] for x1 in (-6.0, 0.0, 6.0)]
    rows = [(c, True) for c in decks] + [(c, False) for c in ground]
    return pd.DataFrame(
        {
            "geometry": [LineString(c) for c, _ in rows],
            "kind": ln.KIND_RAIL,
            "cls": 1,
            "bridge": [b for _, b in rows],
            "drivable": False,
            "width_m": 3.2,
            "layer": [1 if b else 0 for _, b in rows],
        }
    )


def test_a_fanning_three_track_bridge_is_one_slab_at_its_deck_height():
    dem, df = _dem(), _fan()
    bh = ln.bridge_heights(df, dem)
    assert bh.group[0] == bh.group[1] == bh.group[2] and int(bh.group[0]) in bh.planes
    out = slabs.slab_outlines(df, bh, dem)
    assert len(out) == 1
    _, ring, h = out[0]
    poly = shapely.Polygon(ring)
    # the gaps between the tracks are closed: the middle of each gap lies on the slab
    assert poly.contains(shapely.Point(-2.0, 0.0)) and poly.contains(shapely.Point(4.0, 12.0))
    # and the slab does not run on past the bridge ends over the ground tracks
    assert poly.bounds[1] > -16.0 and poly.bounds[3] < 16.0
    np.testing.assert_allclose(h, bh.heights(0, ring, dem), atol=1e-6)
    tiles: dict = {}
    assert slabs.add_to_tiles(tiles, out, 0) == 1 and slabs.add_to_tiles(tiles, out, 2) == 0
    (line,) = [t for v in tiles.values() for t in v]
    assert line.kind == slabs.KIND_SLAB and line.flags & ln.FLAG_HEIGHTS


def test_tracks_inside_a_slab_lose_their_railings_on_the_inner_sides():
    dem, df = _dem(), _fan()
    df["deck_flags"] = 0  # as for tracks fanning too far apart to count as parallel neighbours
    bh = ln.bridge_heights(df, dem)
    out = slabs.slab_outlines(df, bh, dem)
    assert slabs.clear_inner_railings(df, bh, out) >= 2
    f = df["deck_flags"].to_numpy()
    both = ln.FLAG_NO_PARAPET_LEFT | ln.FLAG_NO_PARAPET_RIGHT
    assert f[1] & both == both  # the middle track: the slab runs on at both sides
    assert f[0] & both != both and f[2] & both != both  # the outer tracks keep their outer railing


def test_a_track_crossing_under_the_slab_is_not_ramped_up_to_it():
    dem, df = _dem(), _fan()
    # a ground track along x passing just off the slab's south end (a node within reach of its end)
    cross = pd.DataFrame(
        {
            "geometry": [LineString([(-40.0, -16.5), (-4.5, -16.5)])],
            "kind": ln.KIND_RAIL,
            "cls": 1,
            "bridge": False,
            "drivable": False,
            "width_m": 3.2,
            "layer": 0,
        }
    )
    df = pd.concat([df, cross], ignore_index=True)
    P = grading.profiles(df, dem)
    pidx = {int(r): i for i, r in enumerate(P.row)}
    assert not grading.continues_deck(P, pidx[len(df) - 1], True, df, 0)
    assert grading.continues_deck(P, pidx[3], True, df, 0)  # the ground track running onto deck 0
