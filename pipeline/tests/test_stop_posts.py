"""Stops and metro stairs: they keep off everything they must not stand on (pack/stop_posts.py), and the way
down joins the pavement without going through a barrier (pack/metro_stairs.py)."""

import json

import numpy as np
import pytest
import shapely

from prague_pipeline.pack import metro_stairs as ms
from prague_pipeline.pack import stop_posts as sp


def street() -> sp.Blocked:
    """A road along x, 7 m wide, with a house 5 m behind the kerb on the south side."""
    return sp.areas(
        {
            "road": np.array([shapely.box(-50, -3.5, 50, 3.5)], dtype=object),
            "house": np.array([shapely.box(-50, 8.5, 50, 20)], dtype=object),
        }
    )


def test_a_post_leaves_the_road_by_the_shortest_way():
    b = street()
    q = sp.place_post(b, np.array([10.0, 2.5]))
    assert q is not None
    assert q[1] >= 3.5 + sp.POST_R_M - 1e-6
    assert np.hypot(*(q - [10.0, 2.5])) < 2.0
    assert b.why(shapely.Point(q)) == []


def test_a_post_with_no_room_is_reported_not_forced():
    b = sp.areas({"road": np.array([shapely.box(-50, -50, 50, 50)], dtype=object)})
    assert sp.place_post(b, np.array([0.0, 0.0])) is None
    assert b.why(shapely.Point(0, 0)) == ["road"]


def test_a_shelter_stands_free_and_opens_to_the_street():
    b = street()
    got = sp.place_shelter(b, np.array([0.0, 5.0]), 0.0, np.array([0.0, 0.0]))
    assert got is not None
    x, z, a, length, depth = got
    assert np.sin(a) == pytest.approx(-1)
    body = sp.rect(x, z, a, (-depth / 2, depth / 2), length / 2)
    assert b.why(body) == []


def test_a_stair_fits_beside_the_road_and_keeps_its_first_step_free():
    b = street()
    got = sp.place_stair(b, np.array([0.0, 6.0]), 0.0, 2.6)
    assert got is not None
    x, z, a, w = got
    assert b.why(sp.stair_shape(x, z, a, w)) == []
    assert b.why(sp.rect(x, z, a, (-sp.TOP_FREE_M, 0), w / 2 - 0.2)) == []


def test_barriers_close_three_sides_only():
    (line,) = sp.barriers(0.0, 0.0, 0.0, 2.0)
    ring = shapely.LineString(line)
    assert not ring.intersects(shapely.LineString([(-3, 0), (sp.STAIR_M - 0.5, 0)]))
    for a, b in (((2, -3), (2, 0)), ((2, 3), (2, 0)), ((9, 0), (4, 0))):
        assert ring.intersects(shapely.LineString([a, b]))


STAIR = {"p": np.array([0.0, 0.0]), "x": 0.0, "z": 0.0, "a": 0.0, "w": 2.6, "y": 200.0}


def joined(polys, kind, tunnel=None):
    n = len(polys)
    tunnel = np.zeros(n, bool) if tunnel is None else np.array(tunnel)
    down = ms.join([np.array(p, float) for p in polys], [STAIR], (np.array(kind), tunnel, np.ones(n, bool)))
    return down, sp.stair_shape(0.0, 0.0, 0.0, 2.6)


def test_the_way_down_starts_at_the_nearest_walkway():
    down, body = joined([[(-8, -20), (-8, 0), (-8, 20)]], [2])
    assert down.counts["joined"] == 1
    way = shapely.LineString(down.polys[-2])
    assert not way.crosses(body)
    assert tuple(down.polys[-2][-1]) == (0.0, 0.0)
    stair = down.polys[-1]
    h = down.heights[len(down.polys) - 1].astype(float) / 100 + 150
    assert h[0] == pytest.approx(200)
    assert h[-1] == pytest.approx(200 - sp.STAIR_DEPTH_M, abs=0.02)
    assert stair[-1][0] == pytest.approx(sp.STAIR_M + ms.ON_M)


def test_who_comes_from_behind_goes_round_the_barriers():
    down, body = joined([[(12, -20), (12, 0), (12, 20)]], [2])
    way = shapely.LineString(down.polys[-2])
    assert way.length > 12
    assert not way.crosses(body.buffer(-0.05))


def test_the_mapped_stairs_and_tunnel_are_replaced():
    down, _ = joined(
        [[(-8, -20), (-8, 0)], [(0, 0), (6, 0)], [(0, 0), (0, 40)]], [2, ms.STEPS, 2], [False, False, True]
    )
    assert down.counts["mapped_ways_replaced"] == 2


def test_the_file_names_its_fields():
    doc = json.loads(sp.encode([[1, 2, 3, 0, 0, "Anděl", "9 16"]], [], []))
    assert len(doc["fields"]["posts"]) == len(doc["posts"][0])
