"""fire.bin.gz encoder (pack/sim_fire.py) on a tiny synthetic input."""

from __future__ import annotations

import numpy as np
import pandas as pd

from prague_pipeline.pack import binfmt
from prague_pipeline.pack import sim_fire as sf


def test_fire_bytes_roundtrip_symmetric_and_filtered():
    ids = np.array([30, 10, 20, 40], dtype=np.uint32)  # unsorted on purpose
    x = np.array([3.0, 1.0, 2.0, -4.0])
    z = np.array([-3.5, -1.0, -2.0, 4.25])
    h = np.array([12.0, 9.5, np.nan, 7000.0])
    area = np.array([100.0, 50.4, 20.0, 99999.0])
    res = np.array([False, True, False, True])
    pairs = pd.DataFrame(
        {
            "building_id": [10, 20, 20, 30, 10, 99],
            "neighbour_id": [20, 30, 10, 40, 40, 10],  # 20->10 repeats 10->20
            "shared_m": [8.0, 1.9, 8.0, 3.0, 2.0, 5.0],  # 20-30 too short, 99 not kept
        }
    )
    gz, counts = sf.build_bytes(ids, x, z, h, area, res, pairs)
    kind, sec = binfmt.decode_container(gz)
    assert kind == binfmt.KIND_FIRE
    meta, (bid, xz, hd, am, fl), (start, nb, sd) = sec[0][0], sec[1], sec[2]
    assert list(meta) == [1, 4, 6] and counts["pairs"] == 3
    assert list(bid) == [10, 20, 30, 40]
    assert list(xz) == [100, -100, 200, -200, 300, -350, -400, 425]
    assert list(hd) == [95, 0, 120, 65535]
    assert list(am) == [50, 20, 100, 65535]
    assert list(fl) == [1, 0, 0, 1]
    pair_set = set()
    for i in range(4):
        for k in range(start[i], start[i + 1]):
            pair_set.add((i, int(nb[k]), int(sd[k])))
    assert pair_set == {(0, 1, 80), (1, 0, 80), (0, 3, 20), (3, 0, 20), (2, 3, 30), (3, 2, 30)}
    assert start[0] == 0 and start[-1] == 6
