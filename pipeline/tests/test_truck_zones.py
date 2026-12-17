"""Truck-zone access flags (pack/truck_zones.py) on a synthetic town: two square areas and a cut street."""

from __future__ import annotations

import numpy as np
import shapely

from prague_pipeline.pack import truck_zones as tz


def _town():
    # area A: x 0..1000, area B (to be cut): x 1000..2000; y 0..1000 (EPSG:5514-like: y north)
    ku_names = np.array(["A", "B", "C"], dtype=object)
    ku = np.array(
        [shapely.box(0, 0, 1000, 1000), shapely.box(1000, 0, 2000, 1000), shapely.box(2000, 0, 3000, 1000)]
    )
    lines = {
        "in_a": [(400, 500), (600, 500)],
        "north_b": [(1400, 800), (1600, 800)],
        "south_b": [(1400, 200), (1600, 200)],
        "cut": [(1000, 500), (1500, 520), (2000, 500)],  # the street the cut runs along
        "ring": [(100, 100), (900, 100)],  # a boundary street, inside A
        "in_c": [(2400, 500), (2600, 500)],
        "signed": [(2400, 900), (2600, 900)],
    }
    names = np.array(["Plain", "Plain", "Plain", "Cutstreet", "Ringroad", "Plain", "Signed"], dtype=object)
    geoms = np.array([shapely.LineString(v) for v in lines.values()])
    return ku_names, ku, names, geoms


RULES = [
    {
        "id": "truck-zone-3-5t-historic-centre",
        "proxy": {
            "cadastral_areas": ["A"],
            "part_of": {"area": "B", "north_of_streets": ["Cutstreet"]},
            "boundary_streets": ["Ringroad", "Cutstreet"],
        },
    },
    {"id": "truck-zone-6t-wider-centre", "proxy": {"cadastral_areas": ["A", "B", "C"]}},
    {"id": "truck-transit-12t-d0-approaches", "proxy": {"streets": ["Signed"]}},
]


def test_zones_flag_edges_inside_and_keep_boundary_streets_out() -> None:
    flags, counts = tz.access_flags(RULES, *_town())
    day = tz.ACC_TRUCK35_DAY
    assert flags[0] & day and flags[0] & tz.ACC_BUS_NO  # inside A
    assert flags[1] & day  # Nové Město-like part north of the cut
    assert not flags[2] & day  # south of the cut
    assert not flags[3] & day  # the cut street itself is the boundary
    assert not flags[4] & day  # a named boundary street inside the area
    assert not flags[5] & day
    assert all(f & tz.ACC_TRUCK6 for f in flags[[0, 1, 2, 5]])
    assert flags[6] == tz.ACC_NO_TRANSIT12 | tz.ACC_TRUCK6
    assert counts["truck-transit-12t-d0-approaches"] == 1


def test_bits_are_single_and_distinct() -> None:
    seen = 0
    for b in tz.ACC_BITS:
        assert b and not b & (b - 1) and not b & seen
        seen |= b
    assert seen < 256


def test_rules_without_proxy_or_unknown_ids_flag_nothing() -> None:
    flags, counts = tz.access_flags(
        [{"id": "x", "proxy": {"cadastral_areas": ["A"]}}, {"id": "truck-zone-6t-wider-centre"}], *_town()
    )
    assert not flags.any() and counts == {}


def test_access_section_round_trips_and_is_optional() -> None:
    from prague_pipeline.pack import binfmt
    from prague_pipeline.pack.sim_network import encode

    args = (
        np.zeros((2, 2), np.int32),
        np.zeros(2, np.uint8),
        np.array([1, 2], np.uint32),
        (np.array([0]), np.array([1])),
        np.array([9], np.uint32),
        tuple(np.ones(1, np.uint8) for _ in range(5)),
        np.array([100], np.uint32),
        np.array([0, 2], np.uint32),
        np.zeros((2, 2), np.int32),
        np.zeros(2, np.uint16),
        np.zeros(2, np.uint8),
    )
    _, sec = binfmt.decode_container(encode(*args, np.array([tz.ACC_TRUCK6 | tz.ACC_BUS_NO], np.uint8)))
    assert sec[4][0].dtype == np.uint8 and sec[4][0].tolist() == [9]
    _, sec = binfmt.decode_container(encode(*args))
    assert 4 not in sec
