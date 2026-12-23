"""Roof class, colour and material from the orthophoto (facade/roof_photo.py), on painted pixels."""

from __future__ import annotations

import numpy as np
import shapely

from prague_pipeline.facade import roof_photo as R

TILE, SLATE, COPPER, TREE = (180, 120, 95), (92, 95, 100), (140, 170, 155), (55, 70, 50)


def _px(colour, n):
    return np.tile(np.array(colour, dtype=np.uint8), (n, 1))


def test_surfaces_are_told_apart():
    got = R.surface_class(np.array([TILE, SLATE, COPPER, TREE, (230, 230, 226)], dtype=np.uint8))
    assert [R.CLASSES[k] for k in got] == [R.RED, R.GREY, R.GREEN, R.PLANTS, R.GREY]


def test_shadow_and_a_leaning_tree_do_not_change_the_roof():
    roof = np.vstack([_px(TILE, 200), _px((40, 42, 50), 120), _px(TREE, 90)])
    cls, colour, clear, share = R.measure(roof)
    assert cls == R.RED and np.allclose(colour, TILE, atol=2)
    assert clear < 0.8 and share > 0.6
    assert R.measure(_px(TILE, 5)) is None


def test_material_follows_the_photo_and_the_shape():
    assert R.material(R.RED, TILE, False, "slate") == "tile"
    assert R.material(R.GREY, SLATE, False, "tile") == "slate"
    assert R.material(R.GREY, (170, 172, 170), False, "tile") == "sheet"
    assert R.material(R.GREY, SLATE, True, "tile") == "bitumen"
    assert R.material(R.PLANTS, TREE, True, "bitumen") == "green"
    assert R.material(R.PLANTS, TREE, False, "tile") == "tile"  # a tree over the roof


def test_each_footprint_reads_its_own_pixels():
    n = int(R.CHUNK_M / R.PX_M)
    img = np.full((n, n, 3), 90, dtype=np.uint8)
    img[n - 60 : n - 20, 20:60] = TILE  # x 10-30 m, y 10-30 m from the south-west corner
    img[0, :20] = 0  # something darker for the haze estimate
    fp = np.array(
        [shapely.box(10, 10, 30, 30), shapely.box(100, 100, 120, 120), shapely.box(-90, 0, -70, 20)]
    )
    t = R.sample(fp, lambda w, s: img if (w, s) == (0.0, 0.0) else None)
    assert t["roof_class"].tolist()[:2] == [R.RED, R.GREY] and t["roof_class"][2] is None
    assert t["roof_r"][0] > t["roof_b"][0] + 60
    assert R.seen(next(t.itertuples(index=False)))
