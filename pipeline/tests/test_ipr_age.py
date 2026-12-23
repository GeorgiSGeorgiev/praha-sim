"""IPR "Stáří zástavby" periods: code intervals and the join to footprints (era/ipr_age.py)."""

from __future__ import annotations

import numpy as np
import shapely

from prague_pipeline.era import ipr_age


def test_codes_become_the_years_between_two_maps():
    assert ipr_age.interval("8") == (1890, 1914)
    assert ipr_age.interval("0") == (2011, 2020)
    assert ipr_age.interval("11") == (ipr_age.EARLIEST, 1842)
    assert ipr_age.interval("6+") == (ipr_age.EARLIEST, 1938)
    assert ipr_age.interval("11", "1726") == (1726, 1726)
    assert ipr_age.interval("8", "1900") == (1890, 1914)  # a map year, not a building year
    assert ipr_age.interval("x") is None and ipr_age.interval(None) is None


def test_the_period_covering_most_of_a_house_wins():
    fp = np.array([shapely.box(0, 0, 10, 10), shapely.box(100, 0, 110, 10), shapely.box(200, 0, 210, 10)])
    polys = np.array(
        [
            shapely.box(0, 0, 4, 10),
            shapely.box(4, 0, 7, 10),
            shapely.box(7, 0, 10, 10),
            shapely.box(100, 0, 103, 10),
        ]
    )
    t = ipr_age.join(fp, polys, np.array(["8", "11", "11", "6"], dtype=object), np.array([None] * 4))
    assert (t["ia_lo"][0], t["ia_hi"][0]) == (ipr_age.EARLIEST, 1842)  # two parts of 30 % against 40 %
    assert t["ia_cover"][0] == 0.6
    assert np.isnan(t["ia_lo"][1])  # 30 % covered is too little
    assert np.isnan(t["ia_lo"][2])
