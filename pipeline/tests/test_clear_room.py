"""Walls step back from the vehicles' room (pack/clear_room.py)."""

from typing import ClassVar

import numpy as np
import pandas as pd
import shapely

from prague_pipeline.pack import clear_room as cr
from prague_pipeline.pack.step_core import Step


class Street(cr.Room):
    """A room made of plain shapes on the ground."""

    def __init__(self, *shapes):
        self.shapes = np.empty(len(shapes), dtype=object)
        self.shapes[:] = shapes
        self.row = np.full(len(shapes), -1)
        self.ground = self.shapes
        self.tree = shapely.STRtree(self.ground)
        self.all = shapely.STRtree(self.shapes)


# a street along x, 6.4 m of lanes
STREET = shapely.box(-50, -3.2, 150, 3.2)


def walls(*lines, width=0.5):
    return pd.DataFrame({"geometry": [shapely.LineString(q) for q in lines], "width_m": width})


def test_a_garden_wall_in_the_lane_steps_back_whole():
    out, n = cr.garden_walls(walls([(0, 2.4), (100, 2.4)]), Street(STREET))
    assert len(out) == 1
    g = out.geometry[0]
    assert g.length > 99
    assert g.distance(STREET) >= 0.25
    assert g.hausdorff_distance(shapely.LineString([(0, 2.4), (100, 2.4)])) < 1.2
    assert n["opened_m"] == 0


def test_a_wall_clear_of_the_street_stays_as_it_is():
    far = [(0, 5), (40, 6), (100, 5)]
    out, _ = cr.garden_walls(walls(far), Street(STREET))
    assert shapely.equals_exact(out.geometry[0], shapely.LineString(far), 1e-9)


def test_a_wall_across_the_street_is_open_there():
    out, _ = cr.garden_walls(walls([(20, -20), (20, 20)]), Street(STREET))
    assert len(out) == 2
    assert all(g.distance(STREET) >= 0.24 for g in out.geometry)


def test_a_retaining_wall_keeps_its_heights_and_its_side():
    st = Step(np.array([[0.0, 2.8], [100.0, 2.8]]), np.array([5.0, 15.0]), np.array([0.0, 10.0]), "lines")
    n = cr.retaining_walls([st], 0.15, Street(STREET))
    assert n["walls"] == 1 and n["left_in_the_way_m"] == 0
    assert shapely.LineString(st.xz).distance(STREET) >= 0.14
    assert st.xz[-1, 0] > st.xz[0, 0]
    assert abs(np.interp(50, st.xz[:, 0], st.top) - 10) < 0.2
    assert (np.abs(st.top - st.bottom - 5) < 1e-6).all()


def test_a_portal_is_left_where_the_tube_is():
    st = Step(np.array([[0.0, 0.0], [10.0, 0.0]]), np.ones(2), np.zeros(2), "portal")
    cr.retaining_walls([st], 0.15, Street(STREET))
    assert (st.xz == [[0, 0], [10, 0]]).all()


def test_what_drives_on_a_deck_is_told_from_what_passes_under_it():
    d = cr.Decks(np.array([shapely.LineString([(0, 0), (100, 0)])]), np.array([4.0]))
    at = np.array([[50.0, 2.0], [50.0, 2.0], [50.0, 9.0], [106.0, 0.0], [50.0, -1.0]])
    way = np.array([0.0, np.pi / 2, 0.0, 0.0, np.pi])
    assert d.row(at, way).tolist() == [0, -1, -1, -1, 0]


def test_between_two_streets_the_lower_one_is_kept_free():
    # the upper street (z > 0 is left of travel) and the lower one leave nothing between them
    room = Street(shapely.box(-50, 0.1, 150, 6), shapely.box(-50, -6, 150, 0.2))
    st = Step(np.array([[0.0, 0.0], [100.0, 0.0]]), np.full(2, 5.0), np.zeros(2), "lines")
    n = cr.retaining_walls([st], 0.15, room)
    assert n["left_in_the_way_m"] == 0
    assert 0.3 < st.xz[:, 1].min() < 1
    assert cr.tops([st], 0.15, room) == 1  # and no parapet stands in the upper one


def test_a_step_under_a_deck_is_told_apart_in_the_solids():
    from prague_pipeline.pack import solids

    st = Step(np.array([[0.0, 0.0], [100.0, 0.0]]), np.full(2, 5.0), np.zeros(2), "osm")
    cr.tops([st], 0.15, Street(shapely.box(40, -10, 50, 10)))
    rows = solids._step(st)
    assert sorted(r[1] for r in rows) == [solids.TOP_HALF_M, solids.STEP_HALF_M, solids.STEP_HALF_M]
    assert abs(sum(shapely.LineString(r[0]).length for r in rows) - 100) < 0.2


def test_an_abutment_under_a_railway_bridge_has_no_parapet_across_the_tracks():
    """Bubeneč (found 2026-12-29): the wall under the deck's end stood up between the rails."""
    lines = pd.DataFrame(
        {
            "geometry": [shapely.LineString([(-20, z), (20, z)]) for z in (0, 4.5)],
            "width_m": [3.2, 3.2],
            "bridge": [True, True],
        }
    )

    class Level:
        group = np.zeros(2, dtype=int)
        hung: ClassVar[dict] = {}

        def heights(self, row, xz, dem):
            return np.full(len(xz), 189.0)

    def wall(top: float, source: str) -> Step:
        return Step(np.array([[0.0, -10.0], [0.0, 15.0]]), np.full(2, top), np.full(2, 184.5), source)

    room = Street()
    over = cr.OverTops(lines, Level(), None)
    walls = [wall(187.4, "abutment"), wall(188.3, "osm"), wall(186.0, "osm")]
    cr.tops(walls, 0.2, room, over)
    assert [round(sum(g.length for g in w.under), 1) for w in walls] == [9.7, 9.7, 0]
