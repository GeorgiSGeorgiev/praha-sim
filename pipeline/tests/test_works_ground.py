"""The ground and the trees of technical works: asphalt as wide as mapped, no tree in a basin or a wall."""

import numpy as np
import shapely

from prague_pipeline.landmarks import works
from prague_pipeline.landuse import CLASS_ID
from prague_pipeline.pack import dtm_ground as dg
from prague_pipeline.pack.ground import Layer, tile_raster

NONE = Layer(np.empty(0, dtype=object), np.empty(0, dtype=np.uint8))


def test_a_works_yard_is_asphalt_and_a_garden_path_stays_pale():
    plots = np.array([shapely.box(0, 0, 400, 900), shapely.box(500, 0, 900, 900)], dtype=object)
    ipr = Layer(plots, np.array([CLASS_ID["utility"], CLASS_ID["residential"]]))
    paved = np.array([shapely.box(100, 100, 200, 200), shapely.box(600, 100, 700, 200)], dtype=object)
    px = tile_raster(
        0, 0, 1, ipr, NONE,
        plots=Layer(paved, np.full(2, dg.PAVED)),
        yards=Layer(paved, np.full(2, CLASS_ID["parking"])),
    )  # fmt: skip
    at = lambda x, z: px[int(z / 1000 * len(px)), int(x / 1000 * len(px))]  # noqa: E731
    assert at(150, 150) == CLASS_ID["parking"] and at(650, 150) == dg.PAVED
    assert at(300, 500) == CLASS_ID["utility"]


def test_no_tree_in_a_basin_or_against_a_tank():
    lms = [
        {"parts": [{"works": {"tanks": [{"at": [0, 0], "r": 10}], "basins": [{"at": [100, 0], "r": 20}]}}]},
        {"parts": [{"works": {"lanes": [{"at": [200, 0], "w": 40, "d": 10, "az": 90}]}}, {"type": "tower"}]},
    ]
    trees = np.array([[11, 0], [14, 0], [100, 5], [122, 0], [200, 18], [218, 0]], float)
    left, gone = works.clear_trees(np.column_stack([trees, np.ones((6, 3))]), lms)
    assert gone == 3 and left[:, 0].tolist() == [14, 122, 218]
