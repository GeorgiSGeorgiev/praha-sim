"""The ground above a tunnel is drawn from IPR's polygon with the form "Tunel" (pack/ground.py)."""

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.areas import TILE_SIZE
from prague_pipeline.pack.ground import Layer, split_forms, tile_raster

ROAD, GRASS = 10, 18
NONE = Layer(np.empty(0, dtype=object), np.empty(0, dtype=np.uint8))


def test_forms_over_a_tunnel_are_ground_and_bridges_only_fill_gaps():
    ipr = pd.DataFrame({"ground": [True, False, False], "overlay": [None, "Tunel", "Most"]})
    flat, over = split_forms(ipr)
    assert flat.index.tolist() == [0, 1] and over.index.tolist() == [2]


def test_a_bridge_polygon_never_paints_over_the_ground_below():
    left = shapely.box(0, 0, 100, 500)
    ipr = Layer(np.array([left], dtype=object), np.array([GRASS]))
    over = Layer(np.array([shapely.box(50, 0, 150, 500)], dtype=object), np.array([ROAD]))
    px = tile_raster(0, 0, 1, ipr, NONE, over=over)
    col = int(75 / TILE_SIZE * px.shape[1])
    assert px[10, col] == GRASS
    assert px[10, int(125 / TILE_SIZE * px.shape[1])] == ROAD


def test_no_strip_of_path_ground_beside_a_drawn_path_but_squares_stay():
    from prague_pipeline.pack import path_edges

    lines = pd.DataFrame(
        {
            "geometry": np.array([shapely.LineString([(0, 100), (400, 100)])], dtype=object),
            "kind": 0, "cls": 11, "bridge": False, "width_m": 3.0,
        }
    )  # fmt: skip
    path = 12
    ipr = Layer(
        np.array(
            [
                shapely.box(0, 0, 1000, 1000),
                shapely.box(0, 100, 400, 104),  # the same path, 2 m further south
                shapely.box(150, 90, 180, 120),  # a square on it
                shapely.box(0, 300, 400, 303),  # a path only IPR has
            ],
            dtype=object,
        ),
        np.array([GRASS, path, path, path]),
    )
    paths = tuple(Layer(g, np.ones(1, np.uint8)) for g in path_edges.ribbons(lines))
    px = tile_raster(0, 0, 0, ipr, NONE, paths=paths)
    s = px.shape[0] / TILE_SIZE
    at = lambda x, z: px[int(z * s), int(x * s)]  # noqa: E731
    assert at(50, 102.6) == GRASS and at(300, 103.4) == GRASS
    assert at(165, 115) == path and at(50, 301.5) == path
