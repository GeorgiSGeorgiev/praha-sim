"""Invariants of the built flood model (12_flood) and flood.bin.gz (14_pack); `pytest -m data`.

The IoU of every scenario is printed (run with -s) and kept in the report: `pp stats`."""

from __future__ import annotations

import json

import numpy as np
import pytest
from helpers import area_params

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.pack import binfmt

pytestmark = pytest.mark.data

# Q20 and Q100 targets 0.6. The official lines turned out to be drawn with the protection standing, so
# the model WITHOUT barriers over-floods the protected areas (Troja, Karlin, Holesovice): its Q100 IoU
# is a ratchet, the with-barriers IoU carries the 0.6 target.
MIN_IOU = {"q20": 0.6, "q100": 0.45, "q100_with_barriers": 0.6, "q20_with_barriers": 0.6}


def _built(area: str) -> dict | None:
    d = DATA_BUILD / area / "12_flood"
    meta = json.loads((d / "flood.json").read_text(encoding="utf-8"))
    return None if meta.get("empty") else meta


@area_params("12_flood")
def test_profile_is_monotone_in_discharge_and_downstream(area):
    meta = _built(area)
    if meta is None:
        pytest.skip("no river inside the terrain of this area")
    wse = np.array(meta["wse_m"])  # (steps, stations)
    assert (np.diff(wse, axis=0) > 0).all(), "water surface must rise with the discharge at every station"
    assert (np.diff(wse, axis=1) <= 1e-6).all(), "water surface must not rise downstream"


@area_params("12_flood")
def test_iou_per_scenario(area):
    if _built(area) is None:
        pytest.skip("no river inside the terrain of this area")
    rep = json.loads((DATA_BUILD / area / "12_flood" / "flood_report.json").read_text(encoding="utf-8"))
    for name, c in sorted(rep["iou"].items()):
        w, ll = c["with_channel"]["iou"], c["land_only"]["iou"]
        print(f"IoU {name:<24} {c['discharge']:.0f} m3/s  {w}  land only {ll}")
    for name, floor in MIN_IOU.items():
        assert rep["iou"][name]["with_channel"]["iou"] >= floor, name


@area_params("14_pack")
def test_flood_bin_is_consistent(area):
    p = DATA_BUILD / area / "14_pack" / "out" / "flood.bin.gz"
    kind, sec = binfmt.decode_container(p.read_bytes())
    assert kind == binfmt.KIND_FLOOD
    meta = sec[0][0]
    _, n, c, s, cell_cm, _, _, nx, nz, e, pe, b = (int(v) for v in meta)
    assert cell_cm == 500 and s == len(sec[1][0])
    assert len(sec[1][1]) == 2 * c and len(sec[1][2]) == c * s
    index, ground, chain, wet, wet_bar = sec[2]
    assert len(index) == n == len(ground) == len(wet_bar)
    if n:
        assert (np.diff(index.astype(np.int64)) > 0).all() and index[-1] < nx * nz
        assert (chain < c).all()
        assert (wet_bar >= wet).all(), "a barrier never makes a cell wet earlier"
    assert len(sec[3][0]) == e == len(sec[3][1]) and len(sec[4][0]) == pe
    assert (sec[3][1] >= sec[3][0]).all() and (sec[4][1] >= sec[4][0]).all()
    assert len(sec[5][0]) == b + 1 and len(sec[5][2]) == b and len(sec[5][3]) == b
    assert p.stat().st_size < 2_000_000  # (1.53 MB with ring 1; loaded only when a flood comes)
