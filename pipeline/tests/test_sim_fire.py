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
    assert list(meta) == [2, 4, 6] and counts["pairs"] == 3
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


def test_fire_outlines_people_and_profiles():
    import shapely

    ids = np.array([20, 10], dtype=np.uint32)
    x = np.array([100.0, 0.0])
    z = np.array([0.0, 0.0])
    sq = shapely.Polygon([(-5, -5), (-5, 5), (5, 5), (5, -5)])  # clockwise in (x, z)
    big = shapely.Polygon([(95, -5), (105, -5), (105, 5), (95, 5)])
    rings = sf.outline_rings(np.array([big, sq], dtype=object), x, z)
    for r in rings:
        assert len(r) == 4
        xs, zs = r[:, 0], r[:, 1]
        assert np.sum(xs * np.roll(zs, -1) - np.roll(xs, -1) * zs) > 0  # counter-clockwise
    jag = shapely.Polygon(
        [(np.cos(a) * 20, np.sin(a) * 20) for a in np.linspace(0, 2 * np.pi, 80, endpoint=False)]
    )
    assert len(sf.outline_rings(np.array([jag], dtype=object), np.zeros(1), np.zeros(1))[0]) <= sf.MAX_VERTS
    pairs = pd.DataFrame({"building_id": [], "neighbour_id": [], "shared_m": []})
    table = np.arange(8 * 25, dtype=np.uint8)
    gz, counts = sf.build_bytes(
        ids, x, z, np.array([9.0, 9.0]), np.array([100.0, 100.0]), np.array([True, False]), pairs,
        rings, np.array([30.0, 0.0]), np.array([0.0, 12.4]), np.array([0, 1]), table,
    )  # fmt: skip
    _, sec = binfmt.decode_container(gz)
    ostart, oxz = sec[3]
    res, work, prof = sec[4]
    assert list(ostart) == [0, 4, 8]
    assert oxz.dtype == np.int16 and set(np.abs(oxz).tolist()) == {50}
    assert list(res) == [0, 30] and list(work) == [12, 0] and list(prof) == [1, 0]
    assert list(sec[5][0]) == list(table)
    assert counts["workers"] == 12


def test_occupancy_workers_by_class():
    from prague_pipeline.pack import occupancy as oc

    params = oc.load()
    use = np.array([1, 2, 2, 6, 3])
    tags = pd.Series(["apartments", "office", "retail", "", "school"])
    w, code = oc.workers_at_peak(use, tags, np.full(5, 300.0), np.full(5, 16.0), np.full(5, 5.0), params)
    assert w[0] == 0 and code[0] == 0  # homes: residents only
    assert w[1] == round(1500 / params[0]["occ-office"])
    assert code[2] == oc.PROFILES.index("prof-shop")
    assert w[3] == round(300 / params[0]["occ-retail"])  # mixed: the ground floor only
    assert code[4] == oc.PROFILES.index("prof-school")
    assert len(oc.profile_table(params[1])) == len(oc.PROFILES) * 25
