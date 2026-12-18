"""06_roads network cleanup (roads/cleanup.py) and the net-audit checks (roads/netcheck.py) on small
synthetic graphs: a doubled stub, a doubled path, a gap, a closed gap, an orphan piece and a kink."""

import geopandas as gpd
import numpy as np
import shapely
from shapely.geometry import LineString, Point

from prague_pipeline.roads import cleanup, netcheck
from prague_pipeline.roads.graph import strong_component

E0, N0 = -743000.0, -1043000.0  # Old Town, EPSG:5514


def _edges(rows):
    """rows: (u, v, [(x, y) metres], name, extra columns)."""
    recs = []
    for u, v, pts, name, *extra in rows:
        rec = {
            "u_key": u,
            "v_key": v,
            "name": name,
            "ref": None,
            "oneway": 0,
            "highway": "residential",
            "class_id": 7,
            "speed_source": "default",
            "lanes_estimate": True,
            "width_estimate": True,
            "bridge": False,
            "tunnel": False,
            "layer": 0,
            "roundabout": False,
            "geometry": LineString([(E0 + x, N0 + y) for x, y in pts]),
        }
        rec.update(extra[0] if extra else {})
        recs.append(rec)
    return gpd.GeoDataFrame(recs, geometry="geometry", crs="EPSG:5514")


def _street_cross():
    """Street A (named) 1-2-3 with a cross street at 2, a doubled copy of A1 and a stub beside A2."""
    return _edges([
        (1, 2, [(0, 0), (100, 0)], "A"),
        (2, 3, [(100, 0), (200, 0)], "A"),
        (2, 4, [(100, 0), (100, 100)], "B"),
        (2, 5, [(100, 0), (100, -100)], "B"),
        (1, 2, [(0, 0), (10, 1.5), (90, 1.5), (100, 0)], None),  # doubled path, no tags
        (2, 9, [(100, 0), (108, 2.5), (150, 2.5)], None),  # stub beside A2, dead at 9
    ])  # fmt: skip


def _keys(e):
    return set(zip(e["u_key"], e["v_key"], e["name"].fillna(""), strict=True))


def test_audit_finds_doubles_and_cleanup_drops_them():
    e = _street_cross()
    g, u, v, one, lvl = cleanup._arrays(e)
    d = netcheck.duplicates(g, u, v, one, lvl)
    kinds = dict(zip(d["edge"], d["kind"], strict=True))
    assert kinds.get(5) == "stub" and kinds.get(4) == "dup"
    out, st = cleanup.drop_doubles(e)
    assert st["stubs_dropped"] == 1 and st["doubles_merged"] == 1
    assert _keys(out) == {(1, 2, "A"), (2, 3, "A"), (2, 4, "B"), (2, 5, "B")}  # the named copy stays
    g, u, v, one, lvl = cleanup._arrays(out)
    assert not len(netcheck.duplicates(g, u, v, one, lvl))


def test_double_without_detour_is_kept():
    # two one-ways side by side in opposite directions are a dual carriageway, not a double; a same-way
    # double whose partner is the only link between its ends stays when dropping it would cut the way
    e = _edges([
        (1, 2, [(0, 0), (100, 0)], "A", {"oneway": 1}),
        (2, 1, [(100, 3), (0, 3)], "A", {"oneway": 1}),
    ])  # fmt: skip
    out, st = cleanup.drop_doubles(e)
    assert len(out) == 2 and st["doubles_merged"] == 0


def _gap_net():
    return _edges([
        (1, 2, [(0, 0), (0, 60)], "C"),  # dead at 2
        (3, 4, [(0, 63), (0, 120)], "C"),  # dead at 3, 3 m on: the same street
        (4, 5, [(0, 120), (-100, 120)], "D"),
        (5, 1, [(-100, 120), (-100, 0), (0, 0)], "D"),
        (6, 7, [(50, 200), (150, 200)], "E"),
        (8, 9, [(100, 150), (100, 197)], "F"),  # dead 3 m short of the middle of E
        (10, 6, [(50, 150), (50, 200)], "G"),
    ])  # fmt: skip


