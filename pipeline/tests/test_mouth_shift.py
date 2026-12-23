"""Tunnel mouths moved clear of the street crossing behind them (pack/mouth_shift.py)."""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.pack import lines as ln
from prague_pipeline.pack.mouth_shift import CLEAR_M, clear_mouths
from prague_pipeline.pack.portals import WALL_T_M


def _lines(street_x: float, crosses: bool = True) -> pd.DataFrame:
    """A track running east into its tunnel at x = 0, a 6 m street north-south at `street_x`."""
    street = [(street_x, -40), (street_x, 40)] if crosses else [(-60, 9), (60, 9)]
    rows = [
        ([(-60, 0), (0, 0)], ln.KIND_RAIL, 2, 2.6, True),
        ([(0, 0), (80, 0)], ln.KIND_RAIL_TUNNEL, 2, 2.6, False),
        (street, ln.KIND_ROAD, 5, 6.0, False),
    ]
    return pd.DataFrame(
        {
            "geometry": [shapely.LineString(c) for c, *_ in rows],
            "kind": [r[1] for r in rows],
            "cls": [r[2] for r in rows],
            "width_m": [r[3] for r in rows],
            "bridge": False,
            "portal_start": False,
            "portal_end": [r[4] for r in rows],
        }
    )


def test_a_street_over_the_mouth_moves_it_out_and_the_tunnel_grows():
    out, counts = clear_mouths(_lines(2.0))
    assert counts["mouths_moved"] == 1
    track, tube, street = out["geometry"]
    mouth = track.coords[-1][0]
    assert mouth < 0 and tube.coords[0] == track.coords[-1]
    assert np.isclose(track.length + tube.length, 140.0)
    # the headwall's back stands clear of the street's edge at x = -1
    assert mouth + WALL_T_M <= 2.0 - 3.0 - CLEAR_M + 1e-6
    assert street.equals(_lines(2.0)["geometry"].iat[2])


def test_a_street_farther_in_or_beside_the_approach_moves_nothing():
    for lines in (_lines(20.0), _lines(0.0, crosses=False)):
        out, counts = clear_mouths(lines)
        assert counts["mouths_moved"] == 0
        assert all(a.equals(b) for a, b in zip(out["geometry"], lines["geometry"], strict=True))
