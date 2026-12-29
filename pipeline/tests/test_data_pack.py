"""Invariants on built 14_pack output (run with -m data; skipped when 14_pack is not built)."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pyogrio
import pytest
from helpers import area_params

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.pack.binfmt import decode_container
from prague_pipeline.pack.tiles import SEC_BUILDINGS, SEC_LANDUSE, SEC_META, SEC_TERRAIN

pytestmark = pytest.mark.data
params = area_params("14_pack")
MIB = 1024 * 1024


def _index(area):
    out = DATA_BUILD / area / "14_pack" / "out"
    return out, json.loads((out / "index.json").read_text(encoding="utf-8"))


@params
def test_every_building_is_packed_exactly_once_at_lod0(area):
    out, idx = _index(area)
    ids = []
    for t in idx["tiles"]:
        _, s = decode_container((out / "tiles" / "0" / f"{t['tx']}_{t['tz']}.bin.gz").read_bytes())
        meta = s[SEC_META][0]
        assert list(meta[:3]) == [t["tx"], t["tz"], 0]
        ids.append(s[SEC_BUILDINGS][0])
    ids = np.concatenate(ids)
    n = pyogrio.read_info(DATA_BUILD / area / "03_buildings" / "buildings.gpkg", layer="buildings")[
        "features"
    ]
    assert len(ids) == n and len(np.unique(ids)) == n


@params
def test_tiles_decode_with_consistent_grids(area):
    out, idx = _index(area)
    for t in idx["tiles"]:
        for lod in t["lods"]:
            _, s = decode_container((out / "tiles" / str(lod) / f"{t['tx']}_{t['tz']}.bin.gz").read_bytes())
            n, _cell = s[SEC_TERRAIN][0]
            assert len(s[SEC_TERRAIN][1]) == (n + 2) ** 2
            size = s[SEC_LANDUSE][0][0]
            assert len(s[SEC_LANDUSE][1]) == size * size


@params
def test_size_budgets(area):
    rep = json.loads((DATA_BUILD / area / "14_pack" / "report.json").read_text(encoding="utf-8"))
    assert rep["counts"]["bytes_initial_estimate"] <= 20 * MIB
    assert rep["counts"]["bytes_total"] <= 250 * MIB


@params
def test_every_packed_building_has_a_facade_record_with_an_era(area):
    from prague_pipeline.pack.facade_pack import RECORD_BYTES
    from prague_pipeline.pack.tiles import SEC_FACADE

    out, idx = _index(area)
    for t in idx["tiles"]:
        for lod in t["lods"]:
            _, s = decode_container((out / "tiles" / str(lod) / f"{t['tx']}_{t['tz']}.bin.gz").read_bytes())
            n = len(s[SEC_BUILDINGS][0])
            rec = s[SEC_FACADE][0].reshape(-1, RECORD_BYTES) if n else np.zeros((0, RECORD_BYTES))
            assert rec.shape[0] == n
            assert ((rec[:, 0] >= 1) & (rec[:, 0] <= 15)).all(), "every building needs an era"


@params
def test_edge_section_matches_the_footprints_and_party_walls_have_no_windows(area):
    from prague_pipeline.pack.facade_pack import EDGE_BYTES
    from prague_pipeline.pack.tiles import SEC_EDGES

    out, idx = _index(area)
    roles = np.zeros(8, dtype=np.int64)
    for t in idx["tiles"]:
        for lod in t["lods"]:
            _, s = decode_container((out / "tiles" / str(lod) / f"{t['tx']}_{t['tz']}.bin.gz").read_bytes())
            verts = len(s[SEC_BUILDINGS][14]) // 2
            e = s[SEC_EDGES][0].reshape(-1, EDGE_BYTES) if verts else np.zeros((0, EDGE_BYTES), np.uint8)
            assert e.shape[0] == verts
            role = e[:, 0] & 7
            assert (e[role == 4, 1] == 0).all(), "party walls must stay blank"
            assert ((role >= 1) & (role <= 4)).all()
            roles += np.bincount(role, minlength=8)
    assert roles[1] > 0 and roles[4] > 0  # streets and party walls both occur


@params
def test_kit_bits_follow_the_era_detail_lists(area):
    """Section 2 byte 27 (LOD0 kits): historic eras mostly carry a cornice, panel and glass eras rarely."""
    from prague_pipeline.pack.facade_pack import OFF, RECORD_BYTES
    from prague_pipeline.pack.tiles import SEC_FACADE

    out, idx = _index(area)
    recs = []
    for t in idx["tiles"]:
        _, s = decode_container((out / "tiles" / "0" / f"{t['tx']}_{t['tz']}.bin.gz").read_bytes())
        if len(s[SEC_BUILDINGS][0]):
            recs.append(s[SEC_FACADE][0].reshape(-1, RECORD_BYTES))
    rec = np.concatenate(recs)
    era, kit = rec[:, 0], rec[:, OFF["kit"] + 1]
    historic = np.isin(era, [3, 4, 5, 6])
    assert historic.sum() > 100
    assert (kit[historic] & 1).mean() > 0.8, "baroque to art nouveau buildings should mostly get a cornice"
    # panel and glass eras have no cornice in their detail list (typologies such as churches may add one)
    assert (kit[np.isin(era, [11, 12, 14])] & 1).mean() < 0.05
    assert ((rec[:, OFF["kit"]] & 15) <= 11).all(), "window shape stays in the low nibble (11 = none)"


@params
def test_every_resident_counts_whatever_the_building_is_called(area):
    """M9 round 1: the happiness data (homes) and the fire data hold every person of the census step."""
    pop = DATA_BUILD / area / "09_population" / "population.csv"
    homes = DATA_BUILD / area / "15_content" / "homes.json"
    if not (pop.exists() and homes.exists()):
        pytest.skip("needs 09_population and 15_content")
    people = pd.read_csv(pop)["population"]
    counted = json.loads(homes.read_text(encoding="utf-8"))["people"]
    assert sum(counted) == int(people.astype(int).sum())
    assert len(counted) == int((people > 0).sum())


@params
def test_no_building_is_called_other(area):
    counts = json.loads((DATA_BUILD / area / "14_pack" / "report.json").read_text(encoding="utf-8"))["counts"]
    use = counts.get("use_by_class")
    if use is None:
        pytest.skip("14_pack was built before M9")
    assert use["other"] == 0
    # (nothing at all is recorded about them; 29 % in the pilot, 32 % with the sheds and garages of the east)
    assert use["unknown"] < 0.33 * sum(use.values())
