import importlib

import numpy as np
import pandas as pd
import pytest

from prague_pipeline.population.allocate import allocate, controlled_round, ipf, largest_remainder

p09 = importlib.import_module("prague_pipeline.stages.09_population")


def test_largest_remainder_is_exact_and_deterministic():
    out = largest_remainder(10, np.array([1.0, 1.0, 1.0]), np.array([30, 10, 20]))
    assert out.sum() == 10 and out.tolist() == [3, 4, 3]  # the tie goes to the smallest id (10)
    assert largest_remainder(0, np.array([1.0]), np.array([1])).tolist() == [0]
    with pytest.raises(ValueError):
        largest_remainder(5, np.array([0.0, 0.0]), np.array([1, 2]))


def _b(rows):
    return pd.DataFrame(rows, columns=["building_id", "zsj", "momc", "weight"])


def test_allocation_matches_zsj_totals_exactly():
    b = _b([(1, "z1", "m1", 3), (2, "z1", "m1", 1), (3, "z2", "m1", 5), (4, "z2", "m1", 0)])
    a = allocate(b, {"z1": 7, "z2": 11}, {})
    assert a.population.loc[[1, 2]].sum() == 7 and a.population.loc[[3, 4]].sum() == 11
    assert a.population.loc[4] == 0  # zero-weight buildings get nobody
    assert not a.warnings


def test_straddling_zsj_meets_both_margins():
    # z2 straddles m1 (constrained, total 105) and m2 (not constrained)
    b = _b([(1, "z1", "m1", 10), (2, "z2", "m1", 5), (3, "z2", "m2", 5), (4, "z3", "m2", 8)])
    a = allocate(b, {"z1": 80, "z2": 50, "z3": 40}, {"m1": 105})
    pop = a.population
    assert pop.loc[1] == 80 and pop.loc[[2, 3]].sum() == 50 and pop.loc[4] == 40
    assert pop.loc[[1, 2]].sum() == 105  # m1 exact: 25 of z2's 50 live in m1
    assert a.cells["persons"].sum() == 170


def test_controlled_rounding_keeps_rows_and_columns():
    cells = pd.DataFrame({"zsj": ["a", "a", "b", "b"], "momc": ["x", "y", "x", "y"], "weight": [1, 1, 1, 1]})
    real, _ = ipf(cells, {"a": 3, "b": 3}, {"x": 3})
    assert np.allclose(real, 1.5)
    out = controlled_round(cells, real, {"a": 3, "b": 3}, {"x": 3})
    assert out[:2].sum() == 3 and out[2:].sum() == 3 and out[[0, 2]].sum() == 3
    assert set(out.tolist()) <= {1, 2}


def test_inconsistent_margins_fall_back_to_zsj_only():
    b = _b([(1, "z1", "m1", 1), (2, "z2", "m1", 1), (3, "z2", "m2", 1)])
    a = allocate(b, {"z1": 10, "z2": 4}, {"m1": 100})  # m1 cannot reach 100
    assert a.population.loc[1] == 10 and a.population.loc[[2, 3]].sum() == 4
    assert any("not enforced" in w for w in a.warnings)


def test_zsj_without_buildings_is_reported():
    a = allocate(_b([(1, "z1", "m1", 1)]), {"z1": 5, "z9": 3}, {})
    assert a.population.sum() == 5 and any("z9" in w for w in a.warnings)


def test_weight_fallbacks_per_zsj():
    b = pd.DataFrame(
        {
            "building_id": [1, 2, 3, 4, 5],
            "zsj_kod": ["a", "a", "b", "b", "c"],
            "flats": [4, 0, 0, 0, 0],
            "floor_area": [None, 50.0, 120.0, 80.0, None],
            "footprint_m2": [100.0, 100.0, 100.0, 50.0, 20.0],
            "floors": [3, 3, 2, 2, 1],
            "residential": [True, False, True, False, False],
        }
    )
    w = p09.weights(b)
    assert w["weight_source"].tolist() == ["flats", "flats", "floor_area", "floor_area", "any_volume"]
    assert w["weight"].tolist() == [4.0, 0.0, 120.0, 0.0, 20.0]


def test_census_readers(tmp_path):
    zsj = tmp_path / "zsj.csv"
    zsj.write_text(
        "idhod,hodnota,ukaz_kod,uzemi_cis,uzemi_kod\n"
        '"1","2686","3162","47","126993"\n"2","1200","2607","47","126993"\n'
        '"3","5","3162","47","47724"\n"4","99","3162","53","1269930"\n',
        encoding="utf-8",
    )
    t = p09.read_zsj_census(zsj)
    assert t.loc["126993", "residents"] == 2686 and t.loc["126993", "occupied_flats"] == 1200
    assert t.loc["047724", "residents"] == 5 and "1269930" not in t.index
    momc = tmp_path / "momc.csv"
    momc.write_text(
        "idhod,hodnota,pohlavi_cis,pohlavi_kod,uzemi_cis,uzemi_kod\n"
        '"1","29000","","","44","500054"\n"2","14000","102","1","44","500054"\n"3","9","","","72","1101"\n',
        encoding="utf-8",
    )
    assert p09.read_momc_census(momc).to_dict() == {"500054": 29000}
