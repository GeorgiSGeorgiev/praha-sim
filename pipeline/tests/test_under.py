"""pack/under.py: underground runs joined under cover, false tunnels dropped, ramps grounded; and
pack/sim_network.facade_narrow (no kerb parking between building fronts too close together)."""

import json

import numpy as np
import shapely

from prague_pipeline.pack import sim_heights as sh
from prague_pipeline.pack import under as un
from prague_pipeline.pack.sim_network import facade_narrow

GROUND_M = 250.0


def flat(xz: np.ndarray) -> np.ndarray:
    return np.full(len(xz), GROUND_M)


def line(n: int, step: float = 50.0) -> np.ndarray:
    return np.column_stack([np.arange(n) * step, np.zeros(n)])


def metres(y_u16: np.ndarray) -> np.ndarray:
    return un._metres(y_u16)


def test_gap_between_deep_runs_is_joined():
    xz = line(7)
    y = sh.to_u16(np.full(7, GROUND_M - 20))
    f = np.array([2, 2, 0, 0, 0, 2, 2], dtype=np.uint8)  # the middle lost its flag (snapping)
    y2, f2, st = un.settle(xz, y, f, flat)
    assert (f2 & sh.V_UNDER).all()
    assert st["joined"] == 1
    assert np.allclose(metres(y2), GROUND_M - 20, atol=0.02)


def test_gap_in_an_open_cutting_stays_open():
    xz = line(7)
    depth = np.array([20, 20, 0.5, 0.5, 0.5, 20, 20])
    y = sh.to_u16(GROUND_M - depth)
    f = np.array([2, 2, 0, 0, 0, 2, 2], dtype=np.uint8)

    def cutting(p: np.ndarray) -> np.ndarray:  # the ground drops to the track between the runs
        g = flat(p)
        g[(p[:, 0] > 75) & (p[:, 0] < 275)] = GROUND_M - 19.5
        return g

    _, f2, st = un.settle(xz, y, f, cutting)
    assert st["joined"] == 0
    assert not (f2[2:5] & sh.V_UNDER).any()


def test_shallow_tunnel_flag_is_dropped():
    xz = line(4)
    y = sh.to_u16(np.full(4, GROUND_M - 1.0))  # a street-level "tunnel" (a covered stop, an arcade)
    f = np.full(4, sh.V_UNDER, dtype=np.uint8)
    _, f2, st = un.settle(xz, y, f, flat)
    assert not (f2 & sh.V_UNDER).any()
    assert st["dropped"] == 4


def test_draped_neighbour_of_a_deck_gets_ground_height():
    xz = line(4, 20.0)
    y = np.array([sh.DRAPE, *sh.to_u16(np.full(2, GROUND_M + 8)), sh.DRAPE], dtype=np.uint16)
    f = np.array([0, 1, 1, 0], dtype=np.uint8)
    y2, _, st = un.settle(xz, y, f, flat)
    m = metres(y2)
    assert np.isclose(m[0], GROUND_M, atol=0.02) and np.isclose(m[3], GROUND_M, atol=0.02)
    assert st["grounded"] == 2


def test_facade_narrow():
    road = [np.array([[0.0, 0.0], [60.0, 0.0]])]
    near = np.array([shapely.box(0, 3.5, 60, 10), shapely.box(0, -10, 60, -3.5)], dtype=object)
    far = np.array([shapely.box(0, 12, 60, 20), shapely.box(0, -20, 60, -12)], dtype=object)
    one_side = np.array([shapely.box(0, 3.5, 60, 10)], dtype=object)
    assert facade_narrow(road, np.array([1.0]), near)[0]
    assert not facade_narrow(road, np.array([2.0]), far)[0]
    assert not facade_narrow(road, np.array([1.0]), one_side)[0]  # open on one side: room to park


def test_short_transit_cover_stays_on_the_surface_level():
    xz = line(8, step=10.0)
    y = sh.to_u16(np.full(8, GROUND_M - 10))
    f = np.array([0, 0, 2, 2, 2, 0, 0, 0], dtype=np.uint8)  # a 40 m passage under a building
    _, f2, st = un.settle(xz, y, f, flat, join=False, min_run_m=un.MIN_TRANSIT_RUN_M)
    assert not (f2 & sh.V_UNDER).any() and st["short"] == 1
    _, f3, _ = un.settle(line(8, step=30.0), y, f, flat, join=False, min_run_m=un.MIN_TRANSIT_RUN_M)
    assert (f3[2:5] & sh.V_UNDER).all()  # 120 m: a real tunnel


