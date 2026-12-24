"""The landmarks as packed: no holes, no pieces of an older tower, nothing twice (landmarks/audit.py)."""

import json

import numpy as np
import pytest
from test_data_ground import _ground

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.era.build import load_curated

pytestmark = pytest.mark.data

# small parts the measured roof shows better than the record: looked at 2026-12-23
LEFT_TO_IPR = {"st-peter-na-porici", "hanavsky-pavilon"}


def test_landmark_geometry_is_whole():
    path = DATA_BUILD / "pilot" / "14_pack" / "report.json"
    if not path.exists():
        pytest.skip("not built")
    got = json.loads(path.read_text(encoding="utf-8"))["counts"]["landmark_audit"]
    assert got["holes"] == []
    assert got["remnants"] == []
    assert [t for t in got["tops"] if t[0] not in LEFT_TO_IPR] == []
    assert got["doubled"] == []


# a wall still in front of a composed front: corners of round chapels and stair towers, looked at 2026-12-24
BEHIND = {"st-nicholas-mala-strana", "st-gall", "our-lady-beneath-the-chain"}


def test_no_wall_comes_through_a_composed_front():
    """75 of 1002 fronts had the mapped wall, with the city layer's windows, in front of them (National
    Theatre, user 2026-12-24)."""
    path = DATA_BUILD / "pilot" / "14_pack" / "report.json"
    if not path.exists():
        pytest.skip("not built")
    got = json.loads(path.read_text(encoding="utf-8"))["counts"]["landmark_fronts_behind_walls"]
    assert [r for r in got if r[0] not in BEHIND] == []
    assert sum(r[2] for r in got) <= 6


def test_named_fronts_are_not_sunk_into_the_street():
    """The front a record names shows most of its height over the ground before it: on a slope it stood on the
    lowest ground of its building (user 2026-12-24, Archbishop's Palace: 5 of 15 m in sight)."""
    path = DATA_BUILD / "pilot" / "14_pack" / "out" / "landmarks.json"
    if not path.exists():
        pytest.skip("not built")
    named = {
        (r["id"], p.get("name"))
        for r in load_curated("landmark_models")
        for p in r.get("parts") or []
        if p.get("type") == "facade" and not p.get("base_m")
    }
    ground = _ground("pilot")
    sunk = []
    for m in json.loads(path.read_text(encoding="utf-8"))["landmarks"]:
        for p in m["parts"]:
            if p["type"] != "facade" or (m["id"], p.get("name")) not in named or p.get("base"):
                continue
            t = np.linspace(0.1, 0.9, 9)
            x = p["x0"] + t * (p["x1"] - p["x0"]) + p["nx"] * 2.5
            z = p["z0"] + t * (p["z1"] - p["z0"]) + p["nz"] * 2.5
            under = float(np.nanmedian(ground.at(x, z))) - p["y0"]
            share = 1 - under / p["eave"]
            # (a front made for a slope: its lowest windows stand over the ground there)
            rows = [t["from"] + (t.get("sill") or 0) for t in p.get("tiers") or [] if t["kind"] != "none"]
            if rows and min(rows) > under - 0.4:
                continue
            if share < 0.75 and under > 3.0:  # (less: a porch or a door over its steps)
                sunk.append((m["id"], p.get("name"), round(share, 2)))
    assert sunk == []
