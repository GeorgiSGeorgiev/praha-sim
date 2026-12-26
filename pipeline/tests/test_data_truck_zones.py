"""Truck zones in the built network.bin (pack/truck_zones.py, network.bin section 4; run with -m data).

The zones are proxies (cadastral areas cut at named boundary streets, `estimate: true` in
truck_rules.yaml), so the checks are about shape, not exact streets:
- the bits are only the known ones (and the roundabout bit beside them);
- the 3.5 t historic centre lies inside the 6 t wider centre (TSK's two zones nest);
- the 3.5 t zone is around Old Town (the scene origin), the 6 t zone wider, and neither covers
  the whole pilot (the routes around the centre stay open).
"""

from __future__ import annotations

import numpy as np
import pytest
from helpers import area_params

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.pack.binfmt import decode_container
from prague_pipeline.pack.sim_network import ROUND_BIT
from prague_pipeline.pack.truck_zones import ACC_BUS_NO, ACC_NO_TRANSIT12, ACC_TRUCK6, ACC_TRUCK35_DAY

pytestmark = pytest.mark.data
params = area_params("14_pack")


def _network(area: str):
    _, s = decode_container((DATA_BUILD / area / "14_pack" / "out" / "network.bin.gz").read_bytes())
    if 4 not in s:
        pytest.skip("network.bin has no access section")
    edges = s[2]
    vert_start = edges[9].astype(np.int64)
    xz = s[3][0].reshape(-1, 2) / 100.0
    # an edge's middle vertex stands for it
    mid = (vert_start[:-1] + vert_start[1:]) // 2 if len(vert_start) == len(edges[0]) + 1 else vert_start
    return s[4][0], xz[np.minimum(mid, len(xz) - 1)]


@params
def test_truck_zone_bits_nest_and_sit_round_the_centre(area):
    acc, mid = _network(area)
    known = ACC_TRUCK6 | ACC_TRUCK35_DAY | ACC_NO_TRANSIT12 | ACC_BUS_NO | (1 << ROUND_BIT)
    assert not (acc & np.uint8(0xFF & ~known)).any()
    t6 = (acc & ACC_TRUCK6) > 0
    t35 = (acc & ACC_TRUCK35_DAY) > 0
    assert t6.sum() > 0 and t35.sum() > 0
    assert 0.05 < t6.mean() < 0.9, f"6 t zone covers {t6.mean():.0%} of the edges"
    outside = t35 & ~t6
    assert outside.sum() <= 0.01 * t35.sum(), f"{outside.sum()} 3.5 t edges outside the 6 t zone"
    r = np.hypot(mid[:, 0], mid[:, 1])
    assert np.median(r[t35]) < 1500, f"3.5 t zone median {np.median(r[t35]):.0f} m from Old Town Square"
    assert np.median(r[t35]) < np.median(r[t6])
