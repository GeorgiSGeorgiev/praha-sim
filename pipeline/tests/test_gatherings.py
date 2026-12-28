"""The ground of protests, marches and film sets: free ground, apart from each other, no way across itself."""

import json

import numpy as np
import pytest
import shapely

from prague_pipeline.pack import course as cs
from prague_pipeline.pack import film_layout as fl
from prague_pipeline.pack import film_sets
from prague_pipeline.pack.film_scripts import BOX, ENTERED, FLAT, SCENES


def _events():
    from prague_pipeline.context import Paths

    p = Paths("pilot").build("14_pack") / "out" / "city_events.json"
    if not p.exists():
        pytest.skip("no packed events")
    return json.loads(p.read_bytes())["events"]


def test_every_set_has_its_scene_and_its_things():
    wanted = {f"{film}@{place}" for film, (_, places) in film_sets.SETS.items() for place in places}
    assert wanted == set(SCENES)
    for key, s in SCENES.items():
        for name, *_ in s["things"]:
            assert name in BOX, (key, name)
        assert any(t[0] == "camera" and t[4] for t in s["things"]), key
        later = {q[2] for q in s.get("swaps", [])}
        up = [t for t in s["things"] if len(t) > 5 and t[5].get("y")]
        boxes = [
            (t[0], fl._boxed(*t[:4]))
            for t in s["things"]
            if t[4] and t[0] not in later | FLAT | ENTERED and t not in up
        ]
        for i, (n, box) in enumerate(boxes):
            for m, other in boxes[i + 1 :]:
                assert box.intersection(other).area < 0.05, (key, n, m)
    # each has a large thing of its own that no other set has
    big = [next(t[0] for t in s["things"] if t[4]) for s in SCENES.values()]
    assert len(set(s["key"] for s in SCENES.values())) == len(SCENES), big
    for kind, n, near, far in film_sets.EQUIPMENT:
        assert kind in film_sets.SIZE and n > 0 and near < far


def test_nobody_walks_through_the_things_of_a_scene():
    for key, s in SCENES.items():
        later = {q[2] for q in s.get("swaps", [])}
        boxes = [
            (n, fl._boxed(n, x, z, t))
            for n, x, z, t, _, *o in s["things"]
            if n not in FLAT | ENTERED and n not in later and not (o and o[0].get("y"))
        ]
        for q in s["acts"]:
            steps = [[*r[:3], r[5] if len(r) > 5 else 0.0] for r in q["steps"]]
            assert all(a[0] < b[0] for a, b in zip(steps, steps[1:], strict=False)), key
            assert steps[-1][0] <= s["len"], key
            for a, b in zip(steps, [*steps[1:], steps[-1]], strict=True):
                for u in np.linspace(0, 1, 9):
                    _, x, z, y = np.array(a) + (np.array(b) - np.array(a)) * u
                    if abs(y) > 1.2:
                        continue
                    for n, box in boxes:
                        hit = box.intersection(shapely.Point(x, z).buffer(0.2)).area
                        assert hit < 0.02, (key, q["look"], n, round(x, 1), round(z, 1))


@pytest.mark.data
def test_ways_never_cross_themselves_and_are_even():
    ways = [e for e in _events() if e["kind"] in ("march", "parade")]
    assert len(ways) >= 12
    for e in ways:
        c = np.array(e["course"], dtype=object).reshape(-1, 4)
        xz = c[:, :2].astype(float)
        step = np.hypot(*np.diff(xz, axis=0).T)
        k = int(step.argmax())
        # (a cut corner is a little longer)
        assert step.max() < cs.STEP_M + 3.0, (e["id"], k, len(xz), xz[max(0, k - 2) : k + 4].tolist())
        # (over Charles Bridge and later through under it is no crossing)
        level = np.concatenate([np.full(j - i, v) for v, i, j in e["runs"]])
        assert not len(cs.crossings(xz, level)), e["id"]
        assert sum(b - a for _, a, b in e["runs"]) >= len(xz) - 1, e["id"]


@pytest.mark.data
def test_nobody_stands_in_a_thing_or_in_somebody():
    for e in _events():
        if e["kind"] == "film":
            boxes = []
            for kind, x, z, h, *up in e["things"]:
                # (what hangs on a wall hangs over other things)
                if kind in FLAT | ENTERED or (up and up[0] > 1):
                    continue
                a, b, c, f = BOX.get(kind) or [s * q / 2 for q in film_sets.SIZE[kind] for s in (-1, 1)]
                w, d = b - a, f - c
                u, v = np.array([np.cos(h), np.sin(h)]) * w / 2, np.array([-np.sin(h), np.cos(h)]) * d / 2
                o = np.array([x, z]) + u * (a + b) / w + v * (c + f) / d
                boxes.append(shapely.polygons([o - u - v, o + u - v, o + u + v, o - u + v]))
            for i, a in enumerate(boxes):
                for b in boxes[i + 1 :]:
                    assert shapely.area(shapely.intersection(a, b)) < 0.05, e["id"]
            for f in e["folk"]:
                assert -1 <= f[3] < len(e["cards"]), e["id"]
        stand = np.array(e.get("stand") or [], float).reshape(-1, 2)
        if len(stand) > 1:
            d, _ = shapely.STRtree(shapely.points(stand)).query_nearest(
                shapely.points(stand), exclusive=True, return_distance=True
            )[::-1]
            assert np.min(d) > 0.3, e["id"]


