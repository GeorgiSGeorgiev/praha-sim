"""Trees out of the surface model, their kinds, and how they keep clear of houses."""

import numpy as np
import pandas as pd
import pytest
import shapely

from prague_pipeline import canopy, tree_kinds, trees

N = 120


def _hills(tops, seed=1):
    """Heights above the ground with a crown (x, row, height, radius) at each of `tops`, leaves uneven."""
    r, c = np.mgrid[0:N, 0:N] + 0.5
    h = np.zeros((N, N))
    for x, y, high, rad in tops:
        d = np.hypot(c - x, r - y) / rad
        h = np.maximum(h, np.where(d < 1, high * (1 - 0.45 * d**2), 0))
    rough = np.random.default_rng(seed).uniform(-0.8, 0.8, h.shape)
    return np.where(h > 0, np.maximum(h + rough, 0), 0).astype(np.float32)


def test_every_crown_is_one_tree_with_its_height_and_width():
    tops = [(30, 30, 18, 6), (60, 30, 12, 4), (30, 80, 25, 8), (90, 90, 6, 2.5)]
    c = canopy.crowns(_hills(tops), 0.0, float(N), np.empty((0, 2)))
    assert len(c.x) == 4
    for x, y, high, rad in tops:
        i = int(np.argmin(np.hypot(c.x - x, (N - c.y) - y)))
        assert np.hypot(c.x[i] - x, (N - c.y[i]) - y) < 2.5
        assert abs(c.height[i] - high) < 1.5
        assert abs(c.width[i] - 2 * rad) < 0.3 * 2 * rad + 0.6


def test_a_closed_wood_keeps_its_crowns_touching():
    tops = [
        (15 + 9 * i + 4 * (j % 2), 15 + 9 * j, 17 + (i * 7 + j * 3) % 5, 6)
        for i in range(10)
        for j in range(10)
    ]
    c = canopy.crowns(_hills(tops), 0.0, float(N), np.empty((0, 2)))
    assert 70 <= len(c.x) <= 130
    inner = shapely.box(20, 20, 95, 95)
    cover = shapely.union_all(shapely.buffer(shapely.points(c.x, c.y), c.width / 2 * 1.1))
    assert shapely.intersection(cover, inner).area > 0.8 * inner.area


def test_a_surveyed_tree_stands_on_its_crown_and_flat_things_are_no_trees():
    h = _hills([(30, 30, 18, 6)])
    h[70:76, 60:73] = 2.9  # a container, level on top
    known = np.array([[31.0, N - 29.0], [100.0, 20.0]])  # the second has been felled, or is very young
    c = canopy.crowns(h, 0.0, float(N), known)
    assert c.seed.tolist() == [0] and c.flat == 1
    assert abs(c.height[0] - 18) < 1.5


def test_the_border_of_two_chunks_is_seen_from_both():
    size, pad = trees.surface.CHUNK_M, 14
    a, b = np.zeros((size, size), np.uint8), np.zeros((size, size), np.uint8)
    b[0, 5] = 40  # just south of the border, in the southern chunk
    a[size - 1, 7] = 80
    chunks = {(0, 0): a, (0, -size): b}
    north, south = trees.padded(chunks, 0, 0, pad), trees.padded(chunks, 0, -size, pad)
    assert north[pad + size, pad + 5] == 10 and north[pad + size - 1, pad + 7] == 20
    assert south[pad, pad + 5] == 10 and south[pad - 1, pad + 7] == 20


def test_trees_keep_their_trunks_and_crowns_out_of_buildings():
    house = shapely.box(0, 0, 10, 10)
    df = pd.DataFrame(
        {"x": [5.0, 12.0, 10.5, 40.0], "y": [5.0] * 4, "height_m": [12.0] * 4, "crown_m": [7.0] * 4}
    )  # inside, 2 m from the wall, 0.5 m from it, far away
    out, counts = trees.clear_buildings(df, np.array([house], dtype=object))
    assert counts == {"at_wall": 2, "narrowed": 1}
    assert out["x"].tolist() == [12.0, 40.0] and out["crown_m"].tolist() == [4.0, 7.0]
    assert out["height_m"].tolist() == [12.0, 12.0]  # narrower, not lower


def test_a_species_decides_the_kind_and_a_guess_fits_the_place():
    k = tree_kinds.KINDS
    for name, kind in (
        ("Metasequoia glyptostroboides", "redwood"),
        ("Fagus sylvatica 'Purpurea'", "purple"),
        ("Fagus sylvatica", "beech"),
        ("Salix babylonica", "willow"),
        ("dub letní", "oak"),
    ):
        assert k[tree_kinds.of_name(name)] == kind
    assert tree_kinds.of_name(None, "", "Nescio") is None
    n = 4000
    rng = np.random.default_rng(3)
    x, y = rng.uniform(0, 3000, n), rng.uniform(0, 3000, n)
    none = np.full(n, None, dtype=object)
    size = np.full(n, 14.0), np.full(n, 8.0)
    by = {p: np.array(k)[tree_kinds.guess(x, y, *size, np.full(n, p), none)] for p in tree_kinds.MIX}
    assert (by["water"] == "willow").mean() > 0.12 and not (by["street"] == "willow").any()
    assert not np.isin(by["wood"], ["fruit", "magnolia", "thuja"]).any()
    needle = np.full(n, "needleleaved", dtype=object)
    assert np.isin(tree_kinds.guess(x, y, *size, np.full(n, "wood"), needle), tree_kinds.CONIFERS).all()
    tall = tree_kinds.guess(x, y, np.full(n, 20.0), np.full(n, 4.0), np.full(n, "park"), none)
    assert set(np.array(k)[tall]) <= {"spruce", "poplar"}


