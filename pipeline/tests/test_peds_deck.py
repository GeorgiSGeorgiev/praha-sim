"""Walkways lie on the bridge as drawn (pack/peds_deck.py)."""

import numpy as np
import shapely

from prague_pipeline.pack import lines as ln
from prague_pipeline.pack.peds_deck import KIND_PARAPET, Drawn, side_room
from prague_pipeline.pack.sim_heights import DRAPE, to_u16

FLAGS = ln.FLAG_BRIDGE | ln.FLAG_HEIGHTS


def _bridge() -> Drawn:
    """A deck 10 m wide along x at 190.25 m over ground at 180 m, a wall along its side at z = 5."""
    deck = ln.TileLine(
        ln.KIND_ROAD, 5, FLAGS, 10.0, np.array([[0.0, 0.0], [100.0, 0.0]]), np.array([190.0, 190.0])
    )
    wall = ln.TileLine(
        KIND_PARAPET, 0, FLAGS, 0.0, np.array([[0.0, 5.0], [100.0, 5.0]]), np.array([190.0, 190.0])
    )
    return Drawn({(0, 0): [deck, wall]}, lambda q: np.full(len(q), 180.0))


def _row(z: float) -> tuple[np.ndarray, np.ndarray]:
    x = np.arange(0.0, 101.0, 5.0)
    return np.column_stack([x, np.full(len(x), z)]), to_u16(np.full(len(x), 190.25))


def test_a_way_beside_the_bridge_moves_inside_its_railing():
    B = _bridge()
    xz, y = _row(6.5)
    q, h, n = B.settle(xz, y, 1.0)
    assert n["moved"] == len(xz) and n["nowhere"] == 0
    assert (q[:, 1] < 4.51).all() and (q[:, 1] > 2.0).all()
    assert (h == y).all()


def test_a_way_on_the_bridge_stays():
    xz, y = _row(2.0)
    q, _, n = _bridge().settle(xz, y, 1.0)
    # (its ends are drawn in a little: the deck ends there)
    assert np.allclose(q[1:-1], xz[1:-1]) and n["moved"] <= 2


def test_far_from_any_deck_it_is_counted_and_near_the_ground_it_is_draped():
    xz, y = _row(40.0)
    assert _bridge().settle(xz, y, 1.0)[2]["nowhere"] == len(xz)
    _, h, n = _bridge().settle(xz, to_u16(np.full(len(xz), 180.9)), 1.0)
    assert (h == DRAPE).all() and n["draped"] == len(xz)


def test_nobody_is_put_beside_the_deck():
    B = _bridge()
    xz, y = _row(3.0)
    side, width = np.array([0.0]), np.array([6.0])
    assert side_room(B, [xz], [y], side, width, np.array([1])) == 1
    assert width[0] <= 3.05  # 1.5 m to the wall and half a person
    xz, y = _row(0.0)  # the pavements of a road 8 m from its middle
    side, width = np.array([8.0]), np.array([2.0])
    assert side_room(B, [xz], [y], side, width, np.array([1])) == 1
    assert side[0] + width[0] / 2 <= 4.55
    assert shapely.LineString(xz).length == 100
