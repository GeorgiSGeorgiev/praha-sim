"""Dead-end yard stubs left out of the rail layer (pack/rail_prune.py)."""

from __future__ import annotations

import geopandas as gpd
import pandas as pd
from shapely.geometry import LineString

from prague_pipeline.pack import rail_prune


def _yard() -> gpd.GeoDataFrame:
    """A main line along x with a junction at x = 100, a two-piece siding stub (51 + 60 m) off it, a
    crossover to a parallel loop track, a 400 m depot siding and a main-line buffer stop."""
    rows = [
        ([(0, 0), (100, 0), (200, 0), (300, 0)], None),  # main line
        ([(100, 0), (150, 10)], "siding"),  # stub, first piece
        ([(150, 10), (210, 10)], "siding"),  # stub, second piece (dead end at 210, 10)
        ([(200, 0), (220, 5)], "crossover"),
        ([(220, 5), (300, 5)], "yard"),  # loop: joins the main line again at 300, 0 below
        ([(300, 5), (300, 0)], "yard"),
        ([(0, 0), (0, -400)], "siding"),  # long depot siding: stays
        ([(300, 0), (320, 0)], None),  # main line buffer stop: no service tag, stays
    ]
    return gpd.GeoDataFrame(
        {"railway": "rail", "service": [s for _, s in rows], "name": None},
        geometry=[LineString(c) for c, _ in rows],
    )


def test_dead_end_service_stubs_go_and_everything_else_stays():
    out, counts = rail_prune.prune_stubs(_yard())
    assert counts["pieces_pruned"] == 2 and counts["ways_touched"] == 2
    assert abs(counts["pruned_m"] - (LineString([(100, 0), (150, 10)]).length + 60)) < 0.06
    svc = out["service"].tolist()
    assert svc.count("siding") == 1  # only the long depot siding
    assert svc.count("crossover") == 1 and svc.count("yard") == 2 and out["service"].isna().sum() == 2
    assert abs(out.geometry.length.sum() - (300 + 20.6155 + 80 + 5 + 400 + 20)) < 1e-3


def test_a_way_through_a_junction_keeps_its_through_part():
    yard = _yard()
    # one OSM way: a siding running on past a junction vertex shared with a crossover, to a dead end
    extra = gpd.GeoDataFrame(
        {"railway": ["rail", "rail"], "service": ["siding", "crossover"], "name": None},
        geometry=[LineString([(300, 0), (300, 50), (300, 80)]), LineString([(320, 0), (300, 50)])],
    )
    out, counts = rail_prune.prune_stubs(pd.concat([yard, extra], ignore_index=True))
    kept = [
        g for g, s in zip(out.geometry, out["service"], strict=True) if s == "siding" and g.bounds[0] == 300
    ]
    assert len(kept) == 1 and kept[0].length == 50  # (300, 50) - (300, 80) gone, the loop part stays
    assert counts["pieces_pruned"] == 3
