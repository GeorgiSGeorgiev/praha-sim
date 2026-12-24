"""Vine rows and garden beds (content/greens.py)."""

import numpy as np
import shapely

from prague_pipeline.content import greens


def test_vine_rows_follow_the_contour_and_stay_inside(monkeypatch):
    monkeypatch.setattr(greens, "sample_dem", lambda dem, x, z: 200 + 0.3 * np.asarray(z))
    field = shapely.box(0, 0, 40, 22)
    rows = np.array(greens.vine_rows(field, None))
    assert len(rows) >= 8
    assert np.abs(rows[:, 1] - rows[:, 3]).max() < 0.11  # the slope runs along z, so rows run along x
    assert all(field.contains(shapely.LineString([r[:2], r[2:]])) for r in rows)


def test_no_vine_stands_on_a_path(monkeypatch):
    monkeypatch.setattr(greens, "sample_dem", lambda dem, x, z: 200 + 0.3 * np.asarray(z))
    path = shapely.LineString([(-5, -3), (45, 25)]).buffer(1.9)
    whole = greens.vine_rows(shapely.box(0, 0, 40, 22), None)
    rows = greens.vine_rows(shapely.box(0, 0, 40, 22), None, path)
    assert len(rows) > len(whole)
    assert not any(path.buffer(-0.1).intersects(shapely.LineString([r[:2], r[2:]])) for r in rows)


def test_lawns_are_what_paths_leave():
    garden = shapely.box(0, 0, 30, 20)
    path = shapely.LineString([(15, -5), (15, 25)]).buffer(1.5)
    beds = greens.lawns(garden, path)
    assert len(beds) == 2
    assert not any(b.intersects(path.buffer(-0.05)) for b in beds)
