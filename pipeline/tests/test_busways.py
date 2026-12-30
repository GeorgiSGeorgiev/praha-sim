"""Bus lanes: which are streets (pack/lines.py) and which streets buses use (pack/stops_load.py)."""

import numpy as np
import shapely

from prague_pipeline.pack import lines as ln


def test_a_bus_lane_on_tram_tracks_is_the_tracks_bed():
    lanes = np.array([shapely.LineString([(0, z), (60, z)]) for z in (0.5, 8.0)])
    across = shapely.LineString([(30, -40), (30, 40)])
    rails = np.array([shapely.LineString([(-10, 0), (70, 0)]), across])
    assert ln.beside_rails(lanes, rails).tolist() == [True, False]
    assert not ln.beside_rails(lanes, rails[:0]).any()
