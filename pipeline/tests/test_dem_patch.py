import numpy as np
import shapely

from prague_pipeline import dem_patch
from prague_pipeline.curated import validate_dir
from prague_pipeline.terrain import Grid


def _grid() -> Grid:
    # 100 x 100 cells of 2 m, ground sloping 1 % east, with a 20 m pit in the middle
    data = np.fromfunction(lambda r, c: 200.0 + 0.02 * c, (100, 100), dtype=float).astype(np.float32)
    data[40:60, 40:60] -= 20.0
    data[45:50, 45:50] += 30.0  # a heap inside the patch stays as it is (fill only)
    return Grid(data, 0.0, 200.0, 2.0)


def test_a_pit_is_filled_to_the_plane_of_its_rim_and_nothing_is_lowered():
    g = _grid()
    before = g.data.copy()
    poly = shapely.box(76.0, 76.0, 124.0, 124.0)  # pit cells span e 80..120, n 80..120
    raised = dem_patch.fill_to_rim_plane(g, poly, ring_m=10.0, feather_m=4.0)
    assert raised > 0
    assert (g.data >= before - 1e-4).all()
    # the pit floor now sits on the sloping plane, within a few centimetres
    r, c = 55, 55
    assert abs(g.data[r, c] - (200.0 + 0.02 * c)) < 0.05
    assert g.data[47, 47] == before[47, 47]
    # outside the polygon nothing moved
    assert (g.data[:30] == before[:30]).all()


def test_the_curated_patches_are_valid_records():
    assert not [p for p in validate_dir() if "dem_patches" in p]
    for rec in dem_patch.load_patches():
        assert rec["method"] in dem_patch.METHODS
        assert len(rec["polygon"]) >= 3


def test_a_gateway_gets_its_known_height():
    g = _grid()
    before = g.data.copy()
    assert dem_patch.level_to_height(g, shapely.box(20.0, 20.0, 28.0, 30.0), 210.0) == 4 * 5
    assert (g.data == 210.0).sum() == 20
    assert ((g.data == before) | (g.data == 210.0)).all()
