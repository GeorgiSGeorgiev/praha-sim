"""No mapped wall comes through a composed front (landmarks/through.py; National Theatre, 2026-12-24)."""

import numpy as np
import shapely

from prague_pipeline.landmarks import through

TIERS = [{"from": 0, "to": 12, "kind": "rect", "w": 1.4, "h": 2.4, "sill": 1.2, "balustrade": True}]


def _setup(*outline):
    fp = np.array([shapely.Polygon(outline)], dtype=object)
    x0, z0, x1, z1 = shapely.bounds(fp[0])
    roof = shapely.Polygon([(x0, z0, 212.0), (x1, z0, 212.0), (x1, z1, 212.0), (x0, z1, 212.0)])
    return fp, shapely.STRtree(fp), (np.array([roof], dtype=object), np.array([0, 1]))


def _front(z, **more):
    return {
        "type": "facade", "name": "f", "x0": 0.0, "z0": z, "x1": 20.0, "z1": z, "nx": 0.0, "nz": 1.0,
        "base": 0.0, "eave": 12.0, "tiers": TIERS,
    } | more  # fmt: skip


# a wall whose middle steps out 0.4 m further than the front that stands before it
PIER = [(0, 0), (20, 0), (20, 10), (13, 10), (13, 10.4), (7, 10.4), (7, 10), (0, 10)]


def test_a_front_moves_out_over_a_pier_and_keeps_its_looks():
    fp, tree, roofs = _setup(*PIER)
    p = _front(10.15)
    was = {k: v for k, v in p.items() if k not in ("z0", "z1")}
    moved, left = through.move_out("x", [p], 200.0, fp, tree, roofs)
    assert len(moved) == 1 and left == []
    assert p["z0"] == p["z1"] and 10.4 < p["z0"] < 10.7
    assert p["cap"] >= p["z0"] - 10.0  # closed back to the wall: no slit to look through
    assert {k: v for k, v in p.items() if k not in ("z0", "z1", "cap")} == was


def test_a_front_on_its_wall_stays():
    fp, tree, roofs = _setup((0, 0), (20, 0), (20, 10), (0, 10))
    p = _front(10.15)
    assert through.move_out("x", [p], 200.0, fp, tree, roofs) == ([], [])
    assert p["z0"] == 10.15 and "cap" not in p


def test_a_nave_behind_an_aisle_with_its_own_front_stays():
    fp, tree, roofs = _setup((0, 0), (20, 0), (20, 10), (0, 10))
    nave, aisle = _front(9.0), _front(10.15)
    assert through.move_out("x", [nave, aisle], 200.0, fp, tree, roofs) == ([], [])
    assert nave["z0"] == 9.0


def test_a_plain_front_gives_way_to_the_composed_ones_with_its_statues():
    fp, tree, roofs = _setup((0, 0), (20, 0), (20, 10), (0, 10))
    plain = _front(8.0, tiers=None, attic={"h": 2, "statues": 5})
    parts = [plain, {"type": "fronts", "tiers": TIERS}]
    through.move_out("x", parts, 200.0, fp, tree, roofs, named=True)
    assert plain not in parts
    new = _front(10.15)
    left_out = parts[0]["_plain"]
    assert through.give_back("x", left_out, [new])[0] == []
    through.set_statues(parts[0]["_statues"], [new])
    assert new["tiers"][-1]["statues"] == 5 and "statues" not in TIERS[-1]
    # no composed front came to stand there: the plain one is back, out on its wall (Archbishop's Palace)
    back, _ = through.give_back("x", left_out, [])
    assert back == [plain] and plain["z0"] > 10.0