def test_the_kinds_are_those_of_the_web():
    import re
    from pathlib import Path

    ts = Path(__file__).parents[2] / "web/src/render/trees/kinds.ts"
    ids = re.findall(r"\bid: '(\w+)'", ts.read_text(encoding="utf-8"))
    assert ids == list(tree_kinds.KINDS)


def test_a_named_tree_is_the_crown_nearest_to_it_and_no_crown_is_named_twice():
    from prague_pipeline import tree_special

    df = pd.DataFrame(
        {"x": [0.0, 10.0, 30.0, 32.0], "y": [0.0] * 4, "height_m": [15.0, 3.0, 20.0, 18.0], "known": None}
    )
    ids = tree_kinds.ID
    names = pd.DataFrame(
        [
            (9.0, 0.0, ids["oak"], 15.0, "memorial"),
            (12.0, 0.0, ids["willow"], 25.0, "sign"),
            (99.0, 0.0, 3, 9.0, "sign"),
        ],
        columns=["x", "y", "kind", "within", "from"],
    )
    out, n = tree_special.give(df, names, np.array(["park", "park", "park", "water"]))
    # the 3 m bush is no such tree; the willow takes the crown at the water
    assert out["known"].tolist() == [ids["oak"], None, None, ids["willow"]]
    assert n == {"named": 2, "without_a_crown": 1}
    assert tree_special._words("Lípy u kostela")[0] == "lípa"


def test_a_czech_name_in_osm_is_enough():
    import geopandas as gpd

    pts = gpd.GeoDataFrame(
        {
            "osm_id": ["1", "2"],
            "other_tags": ['"species:cs"=>"metasekvoje tisovcovitá","denotation"=>"park"', None],
        },
        geometry=shapely.points([0, 5], [0, 5]),
    )
    got = trees.from_osm(pts, pd.DataFrame({"osm_id": [], "geometry": []}))
    assert got["known"].tolist()[0] == tree_kinds.ID["redwood"]


def test_no_lamp_goes_through_a_crown():
    from prague_pipeline.pack import street_trees as st

    trees = np.array([[0.0, 0, 12, 3, 8], [100, 0, 12, 3, 8], [200, 0, 5, 3, 8]])
    out, n = st.clear_lamps(trees, np.array([[3.6, 0], [101, 0]]))
    assert out[0, 4] == pytest.approx(6.6) and out[0, 3] == 3
    assert int(out[1, 3]) & st.RAISED and out[1, 4] == 8
    assert (out[2] == trees[2]).all()
    assert n == {"crowns_cut_back": 1, "crowns_raised": 1}


def test_a_park_has_the_trees_its_sources_name():
    from prague_pipeline import tree_special as ts

    cx, cy = ts._to_5514([14.3997521], [50.0839275])[0]
    rng = np.random.default_rng(4)
    x, y = cx + rng.uniform(-120, 120, 800), cy + rng.uniform(-120, 120, 800)
    got = ts.mixes(x, y)
    assert {k for _, _, mix in got for k in mix} <= set(tree_kinds.KINDS)
    assert sum(at.astype(int) for _, at, _ in got).max() == 1
    kind = tree_kinds.guess(
        x, y, np.full(800, 7.5), np.full(800, 5.0), np.full(800, "park", object), np.full(800, None, object),
        [m[1:] for m in got],
    )  # fmt: skip
    fruit = np.isin(kind, [tree_kinds.ID["fruit"], tree_kinds.ID["cherry"]])
    assert fruit.mean() > 0.8


def test_no_slim_tree_is_guessed_a_weeping_willow():
    rng = np.random.default_rng(5)
    x, y = rng.uniform(0, 4000, 3000), rng.uniform(0, 4000, 3000)
    h, w = rng.uniform(7, 25, 3000), rng.uniform(3, 14, 3000)
    kind = tree_kinds.guess(x, y, h, w, np.full(3000, "water", object), np.full(3000, None, object))
    willow = kind == tree_kinds.ID["willow"]
    assert willow.sum() > 100 and (w / h)[willow].min() >= 0.55


def test_two_surveys_of_one_tree_are_one_tree():
    import pandas as pd

    from prague_pipeline import trees

    def rows(xs, source, **more):
        return pd.DataFrame(
            {"x": xs, "y": [0.0] * len(xs), "leaf": None, "known": None, "tagged_m": float("nan")}
            | {"source": source, "osm_id": None}
            | more
        )

    ipr = rows([0.0, 20.0, 24.0], "ipr", leaf="broadleaved")
    # 4 m off its only neighbour: the same tree, a conifer; 4.4 m off a tree with a nearer one: another
    osm = rows([4.0, 28.4, 24.5, 40.0], "osm_node", leaf=["needleleaved", None, None, None])
    got = trees.merge_ipr(ipr, osm)
    assert sorted(got["x"]) == [0.0, 20.0, 24.0, 28.4, 40.0]
    assert got.loc[got["x"] == 0.0, "leaf"].item() == "needleleaved"
    # points sampled along a row are no survey: only the short distance counts
    assert len(trees.merge_ipr(ipr, rows([4.0], "osm_row"))) == 4