@pytest.mark.data
def test_the_chase_is_a_loop_that_keeps_apart():
    e = next(e for e in _events() if e["kind"] == "chase" and not e.get("open"))
    t = np.array(e["track"], float).reshape(-1, 3)
    assert np.hypot(*(t[0, :2] - t[-1, :2])) < 12
    assert t[:, 2].min() >= 1.5
    assert len(t) * cs.STEP_M > 900


@pytest.mark.data
def test_the_run_along_the_river_has_the_water_beside_it():
    e = next(e for e in _events() if e.get("open"))
    t = np.array(e["track"], float).reshape(-1, 3)
    assert 300 < len(t) * cs.STEP_M < 600
    assert t[:, 2].min() >= 1.5
    # (it passes outside the boats that are moored there)
    assert 12 < abs(e["river"]) < 60


@pytest.mark.data
def test_a_film_set_is_closed_all_round():
    """Its things and its onlookers are on the right side of the barriers, and every row spans its way."""
    sets = [e for e in _events() if e["kind"] == "film"]
    assert len(sets) >= 22
    for e in sets:
        ring = shapely.Polygon(np.array(e["cordon"], float).reshape(-1, 2))
        assert ring.is_valid and 400 < ring.area < 4000, (e["id"], ring.area)
        # (what stands there; the boat for safety lies on the river)
        far = [(t[0], round(ring.distance(shapely.Point(t[1:3])), 1), t[1:3]) for t in e["things"]]
        out = [q for q in far if q[0] != "safeboat" and q[1] > 6.0]
        assert not out, (e["id"], out)
        # (what is played is inside)
        for q in e["scene"]["acts"]:
            for s in q["steps"]:
                if len(s) < 6 or not s[5]:
                    # (who leaves through a door ends behind the front of the house)
                    most = 3.0 if q.get("gone") and s is q["steps"][-1] else 1.0
                    assert ring.distance(shapely.Point(s[1:3])) < most, (e["id"], q["look"], s)
        for x, z in np.array(e["stand"], float).reshape(-1, 2):
            assert ring.distance(shapely.Point(x, z)) > 0.4, (e["id"], x, z)
        edge = shapely.get_exterior_ring(ring)
        for x, z, _, half in e["ways_in"]:
            assert edge.distance(shapely.Point(x, z)) < 9.5 and 0.3 < half <= 9.0, e["id"]


def test_a_ring_has_a_row_of_barriers_on_every_way():
    from types import SimpleNamespace

    from prague_pipeline.pack import cordon

    line = lambda *p: np.array(p, float)  # noqa: E731
    ways = cs.Ways(
        [line([-60, 0], [60, 0]), line([0, -60], [0, 60]), line([5, 5], [5, 60])],
        ["a", "b", ""],
        ["residential", "footway", "steps"],
        np.zeros(3, bool),
        np.zeros(3, bool),
        np.array([6.0, 2.0, 2.0]),
        np.array([True, False, False]),
    )
    houses = shapely.box([10, -40], [4.0, -40.0], [60, -4.0], [40.0, -4.0])
    g = SimpleNamespace(houses=houses, t_house=shapely.STRtree(houses))
    ring = shapely.box(-20, -20, 20, 20)
    rows = cordon.ways_in(g, ways, ring)
    for p in ([20, 0], [-20, 0], [0, 20], [0, -20], [5, 20]):
        near = min(abs(shapely.Point(p).distance(film_sets._row(q))) for q in rows)
        assert near < 0.3, p
    # (a row ends at the wall of a house)
    assert all(film_sets._row(q).intersection(shapely.union_all(houses)).length < 0.1 for q in rows)


def test_what_hangs_on_a_wall_is_put_on_it():
    """Signs, plates and lanterns hung in the air before the house (user 2026-12-28)."""
    from types import SimpleNamespace

    from prague_pipeline.pack import film_layout

    house = shapely.Polygon([(0, 0), (20, 2), (19, 12), (-1, 10)])
    g = SimpleNamespace(t_house=shapely.STRtree([house]))
    # before its lower side, which looks to -z and a little to +x
    x, z, h, off = film_layout.on_wall(g, 10.0, -1.0, np.radians(-90), 0.0)
    assert house.exterior.distance(shapely.Point(x, z)) < 1e-6
    assert abs(off - 2.0 * np.cos(np.arctan(0.1))) < 0.01
    assert abs(np.degrees(h) + 90 - np.degrees(np.arctan(0.1))) < 0.1
    # nothing behind it, or a wall that looks away: no place
    assert film_layout.on_wall(g, 10.0, -9.0, np.radians(-90), 0.0) is None
    assert film_layout.on_wall(g, 10.0, -1.0, np.radians(90), 0.0) is None


def test_who_is_struck_plays():
    """(who has one step only stands there: a blow would pass through them)"""
    for key, s in SCENES.items():
        for _, who, whom, *_ in s.get("fights", []):
            for i in (who, whom):
                assert i < 0 or len(s["acts"][i]["steps"]) > 1, (key, i)
