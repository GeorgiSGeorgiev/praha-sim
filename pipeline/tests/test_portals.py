"""Tunnel portals: one portal per tunnel mouth, pointing into the tunnel, ground shaped around it."""

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.pack.portals import Portal, find_portals, mark_cover, shape_terrain


def _lines(rows):
    return pd.DataFrame(
        [
            {
                "geometry": shapely.LineString(c),
                "kind": k,
                "width_m": 7.0,
                "portal_start": ps,
                "portal_end": pe,
                "cls": 4,
                "bridge": False,
            }
            for c, k, ps, pe in rows
        ]
    )


def test_two_ground_lines_meeting_one_mouth_make_one_portal_facing_the_tunnel():
    lines = _lines(
        [
            ([(-50, 30), (0, 0)], 0, False, True),  # two ramps reach the mouth from different headings
            ([(-50, -30), (0, 0)], 0, False, True),
            ([(0, 0), (300, 0)], 2, False, False),  # the tunnel runs east
        ]
    )
    ports = find_portals(lines)
    assert len(ports) == 1
    assert ports[0].dx > 0.99 and abs(ports[0].dz) < 0.01


def test_cover_rises_behind_the_headwall_and_the_cutting_stays_at_track_level():
    p = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 0, track=100.0)
    x = np.array([-8.0, 2.0, 20.0, 20.0])
    z = np.array([0.0, 0.0, 0.0, 60.0])
    h = np.array([104.0, 101.0, 101.0, 101.0])
    shape_terrain([p], h, x, z, cell=10.0)
    assert h[0] == 100.0  # in front: cut down to the track
    assert h[1] == 101.0  # right behind the wall (within one cell): left alone
    assert h[2] >= p.crown + 2.0 - 1e-6  # over the tube: crown plus cover
    assert h[3] == 101.0  # far to the side: untouched


def test_no_hill_over_a_tube_that_runs_under_a_rail_yard():
    p = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 1, track=100.0)
    yard = np.array([shapely.LineString([(15, -40), (15, 40)])])  # tracks crossing over the tube
    assert mark_cover([p], yard) == 1 and not p.cover
    q = Portal(0.0, 0.0, 1.0, 0.0, 3.0, 1, track=100.0)
    approach = np.array([shapely.LineString([(-60, 0), (0, 0)])])  # its own approach only
    assert mark_cover([q], approach) == 0 and q.cover
