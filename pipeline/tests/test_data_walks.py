"""Built 14_pack data (run with -m data): nobody walks under a raised terrace (user 2026-12-24: people went
through the ramp of the National Museum). Passages through houses are real, so houses are not checked."""

from __future__ import annotations

import numpy as np
import pytest
import shapely
from helpers import area_params

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.era.build import load_curated
from prague_pipeline.pack import cycling
from prague_pipeline.pack import peds_rules as pr

pytestmark = pytest.mark.data


@area_params("14_pack")
def test_nobody_walks_under_a_terrace(area):
    line = cycling.polylines((DATA_BUILD / area / "14_pack" / "out" / "peds.bin.gz").read_bytes())
    for q in pr.terraces(load_curated("building_splits")):
        under = shapely.length(shapely.intersection(line, q))
        bad = np.flatnonzero(under > pr.TERRACE_INSIDE_M)
        assert not len(bad), [(int(k), round(float(under[k]), 1)) for k in bad]