def test_gaps_are_snapped_and_split():
    e = _gap_net()
    out, st = cleanup.snap_gaps(e, np.array([]), np.array([]))
    assert st["gaps_snapped_near"] == 2 and st["edges_split_for_snaps"] == 1
    c = out[out["name"] == "C"]
    assert set(c["v_key"]) & set(c["u_key"]) == {3}  # 1-2 now ends at node 3
    f = out[out["name"] == "F"].iloc[0]
    pieces = out[out["name"] == "E"]
    assert len(pieces) == 2 and f["v_key"] in set(pieces["u_key"]) & set(pieces["v_key"])
    assert np.isclose(shapely.get_coordinates(f.geometry)[-1], [E0 + 100, N0 + 200], atol=0.01).all()
    g, u, v, _, lvl = cleanup._arrays(out)
    gaps = netcheck.dead_end_gaps(g, u, v, out["highway"].to_numpy(), lvl, out["name"].to_numpy())
    assert not ((gaps["gap"] < 4).any())


def test_gap_closed_by_a_barrier_or_path_stays():
    e = _gap_net()
    bollard = np.array([Point(E0 + 100, N0 + 198.5)])
    path = np.array([LineString([(E0, N0 + 60), (E0, N0 + 63)])])  # a footway carries street C on
    out, st = cleanup.snap_gaps(e, bollard, path)
    assert st["gaps_blocked"] == 2 and st["edges_split_for_snaps"] == 0  # C (both ends) and F
    assert len(out) == len(e)


def test_orphan_piece_is_found_and_pruned():
    e = _street_cross()
    e = _edges([*(
        (int(r.u_key), int(r.v_key), shapely.get_coordinates(r.geometry) - [E0, N0], r.name)
        for r in e.itertuples()
    ), (20, 21, [(500, 500), (520, 500)], "Lone")])  # fmt: skip
    big = netcheck.components(e["u_key"].to_numpy(), e["v_key"].to_numpy())
    assert list(np.flatnonzero(~big)) == [6]
    keep, _ = strong_component(e["u_key"].to_numpy(), e["v_key"].to_numpy(), e["oneway"].to_numpy())
    assert not keep[6] and keep[:6].all()


def test_kinked_junction_approach_is_simplified():
    e = _edges([
        (1, 2, [(0, 0), (1.5, 4), (0, 8), (0, 100)], "K"),  # a 41 degree kink 4 m from junction 1
        (1, 3, [(0, 0), (100, 0)], "L"),
        (1, 4, [(0, 0), (-100, 0)], "L"),
        (5, 6, [(300, 0), (300, 50), (330, 80)], "M", {"roundabout": True}),
    ])  # fmt: skip
    g, u, v, _, _ = cleanup._arrays(e)
    assert set(netcheck.kinks(g, u, v)["edge"]) == {0}
    out, st = cleanup.simplify_junctions(e, e["roundabout"].to_numpy())
    assert st["kink_vertices_removed"] == 2 and st["kink_edges_simplified"] == 1
    assert shapely.get_coordinates(out.geometry.iloc[0]).tolist() == [[E0, N0], [E0, N0 + 100]]
    g, u, v, _, _ = cleanup._arrays(out)
    assert not len(netcheck.kinks(g, u, v))


def test_sharp_corner_far_from_the_chord_is_kept():
    e = _edges([
        (1, 2, [(0, 0), (6, 6), (6, 100)], "K"),  # a real corner: dropping it would move the line 4 m
        (1, 3, [(0, 0), (100, 0)], "L"),
        (1, 4, [(0, 0), (-100, 0)], "L"),
    ])  # fmt: skip
    out, st = cleanup.simplify_junctions(e, e["roundabout"].to_numpy())
    assert st["kink_vertices_removed"] == 0 and len(shapely.get_coordinates(out.geometry.iloc[0])) == 3