def test_a_short_passage_is_at_street_level_not_under_it():
    # Klementinum (user 2026-12-21): a passage with no heights of its own was drawn FALLBACK_DEPTH_M
    # under the street and the tram vanished in it; a short underpass with heights keeps its dip
    xz = line(9, step=10.0)
    y = np.full(9, sh.DRAPE, dtype=np.uint16)
    f = np.array([0, 0, 2, 2, 2, 0, 0, 0, 0], dtype=np.uint8)  # a 30 m passage
    y2, f2, st = un.settle(xz, y, f, flat, join=False, min_run_m=un.MIN_TRAM_RUN_M)
    assert not (f2 & sh.V_UNDER).any() and st["passage"] == 3
    assert np.isnan(metres(y2)).all()  # drapes on the street
    dip = sh.to_u16(np.array([GROUND_M] * 2 + [GROUND_M - 5] * 3 + [GROUND_M] * 4))
    y3, _, st3 = un.settle(xz, dip, f, flat, join=False, min_run_m=un.MIN_TRAM_RUN_M)
    assert st3["passage"] == 0 and np.allclose(metres(y3)[2:5], GROUND_M - 5)


def test_a_short_stretch_of_heights_by_the_street_drapes():
    # Klementinum (user 2026-12-21): two vertices of a passage kept heights from the data, 1.6 m over
    # and 2.6 m under the street, between draped vertices; a deck of the same shape keeps its heights
    xz = line(9, step=5.0)
    nan = sh.DRAPE
    y = np.array([nan, nan, nan, 0, 0, nan, nan, nan, nan], dtype=np.uint16)
    y[3:5] = sh.to_u16(np.array([GROUND_M + 1.6, GROUND_M - 2.6]))
    f = np.zeros(9, dtype=np.uint8)
    y2, _, st = un.settle(xz, y, f, flat, join=False, min_run_m=un.MIN_TRAM_RUN_M)
    assert st["level"] == 2 and np.isnan(metres(y2)).all()
    json.dumps(st)  # the stage report is JSON (a numpy count broke the CI pack build)
    deck = f.copy()
    deck[3:5] = sh.V_DECK
    y3, _, st3 = un.settle(xz, y, deck, flat, join=False, min_run_m=un.MIN_TRAM_RUN_M)
    assert st3["level"] == 0 and np.isfinite(metres(y3)[3:5]).all()


def test_surface_line_beside_a_tunnel_wins():
    """A bus on the street over a road tunnel (Blanka under Milady Horákové) is not in the tunnel."""
    import pandas as pd

    from prague_pipeline.pack import lines as ln

    street = shapely.linestrings([[0, 0], [200, 0]])
    tube = shapely.linestrings([[0, 1.5], [200, 1.5]])
    lines = pd.DataFrame(
        {
            "kind": [ln.KIND_ROAD, ln.KIND_ROAD_TUNNEL],
            "geometry": [street, tube],
            "width_m": [10.0, 10.0],
            "bridge": [False, False],
            "cls": [3, 3],
        }
    )

    class TH:
        def heights(self, row, xz):
            return np.full(len(xz), GROUND_M - 15)

    class BH:
        group = np.array([-1, -1])

    hm = sh.HeightModel(lines, BH(), TH(), None)
    _, on_street = hm.tunnel_heights(np.array([[50.0, 0.2]]), ln.KIND_ROAD)
    _, in_tube = hm.tunnel_heights(np.array([[50.0, 1.6]]), ln.KIND_ROAD)
    assert not on_street[0] and in_tube[0]


def test_the_approach_to_a_covered_stretch_keeps_the_ground_height():
    # Vyšehrad (user 2026-12-21): draped by the mouth, trams climbed the rock face of the 10 m height
    # field; the DEM height holds out to MOUTH_LEVEL_M from the cover, farther out they drape
    xz = line(12, step=5.0)
    y = np.full(12, sh.DRAPE, dtype=np.uint16)
    y[6:] = sh.to_u16(np.full(6, GROUND_M - 20))  # a covered stretch from x 30 m
    y2, _, st = un.settle(xz, y, np.zeros(12, dtype=np.uint8), flat, join=False)
    m = metres(y2)
    assert np.allclose(m[3:6], GROUND_M) and st["mouth"] == 2  # 15 m: 1 grounded + 2 more
    assert np.isnan(m[:3]).all()


def test_a_short_run_of_tunnel_edges_is_a_passage_but_a_long_one_is_not():
    # two edges of 15 m through a building (0-1-2), and a chain of three 30 m edges (3-4-5-6)
    def seg(x0: float, x1: float) -> np.ndarray:
        return np.array([[x0, 0.0], [x1, 0.0]])

    polys = [seg(0, 15), seg(15, 30), seg(100, 130), seg(130, 160), seg(160, 190), seg(30, 60)]
    frm = np.array([0, 1, 3, 4, 5, 2])
    to = np.array([1, 2, 4, 5, 6, 7])
    tunnel = np.array([True, True, True, True, True, False])
    assert un.short_covers(polys, frm, to, tunnel).tolist() == [True, True, False, False, False, False]
