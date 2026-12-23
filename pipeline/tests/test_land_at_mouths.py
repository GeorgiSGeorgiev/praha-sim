"""A deck that runs straight into a tunnel gets a ground piece for its portal (pack/lines.py)."""

import pandas as pd
import shapely

from prague_pipeline.pack.lines import KIND_ROAD, land_at_mouths


def _roads(geoms, bridge):
    n = len(geoms)
    return pd.DataFrame(
        {"geometry": geoms, "kind": KIND_ROAD, "cls": 2, "bridge": bridge, "drivable": True}
        | {"width_m": [8.0] * n, "layer": [1] * n}
    )


def test_ramp_deck_lands_before_the_mouth():
    deck = shapely.LineString([(0, 0), (50, 0)])
    out, n = land_at_mouths(_roads([deck], [True]), shapely.STRtree([shapely.Point(50, 0)]))
    assert n == 1 and len(out) == 2
    piece = out.iloc[1]
    assert not piece["bridge"] and abs(piece.geometry.length - 1.2) < 1e-6
    assert piece.geometry.coords[-1] == (50, 0)
    assert out.iloc[0].geometry.coords[-1] == piece.geometry.coords[0]


def test_nothing_changes_where_a_ground_road_goes_on():
    deck = shapely.LineString([(0, 0), (50, 0)])
    road = shapely.LineString([(50, 0), (52, 0)])
    out, n = land_at_mouths(_roads([deck, road], [True, False]), shapely.STRtree([shapely.Point(50, 0)]))
    assert n == 0 and len(out) == 2
