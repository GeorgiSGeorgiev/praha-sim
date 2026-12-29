"""Invariants on built 11_demand_assignment and macro_flows.bin.gz (run with -m data)."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest
from area_scale import scaled
from helpers import area_params

from prague_pipeline.areas import DATA_BUILD
from prague_pipeline.demand import constants as K
from prague_pipeline.io import read_layer
from prague_pipeline.pack.binfmt import KIND_MACRO, decode_container

pytestmark = pytest.mark.data
demand_params = area_params("11_demand_assignment")
pack_params = area_params("14_pack")
MACRO_BUDGET = 1024 * 1024


def _d(area: str):
    return DATA_BUILD / area / "11_demand_assignment"


@demand_params
def test_links_are_finite_and_in_edge_order(area):
    links = pd.read_csv(_d(area) / "links.csv")
    num = links.select_dtypes("number")
    assert np.isfinite(num.to_numpy()).all()
    for col in ("daily_flow", "daily_internal", "daily_cordon_major", "daily_cordon_minor", "daily_through"):
        assert (links[col] >= 0).all()
    assert (links.loc[links["valid"] == 0, "daily_flow"] == 0).all()
    assert np.allclose(
        links[["daily_internal", "daily_cordon_major", "daily_cordon_minor", "daily_through"]].sum(axis=1),
        links["daily_flow"],
        atol=0.5,
    )
    ids = read_layer(
        DATA_BUILD / area / "06_roads" / "roads.gpkg", "edges", columns=["edge_id"], read_geometry=False
    )
    assert len(links) == 2 * len(ids)
    assert np.array_equal(links["edge_id"].to_numpy()[0::2], ids["edge_id"].to_numpy())
    assert (links["ff_kmh"] >= 1).all() and (links["cap"][links["valid"] == 1] > 0).all()


@demand_params
def test_calibration_is_reported_and_lists_unmatched(area):
    cal = json.loads((_d(area) / "calibration.json").read_text(encoding="utf-8"))
    sm = cal["summary"]
    assert sm["target"] == 0.7
    assert sm["matched"] == len(cal["records"])
    assert cal["m5"]["summary"]["matched"] + len(cal["m5"]["unmatched"]) == 36  # traffic_counts.yaml
    assert all(u["reason"] for u in cal["unmatched"])
    if sm["matched"]:
        assert sm["share_within_25pct"] is not None
        assert sm["within_25pct"] == sum(r["within"] for r in cal["records"])
        assert all(r["model"] >= 0 and r["count"] > 0 for r in cal["records"])
        assert len(cal["rounds"]) == K.CALIBRATION_ROUNDS
        # ratchet: the pilot's target, and the streets that were kept out of the fit
        if area == "pilot":
            assert sm["share_within_25pct"] >= 0.65 and sm["share_held_out"] >= 0.4
        assert sm["held_out"] >= sm["matched"] // 6


@demand_params
def test_main_roads_enter_with_their_counts(area):
    if area != "pilot":
        pytest.skip("the counts at the edge are the pilot's")
    meta = json.loads((_d(area) / "meta.json").read_text(encoding="utf-8"))
    assert meta["gates"]["counted"] >= 25
    z = pd.read_csv(_d(area) / "zones.csv")
    big = z.loc[z["kind"] == "cordon", "cordon_daily_in"].nlargest(3)
    assert big.min() > 30000  # Jižní spojka, Dobříšská, Cínovecká: half of 90 900 to 110 350 a day


@pack_params
def test_macro_flows_file(area):
    path = DATA_BUILD / area / "14_pack" / "out" / "macro_flows.bin.gz"
    assert path.stat().st_size <= scaled(MACRO_BUDGET, area)
    kind, s = decode_container(path.read_bytes())
    assert kind == KIND_MACRO
    version, n_links, hours = s[0][0].tolist()
    assert (version, hours) == (1, 24)
    flow, speed = s[1]
    assert flow.dtype == np.uint16 and speed.dtype == np.uint8
    assert len(flow) == len(speed) == 24 * n_links
    assert (speed >= 1).all()
    idx = json.loads((DATA_BUILD / area / "14_pack" / "out" / "index.json").read_text(encoding="utf-8"))
    assert idx["globals"]["macro"] == "macro_flows.bin.gz"


@pytest.mark.parametrize("area", [a for a in ("pilot",) if (_d("pilot") / "calibration.json").exists()])
def test_every_street_of_the_ring_is_found(area):
    """In a small area some lie outside and are left out; in the whole pilot none may go missing."""
    from types import SimpleNamespace as Any

    from prague_pipeline.demand import projects

    gpkg = DATA_BUILD / area / "06_roads" / "roads.gpkg"
    edges = read_layer(gpkg, "edges", columns=["name"], read_geometry=False)
    names = edges["name"].fillna("").tolist()
    assert projects.left_out(Any(net=Any(edge_name=names))) == []
