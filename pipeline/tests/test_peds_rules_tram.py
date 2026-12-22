"""pack/peds_rules.NarrowTram: footways along a narrow tram street are on its road, crossings are not."""

import numpy as np
import shapely

from prague_pipeline.pack import peds_rules as pr


def test_a_footway_along_a_narrow_tram_street_is_on_the_road_and_a_crossing_is_not():
    street = np.array([[0.0, 0.0], [100.0, 0.0]])
    nt = pr.NarrowTram([street], np.array([7.5]))
    assert nt.on_road(shapely.LineString([(10, 5.5), (90, 5.5)]))  # 5.5 m from the centre, along it
    assert not nt.on_road(shapely.LineString([(10, 12.0), (90, 12.0)]))  # beyond the margin
    assert not nt.on_road(shapely.LineString([(50, -5.0), (50, 5.0)]))  # across it: a crossing
    wide = pr.NarrowTram([], np.array([]))
    assert not wide.on_road(shapely.LineString([(10, 5.5), (90, 5.5)]))
