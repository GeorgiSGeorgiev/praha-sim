"""Construction projects (content/projects.py, sites.py): nothing of a site stands in anybody's way."""

import numpy as np
import pytest
import shapely

from prague_pipeline.content import projects, sites
from prague_pipeline.pack.fairs import Ground


@pytest.fixture
def ground(monkeypatch):
    """A street and a footpath cross the site, a tram line runs along it, a small house stands in it."""
    flat = lambda dem, x, z: np.zeros(len(x))  # noqa: E731
    monkeypatch.setattr(sites, "sample_dem", flat)
    none = np.empty(0, dtype=object)
    line = lambda *p: np.array([shapely.LineString(p)], dtype=object)  # noqa: E731
    g = Ground(
        np.array([shapely.box(30, 30, 45, 45)], dtype=object), np.array([True]),
        line((-100, 0), (100, 0)), np.array([3.5]),
        line((-100, 60), (100, 60)),
        line((0, -100), (0, 100)), np.array([1.5]),
        np.array([shapely.Point(-30, 30)], dtype=object), np.array([8.0]),
        none, none, None,
    )  # fmt: skip
    g.top = np.array([25.0])
    return g


SITE = shapely.box(-80, -60, 80, 70)


def test_fence_keeps_off_streets_tracks_and_paths(ground):
    p = sites.plan(SITE, [], 0, ground, set(), 1)
    assert len(p["pieces"]) >= 4
    assert sites.on_ways(p["fence"], ground) == 0
    across = [np.array([[-10.0, 0.0, -10.0], [-10.0, 0.0, 10.0]])]
    assert sites.on_ways(across, ground) == pytest.approx(7.0)


def test_cranes_clear_the_roofs_and_stand_off_the_ways(ground):
    shell = shapely.box(10, 10, 28, 50)
    p = sites.plan(SITE, [(shell, 18.0)], 1, ground, set(), 1)
    x, _, z, h, reach = p["cranes"][0]
    assert h >= 25 + sites.OVER_M
    assert reach >= 22
    mast = shapely.Point(x, z).buffer(sites.MAST_M)
    assert not mast.intersects(shapely.LineString([(-100, 0), (100, 0)]).buffer(3.5))


def test_an_outline_is_cut_by_what_stays(ground):
    left, take = projects.fit(shapely.box(5, -20, 60, 55), ground, set(), [])
    assert take == {0}  # the house wholly inside goes
    assert left.distance(shapely.LineString([(-100, 0), (100, 0)])) >= 3.5
    assert left.area > 1000


def test_a_deep_house_gets_a_yard_a_hall_does_not():
    deep = shapely.box(0, 0, 70, 60)
    assert len(projects.yards(deep, "residential").interiors) == 1
    assert len(projects.yards(deep, "culture").interiors) == 0
    assert len(projects.yards(shapely.box(0, 0, 70, 20), "residential").interiors) == 0
