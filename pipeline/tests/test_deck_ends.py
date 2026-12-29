"""Bridge ends (pack/deck_ends.py) and the enclosed metro on a girder deck (pack/sim_transit_shapes.py).

Synthetic Výtoň: a railway bridge over a river at 186 m ends on the riverside path (189 m) at the foot
of a quay wall; the track runs on at the top of the wall (197 m)."""

from __future__ import annotations

import numpy as np
import pandas as pd
from shapely.geometry import LineString

from prague_pipeline.pack import deck_ends as de
from prague_pipeline.pack import lines as ln
from prague_pipeline.pack.frame import krovak_to_scene, scene_to_krovak
from prague_pipeline.pack.sim_transit_shapes import _enclosed_gaps
from prague_pipeline.terrain import Grid

RIVER, PATH, TOP = 186.0, 189.0, 197.0


def _quay_dem() -> Grid:
    """5 m DEM by scene x: river below x < -5, the path up to x = 10, the top of the wall beyond."""
    e0, n0 = scene_to_krovak(np.array([-400.0]), np.array([200.0]))
    e1, n1 = scene_to_krovak(np.array([400.0]), np.array([-200.0]))
    w, s = float(min(e0[0], e1[0])) - 50, float(min(n0[0], n1[0])) - 50
    ea, no = float(max(e0[0], e1[0])) + 50, float(max(n0[0], n1[0])) + 50
    cols, rows = int((ea - w) / 5), int((no - s) / 5)
    E, N = np.meshgrid(w + (np.arange(cols) + 0.5) * 5, no - (np.arange(rows) + 0.5) * 5)
    x, _ = krovak_to_scene(E.ravel(), N.ravel())
    h = np.where(x < -5.0, RIVER, np.where(x < 10.0, PATH, TOP))
    return Grid(h.reshape(rows, cols).astype(np.float32), w, no, 5.0)


def _lines(rows: list[tuple]) -> pd.DataFrame:
    """rows: (coords, kind, bridge)."""
    return pd.DataFrame(
        {
            "geometry": [LineString(c) for c, *_ in rows],
            "kind": [r[1] for r in rows],
            "cls": 1,
            "bridge": [r[2] for r in rows],
            "drivable": False,
            "width_m": 3.2,
            "layer": [1 if r[2] else 0 for r in rows],
        }
    )


def test_a_land_end_at_the_foot_of_a_quay_wall_takes_the_height_of_its_top():
    dem = _quay_dem()
    df = _lines(
        [
            ([(-300.0, 0.0), (2.0, 0.0)], ln.KIND_RAIL, True),  # the deck ends on the riverside path
            ([(2.0, 0.0), (80.0, 0.0)], ln.KIND_RAIL, False),  # the track on top of the wall
            ([(-360.0, 0.0), (-300.0, 0.0)], ln.KIND_RAIL, False),
        ]
    )
    bh = ln.bridge_heights(df, dem)
    pts, hs = bh.ends[int(bh.group[0])]
    assert hs[np.argmax(pts[:, 0])] < PATH + 1  # the DEM at the end point
    counts = de.probe_land_ends(df, bh, dem)
    pts, hs = bh.ends[int(bh.group[0])]
    assert counts["land_ends_raised"] == 1
    assert abs(hs[np.argmax(pts[:, 0])] - (TOP + ln.BRIDGE_CLEARANCE)) < 0.6


def test_a_loose_track_piece_on_a_viaduct_is_no_land_end():
    dem = _quay_dem()
    # a viaduct longer than a slab (lines.SLAB_MAX_SPAN_M), one way per track
    a = ([(-380.0, -2.0), (-20.0, -2.0)], ln.KIND_RAIL, True)
    b = ([(-380.0, 2.0), (-20.0, 2.0)], ln.KIND_RAIL, True)
    loose = ([(-140.0, 5.5), (-80.0, 5.5)], ln.KIND_RAIL, True)  # beside b, its ends meet nothing
    ground = [
        ([(x0, z), (x1, z)], ln.KIND_RAIL, False) for z in (-2.0, 2.0) for x0, x1 in ((-20, 40), (-395, -380))
    ]
    df = _lines([a, b, loose, *ground])
    bh = ln.bridge_heights(df, dem)
    assert bh.group[0] == bh.group[1] == bh.group[2]
    assert len(bh.ends[int(bh.group[0])][0]) == 6
    counts = de.probe_land_ends(df, bh, dem)
    assert counts["loose_ends_dropped"] == 2
    pts = bh.ends[int(bh.group[0])][0]
    assert not np.isclose(pts[:, 1], 5.5).any()


def test_an_open_stretch_between_a_girder_deck_and_a_tunnel_counts_as_enclosed():
    xz = np.column_stack([np.arange(0.0, 200.0, 10.0), np.zeros(20)])
    hung = np.zeros(20, dtype=bool)
    hung[10:] = True  # the girder from x = 100
    open_ = np.zeros(20, dtype=bool)
    open_[5:10] = True  # 40 m of abutment between the tunnel mouth and the girder
    assert _enclosed_gaps(xz, open_, hung)[5:10].all()
    open_[0:10] = True  # 90 m: a real surface section
    assert not _enclosed_gaps(xz, open_, hung).any()


def test_a_footway_starts_level_with_the_roadway_beside_it():
    import shapely

    bh = ln.BridgeHeights.__new__(ln.BridgeHeights)
    pts = np.array([[0.0, 0.0], [100.0, 0.0], [0.0, 6.5], [100.0, 6.5], [40.0, 7.0]])
    bh.ends = {0: (pts, np.array([218.3, 230.0, 214.6, 229.8, 210.0]))}
    bh.planes = {}
    roads = shapely.STRtree(shapely.points(pts[:2]))
    raised = de._paths_beside(bh, roads)
    # the one below its road's end is lifted; the nearly level one and the stairs at mid-bridge stay
    assert raised == [[0.0, 6.5, 3.7]]
    assert bh.ends[0][1].tolist() == [218.3, 230.0, 218.3, 229.8, 210.0]


def test_a_path_that_winds_under_a_bridge_keeps_its_own_deck():
    from prague_pipeline.pack.bridge_sides import bridge_neighbours

    rows = [
        ([(0.0, 0.0), (200.0, 0.0)], ln.KIND_ROAD, True),
        (
            [(0.0, 40.0), (70.0, 1.0), (130.0, 1.0), (200.0, 40.0)],
            ln.KIND_ROAD,
            True,
        ),  # inside at its middle only
        ([(20.0, 2.0), (180.0, 2.0)], ln.KIND_RAIL, True),  # a track all along the road's deck
    ]
    df = _lines(rows)
    df["width_m"] = [16.0, 1.0, 2.6]
    df["cls"] = [3, 13, 2]
    inside = (bridge_neighbours(df)["deck_flags"].to_numpy() & 128) != 0
    assert inside.tolist() == [False, False, True]
