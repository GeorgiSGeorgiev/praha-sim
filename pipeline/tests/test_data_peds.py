"""Invariants on built peds.bin.gz (run with -m data)."""

from __future__ import annotations

import json

import numpy as np
import pytest
from helpers import area_params

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.pack.binfmt import KIND_PEDS, decode_container

pytestmark = pytest.mark.data
pack_params = area_params("14_pack")


@pack_params
def test_peds_file_invariants(area):
    out = DATA_BUILD / area / "14_pack" / "out"
    kind, s = decode_container((out / "peds.bin.gz").read_bytes())
    assert kind == KIND_PEDS
    version, n, e, v, n_spots = s[0][0].tolist()
    assert version == 1
    xz, nflags = s[1]
    assert len(xz) == 2 * n and len(nflags) == n
    efrom, eto, etype, side, width, eflags, length, vstart, density, e_tourist = s[2]
    assert len(efrom) == len(eto) == len(etype) == e and len(vstart) == e + 1
    assert (efrom < n).all() and (eto < n).all()
    assert etype.min() >= 0 and etype.max() <= 7 and (etype >= 1).all()  # unwalkable edges are not written
    assert (width >= 1).all() and (side[etype != 1] == 0).all()
    assert vstart[0] == 0 and vstart[-1] == v and (np.diff(vstart.astype(np.int64)) >= 2).all()
    assert (length > 0).all()
    gxz, y = s[3]
    assert len(gxz) == 2 * v and len(y) == v
    sxz, kind_, weight, edge, scm, s_tourist = s[4]
    assert len(density) == len(e_tourist) == len(efrom) and len(s_tourist) == len(kind_)
    assert density.min() >= 32 and e_tourist.max() <= 255
    assert len(kind_) == len(weight) == len(edge) == len(scm) == n_spots and len(sxz) == 2 * n_spots
    assert (edge < e).all() and (scm <= length[edge]).all()  # every spot is on an existing edge, within it
    assert kind_.min() >= 1 and kind_.max() <= 9 and (weight >= 1).all()
    idx = json.loads((out / "index.json").read_text(encoding="utf-8"))
    assert idx["globals"]["peds"] == "peds.bin.gz"
